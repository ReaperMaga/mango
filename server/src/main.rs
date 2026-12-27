mod api;
mod assets;
mod auth;
mod backup;
mod db;
mod domain;
mod envs;
mod files;
mod github;
mod http;
mod lore;
mod oidc;
mod options;
mod planner;
mod server;
mod state;
#[cfg(test)]
mod testing;
mod tls;
mod updates;
mod web;

use std::net::{Ipv4Addr, SocketAddr};
use std::path::Path;
use std::process::ExitCode;
use std::time::Duration;

use clap::Parser;
use tokio::net::TcpListener;
use tokio::signal::unix::{signal, SignalKind};

use options::{Cli, Command, Plan};
use state::{AppState, Config};

fn main() -> ExitCode {
    let result = match Cli::parse().command {
        Command::Serve(options) => options.plan().and_then(serve),
        Command::SetupCode(dir) => setup_code(&dir.data_dir),
        Command::ResetPassword { data, handle } => reset_password(&data.data_dir, &handle),
        Command::RotateKey(dir) => rotate_key(&dir.data_dir),
        Command::Backup { data, before_update } => backup(&data.data_dir, if before_update { backup::Why::Update } else { backup::Why::Asked }),
        Command::GoBack(dir) => go_back(&dir.data_dir),
        Command::Domain { domain, write } => runtime().and_then(|r| domain::run(r, domain, write.as_deref())),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("mango-cloud: {e}");
            ExitCode::FAILURE
        }
    }
}

/// Started by root on a folder that belongs to the service's own user: go on as that user, so the database never gets files
/// the service can't open, and nothing here runs as root.
fn become_owner(dir: &Path) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    let Ok(meta) = std::fs::metadata(dir) else { return Ok(()) };
    // SAFETY: plain system calls, before any other thread was started.
    unsafe {
        if libc::geteuid() != 0 || meta.uid() == 0 {
            return Ok(());
        }
        if libc::setgroups(0, std::ptr::null()) != 0 || libc::setgid(meta.gid()) != 0 || libc::setuid(meta.uid()) != 0 {
            return Err(format!("Could not go on as the user {} belongs to: {}", dir.display(), std::io::Error::last_os_error()));
        }
    }
    Ok(())
}

fn runtime() -> Result<tokio::runtime::Runtime, String> {
    tokio::runtime::Builder::new_multi_thread().enable_all().build().map_err(|e| e.to_string())
}

/// Whether a server keeps its things in this folder.
fn is_server(dir: &Path) -> Result<(), String> {
    if dir.join(db::FILE).is_file() {
        return Ok(());
    }
    Err(format!("There is no Mango Cloud in {}. Start it once, or name its folder with --data-dir.", dir.display()))
}

/// The state of a server that has been started before, for a command beside it.
fn existing(dir: &Path) -> Result<AppState, String> {
    become_owner(dir)?;
    is_server(dir)?;
    let config = Config { data_dir: dir.to_path_buf(), public_url: "http://localhost".into(), behind_proxy: false, update_check: false, updater: None };
    AppState::new(config, tls::Certs::none())
}

fn setup_code(dir: &Path) -> Result<(), String> {
    let state = existing(dir)?;
    match runtime()?.block_on(auth::setup_code(&state))? {
        Some(code) => println!("{code}"),
        None => return Err("This server is set up already: sign in, or ask an admin for an invite.".into()),
    }
    Ok(())
}

fn backup(dir: &Path, why: backup::Why) -> Result<(), String> {
    become_owner(dir)?;
    is_server(dir)?;
    println!("{}", dir.join("backups").join(backup::make(dir, why)?).display());
    Ok(())
}

fn go_back(dir: &Path) -> Result<(), String> {
    become_owner(dir)?;
    is_server(dir)?;
    match backup::go_back(dir)? {
        Some(name) => println!("Put back the copy {name}. What the newer version had is in backups/ too."),
        None => println!("This version can read the database as it is."),
    }
    Ok(())
}

/// The way back in for someone who forgot their password: whoever runs this has the server's own files.
fn reset_password(dir: &Path, handle: &str) -> Result<(), String> {
    let state = existing(dir)?;
    let password = runtime()?.block_on(auth::reset_password(&state, handle))?;
    println!("{password}");
    eprintln!("That is {handle}'s new password, shown only now. Change it after signing in.");
    Ok(())
}

/// A running server signs with the new key from its next token on.
fn rotate_key(dir: &Path) -> Result<(), String> {
    existing(dir)?;
    oidc::rotate(dir)?;
    println!("Lore's tokens are signed with a new key from now on. Nobody has to sign in again.");
    Ok(())
}

fn serve(plan: Plan) -> Result<(), String> {
    become_owner(&plan.config.data_dir)?;
    files::private_dir(&plan.config.data_dir)?;
    let runtime = runtime()?;
    let result = runtime.block_on(run(plan));
    // A thread still blocked on something slow must not hold the program.
    runtime.shutdown_timeout(Duration::from_secs(2));
    result
}

async fn run(plan: Plan) -> Result<(), String> {
    let listener = listen(plan.listen).await?;
    let (tls, certs) = match &plan.tls {
        Some(source) => {
            let (tls, certs) = tls::start(source, &plan.config.data_dir)?;
            (Some(tls), certs)
        }
        None => (None, tls::Certs::none()),
    };
    let state = AppState::new(plan.config, certs)?;
    let router = http::router(state.clone());
    let (mut term, mut int) =
        (signal(SignalKind::terminate()).map_err(|e| e.to_string())?, signal(SignalKind::interrupt()).map_err(|e| e.to_string())?);

    println!("Mango Cloud {} on {}, reached at {}", env!("CARGO_PKG_VERSION"), plan.listen, state.config.public_url);
    if let Some(code) = auth::setup_code(&state).await? {
        println!("Not set up yet. Open {} and use the setup code {code}", state.config.public_url);
    }
    lore::start(&state);
    planner::start(&state);
    assets::start(&state);
    envs::start(&state);
    backup::start(&state);
    updates::start(&state);

    let answering = tokio::spawn(http::serve(listener, tls, state.clone(), router));
    tokio::select! {
        _ = term.recv() => {}
        _ = int.recv() => {}
    }
    println!("Stopping");
    state.shutdown.cancel();
    state.envs.shutdown();
    let _ = answering.await;
    state.tasks.close();
    if tokio::time::timeout(Duration::from_secs(20), state.tasks.wait()).await.is_err() {
        eprintln!("Some work did not end in time and was cut off.");
    }
    Ok(())
}

async fn listen(address: SocketAddr) -> Result<TcpListener, String> {
    let failed = |e: std::io::Error| match e.kind() {
        std::io::ErrorKind::PermissionDenied => {
            format!("Port {} needs a permission this program does not have (CAP_NET_BIND_SERVICE; the installed service has it).", address.port())
        }
        std::io::ErrorKind::AddrInUse => format!("Something else listens on {address} already."),
        _ => format!("Could not listen on {address}: {e}"),
    };
    match TcpListener::bind(address).await {
        // A computer without IPv6 has no `[::]` to listen on.
        Err(e) if address.ip().is_unspecified() && address.is_ipv6() && e.kind() != std::io::ErrorKind::PermissionDenied && e.kind() != std::io::ErrorKind::AddrInUse => {
            TcpListener::bind((Ipv4Addr::UNSPECIFIED, address.port())).await.map_err(failed)
        }
        other => other.map_err(failed),
    }
}
