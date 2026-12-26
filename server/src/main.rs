mod api;
mod auth;
mod db;
mod lore;
mod oidc;
mod planner;
mod state;

fn main() {
    println!("mango-server {}", env!("CARGO_PKG_VERSION"));
}
