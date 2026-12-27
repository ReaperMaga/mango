//! Asking this server's own Lore server: one gRPC connection on loopback, and a token of the person who asks.

use std::error::Error;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::http::uri::PathAndQuery;
use axum::http::StatusCode;
use hyper_util::rt::TokioIo;
use prost::Message;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, SignatureScheme};
use tokio::net::TcpStream;
use tokio::sync::Mutex;
use tonic::metadata::{Ascii, MetadataValue};
use tonic::transport::{Channel, Endpoint};
use tonic::{Code, Request, Status, Streaming};

use super::Id;
use crate::api::ApiError;
use crate::auth::{self, Caller};
use crate::lore::LoreState;
use crate::state::AppState;

/// Answers here are lists of small things, or pieces of at most 256 KiB.
const MAX_MESSAGE: usize = 4 << 20;
const CONNECT: Duration = Duration::from_secs(5);
/// A token is good for 60 seconds. A long download gets a new one before.
const RENEW: Duration = Duration::from_secs(30);

/// Why Lore did not answer.
#[derive(Debug, Clone, PartialEq)]
pub enum Fail {
    /// It has no such thing, or does not take this for one. Who asked knows what it was.
    Missing,
    Off,
    Slow,
    /// Its certificate is neither ours nor a valid one.
    Certificate,
    /// The person who asks was signed out meanwhile.
    SignedOut,
    /// Anything else. It is in the log.
    Broken,
}

impl Fail {
    pub fn broken(why: impl std::fmt::Display) -> Self {
        eprintln!("lore: could not read a repository: {why}");
        Self::Broken
    }

    /// As an answer, with `missing` for what Lore does not have.
    pub fn or(self, missing: impl FnOnce() -> ApiError) -> ApiError {
        match self {
            Self::Missing => missing(),
            other => other.into(),
        }
    }
}

impl From<Fail> for ApiError {
    fn from(f: Fail) -> Self {
        match f {
            Fail::Missing | Fail::Broken => ApiError::internal(),
            Fail::Off => ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "lore_off", "The Lore server is not running."),
            Fail::Slow => slow(),
            Fail::Certificate => ApiError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "lore_certificate",
                "The Lore server has a certificate of its own (lore/config/local.toml) that is not valid for this server's name, so its repositories can't be shown here.",
            ),
            Fail::SignedOut => ApiError::unauthorized(),
        }
    }
}

pub fn slow() -> ApiError {
    ApiError::new(StatusCode::GATEWAY_TIMEOUT, "lore_slow", "The Lore server took too long to answer. Try again in a moment.")
}

impl From<Status> for Fail {
    fn from(s: Status) -> Self {
        match s.code() {
            // Lore refuses a repository the person may not see the same way, whichever it is.
            Code::NotFound | Code::InvalidArgument | Code::FailedPrecondition | Code::PermissionDenied => Self::Missing,
            Code::Unavailable => Self::Off,
            // `Cancelled` and `ResourceExhausted` are its own timeouts and its asking for patience.
            Code::DeadlineExceeded | Code::Cancelled | Code::ResourceExhausted => Self::Slow,
            // The connection went away under a request: Lore was stopped.
            _ if s.source().is_some_and(|e| e.is::<tonic::transport::Error>()) => Self::Off,
            code => Self::broken(format!("{code:?}: {}", s.message())),
        }
    }
}

/// The connection, kept while the same child runs with the same certificate.
#[derive(Default)]
pub struct Line(Mutex<Option<(Key, Channel)>>);

#[derive(PartialEq, Clone)]
struct Key {
    port: u16,
    started_at: Option<i64>,
    certificate: Option<u64>,
}

impl Line {
    async fn get(&self, state: &AppState) -> Result<Channel, Fail> {
        let lore = state.lore.status();
        if lore.state != LoreState::Running {
            return Err(Fail::Off);
        }
        let files = state.certs.current().filter(|_| state.config.is_https());
        let key = Key { port: lore.port, started_at: lore.started_at, certificate: files.as_ref().map(|f| f.generation) };
        let mut kept = self.0.lock().await;
        if let Some((_, channel)) = kept.as_ref().filter(|(k, _)| *k == key) {
            return Ok(channel.clone());
        }
        *kept = None;
        let tls = if state.config.is_https() {
            let ours = files.and_then(|f| CertificateDer::from_pem_file(&f.cert).ok());
            let host = ServerName::try_from(state.config.host()).map_err(Fail::broken)?;
            Some((connector(ours)?, host))
        } else {
            None
        };
        let channel = connect(lore.port, tls).await?;
        *kept = Some((key, channel.clone()));
        Ok(channel)
    }
}

type Tls = (tokio_rustls::TlsConnector, ServerName<'static>);

async fn connect(port: u16, tls: Option<Tls>) -> Result<Channel, Fail> {
    let dial = tower::service_fn(move |_| {
        let tls = tls.clone();
        async move {
            let tcp = TcpStream::connect(("127.0.0.1", port)).await?;
            tcp.set_nodelay(true)?;
            let stream: Box<dyn Stream> = match tls {
                Some((tls, host)) => Box::new(tls.connect(host, tcp).await?),
                None => Box::new(tcp),
            };
            Ok::<_, std::io::Error>(TokioIo::new(stream))
        }
    });
    let to = Endpoint::from_shared(format!("http://127.0.0.1:{port}")).map_err(Fail::broken)?;
    match tokio::time::timeout(CONNECT, to.connect_with_connector(dial)).await {
        Ok(Ok(channel)) => Ok(channel),
        Ok(Err(e)) if bad_certificate(&e) => Err(Fail::Certificate),
        Ok(Err(_)) => Err(Fail::Off),
        Err(_) => Err(Fail::Slow),
    }
}

trait Stream: tokio::io::AsyncRead + tokio::io::AsyncWrite + Send + Unpin {}
impl<T: tokio::io::AsyncRead + tokio::io::AsyncWrite + Send + Unpin> Stream for T {}

fn bad_certificate(e: &(dyn Error + 'static)) -> bool {
    let mut at = Some(e);
    while let Some(e) = at {
        // An io error hands on its inner error's source, not the inner error itself.
        let inner = e.downcast_ref::<std::io::Error>().and_then(|e| e.get_ref()).and_then(|e| e.downcast_ref::<rustls::Error>());
        if matches!(inner.or_else(|| e.downcast_ref()), Some(rustls::Error::InvalidCertificate(_))) {
            return true;
        }
        at = e.source();
    }
    false
}

fn connector(ours: Option<CertificateDer<'static>>) -> Result<tokio_rustls::TlsConnector, Fail> {
    let provider = Arc::new(crate::tls::crypto());
    let verifier = Arc::new(Ours { leaf: ours, provider: provider.clone() });
    let mut config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(Fail::broken)?
        .dangerous()
        .with_custom_certificate_verifier(verifier)
        .with_no_client_auth();
    config.alpn_protocols = vec![b"h2".to_vec()];
    Ok(Arc::new(config).into())
}

/// Takes the very certificate the child was given (it may be one no authority signed), or one that is valid for this server's
/// name (the owner's own, in local.toml). Nothing else: whatever else answers on the port would get people's tokens.
#[derive(Debug)]
struct Ours {
    leaf: Option<CertificateDer<'static>>,
    provider: Arc<rustls::crypto::CryptoProvider>,
}

impl ServerCertVerifier for Ours {
    fn verify_server_cert(
        &self,
        leaf: &CertificateDer<'_>,
        chain: &[CertificateDer<'_>],
        host: &ServerName<'_>,
        ocsp: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        if self.leaf.as_ref().is_some_and(|ours| ours == leaf) {
            return Ok(ServerCertVerified::assertion());
        }
        rustls_platform_verifier::Verifier::new(self.provider.clone())?.verify_server_cert(leaf, chain, host, ocsp, now)
    }
    // Whoever shows a certificate must also hold its key.
    fn verify_tls12_signature(&self, m: &[u8], c: &CertificateDer<'_>, s: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, s, &self.provider.signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, m: &[u8], c: &CertificateDer<'_>, s: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, s, &self.provider.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider.signature_verification_algorithms.supported_schemes()
    }
}

/// Lore's server as one person sees it.
#[derive(Clone)]
pub struct Client {
    state: AppState,
    caller: Caller,
    channel: Channel,
    token: Arc<Mutex<(MetadataValue<Ascii>, Instant)>>,
}

impl Client {
    pub async fn new(state: &AppState, caller: Caller) -> Result<Self, Fail> {
        let channel = state.lore.0.browse.line.get(state).await?;
        let token = Arc::new(Mutex::new((bearer(state, &caller)?, Instant::now())));
        Ok(Self { state: state.clone(), caller, channel, token })
    }

    async fn token(&self) -> Result<MetadataValue<Ascii>, Fail> {
        let mut token = self.token.lock().await;
        if token.1.elapsed() > RENEW {
            if !auth::is_alive(&self.state, &self.caller).await {
                return Err(Fail::SignedOut);
            }
            *token = (bearer(&self.state, &self.caller)?, Instant::now());
        }
        Ok(token.0.clone())
    }

    async fn request<T>(&self, repo: Option<Id>, message: T) -> Result<Request<T>, Fail> {
        let mut request = Request::new(message);
        request.metadata_mut().insert("authorization", self.token().await?);
        if let Some(repo) = repo {
            request.metadata_mut().insert_bin("lore-partition-bin", MetadataValue::from_bytes(&repo));
        }
        Ok(request)
    }

    async fn ready(&self) -> Result<tonic::client::Grpc<Channel>, Fail> {
        let mut grpc = tonic::client::Grpc::new(self.channel.clone()).max_decoding_message_size(MAX_MESSAGE);
        // The channel connects again by itself; that it can't means nobody is there.
        grpc.ready().await.map_err(|_| Fail::Off)?;
        Ok(grpc)
    }

    /// One answer. `call` is one of [`super::wire::call`].
    pub async fn one<Q, A>(&self, call: &'static str, repo: Option<Id>, message: Q) -> Result<A, Fail>
    where
        Q: Message + Send + Sync + 'static,
        A: Message + Default + Send + Sync + 'static,
    {
        let request = self.request(repo, message).await?;
        let codec = tonic_prost::ProstCodec::<Q, A>::default();
        Ok(self.ready().await?.unary(request, PathAndQuery::from_static(call), codec).await?.into_inner())
    }

    /// Many answers. Dropping the stream ends the work on the other side too.
    pub async fn many<Q, A>(&self, call: &'static str, repo: Option<Id>, message: Q) -> Result<Streaming<A>, Fail>
    where
        Q: Message + Send + Sync + 'static,
        A: Message + Default + Send + Sync + 'static,
    {
        let request = self.request(repo, message).await?;
        let codec = tonic_prost::ProstCodec::<Q, A>::default();
        Ok(self.ready().await?.server_streaming(request, PathAndQuery::from_static(call), codec).await?.into_inner())
    }

    /// Many questions, and their answers in any order.
    pub async fn each<Q, A>(&self, call: &'static str, repo: Option<Id>, messages: Vec<Q>) -> Result<Streaming<A>, Fail>
    where
        Q: Message + Send + Sync + 'static,
        A: Message + Default + Send + Sync + 'static,
    {
        let request = self.request(repo, futures_util::stream::iter(messages)).await?;
        let codec = tonic_prost::ProstCodec::<Q, A>::default();
        Ok(self.ready().await?.streaming(request, PathAndQuery::from_static(call), codec).await?.into_inner())
    }
}

fn bearer(state: &AppState, caller: &Caller) -> Result<MetadataValue<Ascii>, Fail> {
    let token = crate::oidc::reading_token(state, &caller.person).map_err(Fail::broken)?;
    let mut value: MetadataValue<Ascii> = format!("Bearer {token}").parse().map_err(|_| Fail::broken("a token that is no header"))?;
    value.set_sensitive(true);
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A TLS server with this certificate, for as many connections as come. Its port.
    async fn listen(cert: &rcgen::CertifiedKey<rcgen::KeyPair>) -> u16 {
        crate::tls::use_ring();
        let key = rustls::pki_types::PrivateKeyDer::Pkcs8(cert.signing_key.serialize_der().into());
        let mut config = rustls::ServerConfig::builder_with_provider(Arc::new(crate::tls::crypto())).with_safe_default_protocol_versions().unwrap().with_no_client_auth().with_single_cert(vec![cert.cert.der().clone()], key).unwrap();
        config.alpn_protocols = vec![b"h2".to_vec()];
        let tls = tokio_rustls::TlsAcceptor::from(Arc::new(config));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((tcp, _)) = listener.accept().await {
                let tls = tls.clone();
                tokio::spawn(async move {
                    let service = hyper::service::service_fn(|_| async { Ok::<_, hyper::Error>(hyper::Response::new(axum::body::Body::empty())) });
                    if let Ok(stream) = tls.accept(tcp).await {
                        let _ = hyper::server::conn::http2::Builder::new(hyper_util::rt::TokioExecutor::new()).serve_connection(TokioIo::new(stream), service).await;
                    }
                });
            }
        });
        port
    }

    #[tokio::test]
    async fn only_the_childs_own_certificate_is_taken() {
        let make = || rcgen::generate_simple_self_signed(vec!["mango.example.com".into()]).unwrap();
        let (ours, theirs) = (make(), make());
        let host = ServerName::try_from("mango.example.com").unwrap();
        let port = listen(&ours).await;
        let trust = |c: Option<&rcgen::CertifiedKey<rcgen::KeyPair>>| Some((connector(c.map(|c| c.cert.der().clone())).unwrap(), host.clone()));
        assert!(connect(port, trust(Some(&ours))).await.is_ok());
        // The right name on a certificate nobody vouches for is not enough.
        assert_eq!(connect(port, trust(Some(&theirs))).await.unwrap_err(), Fail::Certificate);
        assert_eq!(connect(port, trust(None)).await.unwrap_err(), Fail::Certificate);
        assert_eq!(connect(1, None).await.unwrap_err(), Fail::Off);
    }
}
