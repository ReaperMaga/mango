//! HTTPS: a certificate from Let's Encrypt (TLS-ALPN-01, on the HTTPS port itself) or from files the owner keeps
//! current, or none (loopback, or a proxy in front).
//!
//! Whatever its source, the certificate in use is always at the same two paths, `tls/cert.pem` (the whole chain) and
//! `tls/key.pem` in the data folder, and [`Certs`] tells when it changed. Lore's server uses the same files.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use futures_util::StreamExt;
use rustls::crypto::CryptoProvider;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::server::{ClientHello, ResolvesServerCert};
use rustls::sign::CertifiedKey;
use rustls::ServerConfig;
use rustls_acme::{is_tls_alpn_challenge, AccountCache, AcmeConfig, CertCache};
use tokio::net::TcpStream;
use tokio::sync::watch;
use tokio_rustls::server::TlsStream;
use tokio_rustls::LazyConfigAcceptor;

use crate::files::write_private;

/// How often the owner's certificate files are looked at.
const RELOAD_EVERY: Duration = Duration::from_secs(60);

/// ring, as the desktop has it.
// Deprecated for having no post-quantum key exchange; the alternative is a C library in every build.
#[allow(deprecated)]
pub fn crypto() -> CryptoProvider {
    rustls::crypto::ring::default_provider()
}

/// rustls needs to be told once which crypto it uses.
pub fn use_ring() {
    let _ = crypto().install_default();
}

/// The certificate in use, as PEM files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CertFiles {
    /// The certificate and its chain.
    pub cert: PathBuf,
    /// Its private key, 0600.
    pub key: PathBuf,
    /// Another number each time the files' content changed. The paths stay the same.
    pub generation: u64,
}

/// The current certificate and word of changes. `None`: there is none (plain HTTP), or not yet (Let's Encrypt was
/// asked and has not answered).
#[derive(Clone)]
pub struct Certs {
    dir: PathBuf,
    tx: watch::Sender<Option<CertFiles>>,
}

impl Certs {
    /// No certificate, ever: plain HTTP.
    pub fn none() -> Self {
        Self { dir: PathBuf::new(), tx: watch::channel(None).0 }
    }

    fn new(data_dir: &Path) -> Result<Self, String> {
        let dir = data_dir.join("tls");
        crate::files::private_dir(&dir)?;
        Ok(Self { dir, tx: watch::channel(None).0 })
    }

    pub fn current(&self) -> Option<CertFiles> {
        self.tx.borrow().clone()
    }

    /// `changed()` on it waits for the next certificate.
    pub fn subscribe(&self) -> watch::Receiver<Option<CertFiles>> {
        self.tx.subscribe()
    }

    /// Put a checked certificate where everyone reads it, and tell them. The same one again tells nobody.
    fn publish(&self, cert: &[u8], key: &[u8]) -> Result<(), String> {
        let files = (self.dir.join("cert.pem"), self.dir.join("key.pem"));
        let same = |path: &Path, bytes: &[u8]| std::fs::read(path).is_ok_and(|b| b == bytes);
        if self.current().is_some() && same(&files.0, cert) && same(&files.1, key) {
            return Ok(());
        }
        write_private(&files.1, key)?;
        write_private(&files.0, cert)?;
        self.tx.send_modify(|now| {
            let generation = now.as_ref().map_or(1, |c| c.generation + 1);
            *now = Some(CertFiles { cert: files.0, key: files.1, generation });
        });
        Ok(())
    }
}

/// Where the certificate comes from.
#[derive(Debug, Clone)]
pub enum Source {
    Files { cert: PathBuf, key: PathBuf },
    Acme(Acme),
}

#[derive(Debug, Clone)]
pub struct Acme {
    pub host: String,
    /// Let's Encrypt writes to it when a certificate is about to run out.
    pub email: Option<String>,
    /// Another ACME directory (Let's Encrypt's staging one, or one's own).
    pub directory: Option<String>,
    /// The certificate authority to trust for that directory's own HTTPS, as a PEM file.
    pub directory_ca: Option<PathBuf>,
}

/// Turns connections into HTTPS ones.
#[derive(Clone)]
pub struct Tls {
    config: Arc<ServerConfig>,
    challenge: Option<Arc<ServerConfig>>,
}

impl Tls {
    /// The handshake. `None` when it was only Let's Encrypt checking that this server answers for its name.
    pub async fn accept(&self, tcp: TcpStream) -> io::Result<Option<TlsStream<TcpStream>>> {
        let start = LazyConfigAcceptor::new(Default::default(), tcp).await?;
        if let Some(challenge) = self.challenge.as_ref().filter(|_| is_tls_alpn_challenge(&start.client_hello())) {
            use tokio::io::AsyncWriteExt;
            start.into_stream(challenge.clone()).await?.shutdown().await?;
            return Ok(None);
        }
        start.into_stream(self.config.clone()).await.map(Some)
    }
}

fn server_config(resolver: Arc<dyn ResolvesServerCert>) -> Result<Arc<ServerConfig>, String> {
    let mut config = ServerConfig::builder_with_provider(Arc::new(crypto()))
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_no_client_auth()
        .with_cert_resolver(resolver);
    // HTTP/1.1 only: browsers open WebSockets over it, and it keeps the server's request limits simple.
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    Ok(Arc::new(config))
}

/// Get the certificate going: loads what is there, and keeps it current until the program ends.
pub fn start(source: &Source, data_dir: &Path) -> Result<(Tls, Certs), String> {
    use_ring();
    let certs = Certs::new(data_dir)?;
    match source {
        Source::Files { cert, key } => {
            let (cert, key) = (cert.clone(), key.clone());
            let (chain, private, parsed) = read_pair(&cert, &key)?;
            certs.publish(&chain, &private)?;
            let shown = Arc::new(Current(RwLock::new(Arc::new(parsed))));
            let tls = Tls { config: server_config(shown.clone())?, challenge: None };
            tokio::spawn(follow_files(cert, key, shown, certs.clone()));
            Ok((tls, certs))
        }
        Source::Acme(acme) => {
            let production = "https://acme-v02.api.letsencrypt.org/directory";
            let mut config = match &acme.directory_ca {
                None => AcmeConfig::new([&acme.host]),
                Some(ca) => {
                    let mut roots = rustls::RootCertStore::empty();
                    for cert in CertificateDer::pem_file_iter(ca).map_err(|e| format!("Could not read {}: {e}", ca.display()))? {
                        let cert = cert.map_err(|e| format!("Could not read {}: {e}", ca.display()))?;
                        roots.add(cert).map_err(|e| format!("Could not use {}: {e}", ca.display()))?;
                    }
                    let client = rustls::ClientConfig::builder_with_provider(Arc::new(crypto()))
                        .with_safe_default_protocol_versions()
                        .map_err(|e| e.to_string())?
                        .with_root_certificates(roots).with_no_client_auth();
                    AcmeConfig::new_with_client_config([&acme.host], Arc::new(client))
                }
            }
            .directory(acme.directory.as_deref().unwrap_or(production))
            .cache(Store { certs: certs.clone() });
            if let Some(email) = &acme.email {
                config = config.contact_push(format!("mailto:{email}"));
            }
            let mut state = config.state();
            let tls = Tls { config: server_config(state.resolver())?, challenge: Some(state.challenge_rustls_config()) };
            let host = acme.host.clone();
            tokio::spawn(async move {
                while let Some(event) = state.next().await {
                    match event {
                        Ok(event) => eprintln!("certificate for {host}: {event:?}"),
                        Err(e) => eprintln!(
                            "certificate for {host}: {e}. It is tried again. {host} must point at this server and port 443 must be reachable from the internet."
                        ),
                    }
                }
            });
            Ok((tls, certs))
        }
    }
}

/// The owner's certificate, as it was last read.
#[derive(Debug)]
struct Current(RwLock<Arc<CertifiedKey>>);

impl ResolvesServerCert for Current {
    fn resolve(&self, _hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        Some(self.0.read().unwrap_or_else(|e| e.into_inner()).clone())
    }
}

/// The two files' bytes, and proof that they are a certificate and its own key.
fn read_pair(cert: &Path, key: &Path) -> Result<(Vec<u8>, Vec<u8>, CertifiedKey), String> {
    let read = |p: &Path| std::fs::read(p).map_err(|e| format!("Could not read {}: {e}", p.display()));
    let (chain, private) = (read(cert)?, read(key)?);
    let certs: Vec<CertificateDer<'static>> = CertificateDer::pem_slice_iter(&chain)
        .collect::<Result<_, _>>()
        .map_err(|e| format!("{} is not a PEM certificate: {e}", cert.display()))?;
    if certs.is_empty() {
        return Err(format!("There is no certificate in {}.", cert.display()));
    }
    let parsed = PrivateKeyDer::from_pem_slice(&private).map_err(|e| format!("{} is not a PEM private key: {e}", key.display()))?;
    let certified = CertifiedKey::from_der(certs, parsed, &crypto())
        .map_err(|e| format!("{} and {} do not belong together: {e}", cert.display(), key.display()))?;
    Ok((chain, private, certified))
}

/// Read the files again when they changed. A broken pair (half way through being replaced) keeps the one in use.
async fn follow_files(cert: PathBuf, key: PathBuf, shown: Arc<Current>, certs: Certs) {
    let mut complained = String::new();
    loop {
        tokio::time::sleep(RELOAD_EVERY).await;
        reload(&cert, &key, &shown, &certs, &mut complained);
    }
}

fn reload(cert: &Path, key: &Path, shown: &Current, certs: &Certs, complained: &mut String) {
    let result = read_pair(cert, key).and_then(|(chain, private, parsed)| {
        certs.publish(&chain, &private)?;
        Ok(parsed)
    });
    match result {
        Ok(parsed) => {
            *shown.0.write().unwrap_or_else(|e| e.into_inner()) = Arc::new(parsed);
            complained.clear();
        }
        Err(e) if e != *complained => {
            eprintln!("The certificate in use stays: {e}");
            *complained = e;
        }
        Err(_) => {}
    }
}

/// Where the Let's Encrypt account and certificate are kept between starts. The certificate is stored as the pair of files
/// everyone else reads.
struct Store {
    certs: Certs,
}

impl Store {
    /// Another name or directory must not get this one's certificate.
    fn origin(domains: &[String], directory: &str) -> String {
        format!("{}\n{directory}\n", domains.join(","))
    }

    fn account(&self, directory: &str) -> PathBuf {
        use base64::Engine;
        let sum = ring::digest::digest(&ring::digest::SHA256, directory.as_bytes());
        let name = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&sum.as_ref()[..9]);
        self.certs.dir.join(format!("acme-account-{name}"))
    }
}

/// rustls-acme hands over one PEM text: the key first, then the chain.
fn split_pem(pem: &str) -> Option<(&str, &str)> {
    let at = pem.find("-----BEGIN CERTIFICATE-----")?;
    Some((&pem[..at], &pem[at..]))
}

fn optional(read: io::Result<Vec<u8>>) -> Result<Option<Vec<u8>>, String> {
    match read {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[async_trait::async_trait]
impl CertCache for Store {
    type EC = String;

    async fn load_cert(&self, domains: &[String], directory_url: &str) -> Result<Option<Vec<u8>>, String> {
        let dir = &self.certs.dir;
        if std::fs::read_to_string(dir.join("acme-origin")).ok() != Some(Self::origin(domains, directory_url)) {
            return Ok(None);
        }
        let (Some(key), Some(cert)) = (optional(std::fs::read(dir.join("key.pem")))?, optional(std::fs::read(dir.join("cert.pem")))?) else {
            return Ok(None);
        };
        // A broken pair counts as none: a new certificate is asked for.
        if read_pair(&dir.join("cert.pem"), &dir.join("key.pem")).is_err() {
            return Ok(None);
        }
        self.certs.publish(&cert, &key)?;
        Ok(Some([key, cert].concat()))
    }

    async fn store_cert(&self, domains: &[String], directory_url: &str, cert: &[u8]) -> Result<(), String> {
        let text = std::str::from_utf8(cert).map_err(|e| e.to_string())?;
        let (key, chain) = split_pem(text).ok_or("The answer holds no certificate.")?;
        self.certs.publish(chain.as_bytes(), key.as_bytes())?;
        write_private(&self.certs.dir.join("acme-origin"), Self::origin(domains, directory_url).as_bytes())
    }
}

#[async_trait::async_trait]
impl AccountCache for Store {
    type EA = String;

    async fn load_account(&self, _contact: &[String], directory_url: &str) -> Result<Option<Vec<u8>>, String> {
        optional(std::fs::read(self.account(directory_url)))
    }

    async fn store_account(&self, _contact: &[String], directory_url: &str, account: &[u8]) -> Result<(), String> {
        write_private(&self.account(directory_url), account)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(name: &str) -> (String, String) {
        let made = rcgen::generate_simple_self_signed([name.to_string()]).unwrap();
        (made.cert.pem(), made.signing_key.serialize_pem())
    }

    #[test]
    fn files_are_followed_and_a_broken_pair_changes_nothing() {
        use_ring();
        let dir = tempfile::tempdir().unwrap();
        let (cert, key) = (dir.path().join("c.pem"), dir.path().join("k.pem"));
        let (a, b) = (pair("a.test"), pair("b.test"));
        std::fs::write(&cert, &a.0).unwrap();
        std::fs::write(&key, &a.1).unwrap();
        let certs = Certs::new(dir.path()).unwrap();
        let mut heard = certs.subscribe();
        let (chain, private, parsed) = read_pair(&cert, &key).unwrap();
        certs.publish(&chain, &private).unwrap();
        let shown = Current(RwLock::new(Arc::new(parsed)));
        assert!(heard.has_changed().unwrap());
        assert_eq!(heard.borrow_and_update().as_ref().unwrap().generation, 1);

        // Nothing changed: nobody is told.
        reload(&cert, &key, &shown, &certs, &mut String::new());
        assert!(!heard.has_changed().unwrap());

        // Only the certificate was replaced so far.
        std::fs::write(&cert, &b.0).unwrap();
        reload(&cert, &key, &shown, &certs, &mut String::new());
        assert!(!heard.has_changed().unwrap());
        assert_eq!(std::fs::read_to_string(certs.current().unwrap().cert).unwrap(), a.0);

        std::fs::write(&key, &b.1).unwrap();
        reload(&cert, &key, &shown, &certs, &mut String::new());
        assert_eq!(heard.borrow_and_update().as_ref().unwrap().generation, 2);
        assert_eq!(std::fs::read_to_string(certs.current().unwrap().cert).unwrap(), b.0);
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(certs.current().unwrap().key).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[tokio::test]
    async fn a_stored_certificate_comes_back_only_for_its_name() {
        use_ring();
        let dir = tempfile::tempdir().unwrap();
        let store = Store { certs: Certs::new(dir.path()).unwrap() };
        let (cert, key) = pair("a.test");
        let name = ["a.test".to_string()];
        assert_eq!(store.load_cert(&name, "https://ca/").await.unwrap(), None);
        store.store_cert(&name, "https://ca/", format!("{key}{cert}").as_bytes()).await.unwrap();
        assert_eq!(std::fs::read_to_string(store.certs.current().unwrap().cert).unwrap(), cert);
        assert!(store.load_cert(&name, "https://ca/").await.unwrap().is_some());
        assert_eq!(store.load_cert(&name, "https://other/").await.unwrap(), None);
        assert_eq!(store.load_cert(&["b.test".to_string()], "https://ca/").await.unwrap(), None);
    }
}
