//! What every request handler has: the database, the folder everything is kept in, and the settings.

use std::path::PathBuf;
use std::sync::Arc;

use tokio::sync::watch;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;

use crate::backup;
use crate::db::{Db, Schema};
use crate::tls::Certs;

#[derive(Debug, Clone)]
pub struct Config {
    /// Everything Mango Cloud keeps: the database, SSH keys, certificates, Lore's binary and store, the assets.
    pub data_dir: PathBuf,
    /// Where people reach it, without a trailing slash: `https://mango.example.com`, or a loopback `http://` address
    /// while trying it out. The OIDC issuer, invite links and Lore's address are all made from it.
    pub public_url: String,
    /// A proxy in front does HTTPS and names the visitor in `X-Forwarded-For`.
    pub behind_proxy: bool,
    /// Whether to look for a newer release, once a day and when an admin says so.
    pub update_check: bool,
    /// Where root's update service says how it went; none when there is no such service. See [`crate::updates`].
    pub updater: Option<PathBuf>,
}

impl Config {
    /// People reach it over HTTPS (built in, or a proxy's): cookies are `Secure` then.
    pub fn is_https(&self) -> bool {
        self.public_url.starts_with("https://")
    }

    /// The host people type, without a port.
    pub fn host(&self) -> String {
        url::Url::parse(&self.public_url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default()
    }
}

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: Db,
    /// What signing in keeps in memory: how often it was tried.
    pub auth: Arc<crate::auth::Auth>,
    /// The certificate in use, as files, and word of each new one. See [`Certs`].
    pub certs: Certs,
    /// For requests to other servers (a release's files, GitHub). No timeout of its own: set one per request.
    pub http: reqwest::Client,
    /// Cancelled when the server stops: streams end, children are asked to stop.
    pub shutdown: CancellationToken,
    /// Bump it (`send_modify(|n| *n += 1)`) whenever a sign-in ended or a role changed: streams then check theirs at once.
    pub ended: watch::Sender<u64>,
    /// The Lore server's supervisor.
    pub lore: crate::lore::Lore,
    /// The environments: servers and machines, their terminals, this server's SSH key.
    pub envs: crate::envs::Envs,
    /// What the last update check found, and what was asked for.
    pub updates: crate::updates::Updates,
    /// The Planner's event streams.
    pub planner: crate::planner::Live,
    /// The asset collections' event streams, and who is at their files.
    pub assets: crate::assets::Assets,
    /// Background work the server waits for (up to 20 s) after `shutdown`: spawn on it what must end properly.
    pub tasks: TaskTracker,
}

impl AppState {
    /// Every module's tables, in one place for the server, the command line and tests.
    pub fn schemas() -> [&'static Schema; 8] {
        [&crate::auth::SCHEMA, &crate::github::SCHEMA, &crate::oidc::SCHEMA, &crate::lore::SCHEMA, &crate::planner::SCHEMA, &crate::assets::SCHEMA, &crate::envs::SCHEMA, &crate::updates::SCHEMA]
    }

    pub fn new(config: Config, certs: Certs) -> Result<Self, String> {
        let db = Db::open(&config.data_dir.join(crate::db::FILE), &Self::schemas(), || {
            let name = backup::make(&config.data_dir, backup::Why::Update)?;
            // Not on stdout: that is the answer of a command such as `setup-code`.
            eprintln!("Copied the database to backups/{name} before updating it");
            Ok(())
        })?;
        crate::tls::use_ring();
        let http = reqwest::Client::builder()
            .user_agent("mango-cloud")
            .connect_timeout(std::time::Duration::from_secs(15))
            .https_only(!cfg!(test))
            .build()
            .map_err(|e| format!("Could not prepare HTTPS requests: {e}"))?;
        let envs = crate::envs::Envs::new(&config)?;
        Ok(Self {
            config: Arc::new(config),
            db,
            auth: Arc::default(),
            certs,
            http,
            shutdown: CancellationToken::new(),
            ended: watch::channel(0).0,
            lore: Default::default(),
            envs,
            updates: Default::default(),
            planner: Default::default(),
            assets: Default::default(),
            tasks: TaskTracker::new(),
        })
    }

    /// A state on a scratch folder, plain HTTP on loopback.
    #[cfg(test)]
    pub fn for_tests(data_dir: &std::path::Path) -> Self {
        let config = Config {
            data_dir: data_dir.to_path_buf(),
            public_url: "http://localhost:8480".into(),
            behind_proxy: false,
            update_check: false,
            updater: None,
        };
        Self::new(config, Certs::none()).expect("a state for tests")
    }
}
