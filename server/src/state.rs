//! What every request handler has: the database, the folder everything is kept in, and the settings.

use std::path::PathBuf;
use std::sync::Arc;

use crate::db::Db;

#[derive(Debug, Clone)]
pub struct Config {
    /// Everything Mango Server keeps: the database, SSH keys, certificates, Lore's binary and store.
    pub data_dir: PathBuf,
    /// Where people reach it, without a trailing slash: `https://mango.example.com`, or a loopback `http://` address
    /// while trying it out. The OIDC issuer, invite links and Lore's address are all made from it.
    pub public_url: String,
}

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: Db,
}
