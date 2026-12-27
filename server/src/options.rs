//! The command line, each option also as an environment variable, and what makes sense together.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::PathBuf;

use clap::{Args, Parser, Subcommand};
use url::Url;

use crate::state::Config;
use crate::tls::{Acme, Source};

#[derive(Debug, Parser)]
#[command(name = "mango-cloud", version, about = "Mango Cloud: environments, Lore and the Planner in one self-hosted place")]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Run the server
    Serve(Serve),
    /// Print the code the first owner's account is made with
    SetupCode(DataDir),
    /// Give someone a new password, printed once
    ResetPassword {
        #[command(flatten)]
        data: DataDir,
        /// Whose
        handle: String,
    },
    /// Sign Lore's tokens with a new key; the old one stays valid for a day
    RotateKey(DataDir),
    /// Copy the database into the backups folder now, beside a running server
    Backup {
        #[command(flatten)]
        data: DataDir,
        /// For the installer: not one of those someone asked for
        #[arg(long, hide = true)]
        before_update: bool,
    },
    /// For the installer, when it took an update back and the server is stopped: put back the newest copy this version can read,
    /// if it can't read the database any more
    #[command(hide = true)]
    GoBack(DataDir),
    /// Get a domain to lead to this server: adds the record at Cloudflare, or shows the one to add
    Domain {
        /// Asked for when left out
        domain: Option<String>,
        /// A file to write the domain to, for the installer
        #[arg(long, hide = true)]
        write: Option<PathBuf>,
    },
}

#[derive(Debug, Args)]
pub struct DataDir {
    /// The folder everything is kept in
    #[arg(long, env = "MANGO_CLOUD_DATA_DIR", default_value = "/var/lib/mango-cloud")]
    pub data_dir: PathBuf,
}

#[derive(Debug, Args)]
pub struct Serve {
    #[command(flatten)]
    pub data: DataDir,
    /// Where people reach it, e.g. https://mango.example.com
    #[arg(long, env = "MANGO_CLOUD_PUBLIC_URL", default_value = "http://localhost:8480")]
    pub public_url: String,
    /// Address and port to listen on [default: every address on 443 with HTTPS, 127.0.0.1:8480 without]
    #[arg(long, env = "MANGO_CLOUD_LISTEN")]
    pub listen: Option<SocketAddr>,
    /// A certificate of your own (PEM, with its chain), instead of one from Let's Encrypt; read again when it changes
    #[arg(long, env = "MANGO_CLOUD_TLS_CERT")]
    pub tls_cert: Option<PathBuf>,
    /// The certificate's private key (PEM)
    #[arg(long, env = "MANGO_CLOUD_TLS_KEY")]
    pub tls_key: Option<PathBuf>,
    /// Where Let's Encrypt may write to about the certificate
    #[arg(long, env = "MANGO_CLOUD_ACME_EMAIL")]
    pub acme_email: Option<String>,
    /// Another ACME directory than Let's Encrypt's
    #[arg(long, env = "MANGO_CLOUD_ACME_DIRECTORY")]
    pub acme_directory: Option<String>,
    /// The authority (PEM) to trust for that directory's own HTTPS
    #[arg(long, env = "MANGO_CLOUD_ACME_CA")]
    pub acme_ca: Option<PathBuf>,
    /// A proxy in front does HTTPS: listen with plain HTTP and trust its X-Forwarded-For
    #[arg(long, env = "MANGO_CLOUD_BEHIND_PROXY", value_parser = clap::builder::FalseyValueParser::new())]
    pub behind_proxy: bool,
    /// Never ask GitHub whether there is a newer release
    #[arg(long, env = "MANGO_CLOUD_NO_UPDATE_CHECK", value_parser = clap::builder::FalseyValueParser::new())]
    pub no_update_check: bool,
    /// Where the installer's update service says how an update went
    #[arg(long, env = "MANGO_CLOUD_UPDATER", hide = true)]
    pub updater: Option<PathBuf>,
}

/// What `serve` runs with, checked.
#[derive(Debug)]
pub struct Plan {
    pub config: Config,
    pub listen: SocketAddr,
    /// None: plain HTTP.
    pub tls: Option<Source>,
}

/// An empty variable in the service's settings file means it was not set.
fn given<T>(value: Option<T>, empty: impl Fn(&T) -> bool) -> Option<T> {
    value.filter(|v| !empty(v))
}

/// The address people use: a scheme, a host and maybe a port, nothing else.
fn public_url(text: &str) -> Result<Url, String> {
    let wrong = || format!("--public-url {text:?} must look like https://mango.example.com, without a path.");
    let url = Url::parse(text.trim()).map_err(|_| wrong())?;
    let plain = url.path() == "/" && url.query().is_none() && url.fragment().is_none() && url.username().is_empty() && url.password().is_none();
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none_or(str::is_empty) || !plain {
        return Err(wrong());
    }
    Ok(url)
}

fn is_loopback(url: &Url) -> bool {
    match url.host() {
        Some(url::Host::Domain(name)) => name == "localhost",
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

impl Serve {
    pub fn plan(self) -> Result<Plan, String> {
        let url = public_url(&self.public_url)?;
        let https = url.scheme() == "https";
        let cert = given(self.tls_cert, |p| p.as_os_str().is_empty());
        let key = given(self.tls_key, |p| p.as_os_str().is_empty());
        let email = given(self.acme_email, |e| e.trim().is_empty());
        if email.as_ref().is_some_and(|e| !e.contains('@') || e.contains(|c: char| c.is_whitespace() || c.is_control() || c == ',' || c == '?')) {
            return Err("--acme-email must be an email address.".into());
        }

        let tls = match (cert, key) {
            (Some(_), _) | (_, Some(_)) if self.behind_proxy => {
                return Err("--behind-proxy means the proxy has the certificate: leave out --tls-cert and --tls-key.".into());
            }
            (Some(cert), Some(key)) => Some(Source::Files { cert, key }),
            (None, None) if https && !self.behind_proxy => {
                let host = match url.host() {
                    Some(url::Host::Domain(name)) if name != "localhost" && name.contains('.') => name.to_string(),
                    _ => return Err("Let's Encrypt gives certificates to domain names only. Use one in --public-url, or give a certificate with --tls-cert and --tls-key.".into()),
                };
                Some(Source::Acme(Acme {
                    host,
                    email,
                    directory: given(self.acme_directory, |d| d.is_empty()),
                    directory_ca: given(self.acme_ca, |p| p.as_os_str().is_empty()),
                }))
            }
            (None, None) => None,
            _ => return Err("--tls-cert and --tls-key go together.".into()),
        };
        if tls.is_some() && !https {
            return Err("With a certificate, --public-url must start with https://.".into());
        }
        if !https && !is_loopback(&url) {
            return Err("Passwords and shells on your machines go through this address: --public-url must start with https:// unless it is this computer's own (http://localhost:8480).".into());
        }

        let listen = self.listen.unwrap_or(match tls {
            Some(_) => SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), 443),
            None => SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 8480),
        });
        if tls.is_none() && !listen.ip().is_loopback() && !self.behind_proxy {
            return Err(format!(
                "Without HTTPS the server listens on this computer only, not on {listen}. Set --public-url to its https:// address, or --behind-proxy when a proxy in front does HTTPS."
            ));
        }
        Ok(Plan {
            config: Config {
                data_dir: self.data.data_dir,
                public_url: url.as_str().trim_end_matches('/').to_string(),
                behind_proxy: self.behind_proxy,
                update_check: !self.no_update_check,
                updater: given(self.updater, |p| p.as_os_str().is_empty()),
            },
            listen,
            tls,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(args: &[&str]) -> Result<Plan, String> {
        let cli = Cli::try_parse_from(["mango-cloud", "serve"].iter().chain(args)).map_err(|e| e.to_string())?;
        match cli.command {
            Command::Serve(serve) => serve.plan(),
            _ => unreachable!(),
        }
    }

    #[test]
    fn plain_http_stays_on_this_computer() {
        let p = plan(&[]).unwrap();
        assert!(p.tls.is_none() && p.listen.ip().is_loopback());
        assert!(plan(&["--listen", "0.0.0.0:8480"]).is_err());
        assert!(plan(&["--listen", "[::]:8480"]).is_err());
        assert!(plan(&["--public-url", "http://mango.example.com"]).is_err());
        assert!(plan(&["--public-url", "http://mango.example.com", "--behind-proxy"]).is_err());
        let p = plan(&["--public-url", "https://mango.example.com", "--behind-proxy", "--listen", "0.0.0.0:8480"]).unwrap();
        assert!(p.tls.is_none() && p.config.is_https() && p.config.host() == "mango.example.com");
    }

    #[test]
    fn https_from_lets_encrypt_or_files() {
        let p = plan(&["--public-url", "https://Mango.example.com/", "--acme-email", "me@example.com"]).unwrap();
        assert_eq!(p.config.public_url, "https://mango.example.com");
        assert_eq!(p.listen.port(), 443);
        assert!(matches!(p.tls, Some(Source::Acme(a)) if a.host == "mango.example.com"));
        assert!(plan(&["--public-url", "https://10.0.0.1"]).is_err());
        assert!(plan(&["--public-url", "https://10.0.0.1", "--tls-cert", "c", "--tls-key", "k"]).is_ok());
        assert!(plan(&["--public-url", "https://a.example.com", "--tls-cert", "c"]).is_err());
        assert!(plan(&["--tls-cert", "c", "--tls-key", "k"]).is_err());
        assert!(plan(&["--public-url", "https://a.example.com", "--tls-cert", "c", "--tls-key", "k", "--behind-proxy"]).is_err());
    }

    #[test]
    fn an_address_is_only_an_address() {
        for bad in ["mango.example.com", "ftp://a.example.com", "https://a.example.com/x", "https://a.example.com/?q", "https://u:p@a.example.com", "https://"] {
            assert!(plan(&["--public-url", bad]).is_err(), "{bad}");
        }
        assert!(plan(&["--public-url", "https://a.example.com", "--acme-email", "x y@z"]).is_err());
    }
}
