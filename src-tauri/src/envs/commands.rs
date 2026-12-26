//! The environments' Tauri commands: each hands its arguments to the same function in `mango_envs`, which
//! Mango Server runs too.

use mango_envs::Ctx;
use tauri::State;

type Cx<'a> = State<'a, Ctx>;

#[tauri::command]
pub async fn env_hosts(ctx: Cx<'_>) -> Result<Vec<mango_envs::EnvHost>, String> {
    mango_envs::hosts::env_hosts(ctx.inner().clone()).await
}

#[tauri::command]
pub async fn env_host_save(ctx: Cx<'_>, host: mango_envs::EnvHost) -> Result<mango_envs::EnvHost, String> {
    mango_envs::hosts::env_host_save(ctx.inner().clone(), host).await
}

#[tauri::command]
pub async fn env_host_remove(ctx: Cx<'_>, id: String) -> Result<(), String> {
    mango_envs::hosts::env_host_remove(ctx.inner().clone(), id).await
}

#[tauri::command]
pub async fn env_ping(ctx: Cx<'_>, host_id: String) -> Result<bool, String> {
    mango_envs::hosts::env_ping(ctx.inner().clone(), host_id).await
}

#[tauri::command]
pub async fn env_probe(ctx: Cx<'_>, host_id: String) -> Result<mango_envs::hosts::EnvProbe, String> {
    mango_envs::hosts::env_probe(ctx.inner().clone(), host_id).await
}

#[tauri::command]
pub async fn env_machine_look(
    ctx: Cx<'_>,
    access: Option<mango_envs::machine::EnvMachineAccess>,
    host_id: Option<String>,
) -> Result<mango_envs::machine::EnvMachineLook, String> {
    mango_envs::machine::env_machine_look(ctx.inner().clone(), access, host_id).await
}

#[tauri::command]
pub async fn env_machine_add(ctx: Cx<'_>, input: mango_envs::machine::EnvMachineInput) -> Result<mango_envs::EnvHost, String> {
    mango_envs::machine::env_machine_add(ctx.inner().clone(), input).await
}

#[tauri::command]
pub async fn env_machine_setup(
    ctx: Cx<'_>,
    host_id: String,
    components: Vec<String>,
    versions: Option<mango_envs::recipes::Versions>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    mango_envs::machine::env_machine_setup(ctx.inner().clone(), host_id, components, versions, cols, rows).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn env_machine_lore(
    ctx: Cx<'_>,
    host_id: String,
    lore: mango_envs::lore_machines::LoreSetup,
    action: String,
    email: Option<String>,
    admin: Option<bool>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    mango_envs::machine::env_machine_lore(ctx.inner().clone(), host_id, lore, action, email, admin, cols, rows).await
}

#[tauri::command]
pub async fn env_machine_lore_save(
    ctx: Cx<'_>,
    host_id: String,
    lore: Option<mango_envs::lore_machines::LoreSetup>,
) -> Result<mango_envs::EnvHost, String> {
    mango_envs::machine::env_machine_lore_save(ctx.inner().clone(), host_id, lore).await
}

#[tauri::command]
pub async fn env_instances(ctx: Cx<'_>, host_id: String) -> Result<Vec<mango_envs::incus::EnvInstance>, String> {
    mango_envs::incus::env_instances(ctx.inner().clone(), host_id).await
}

#[tauri::command]
pub async fn env_instance_action(ctx: Cx<'_>, host_id: String, instance: String, action: String) -> Result<(), String> {
    mango_envs::incus::env_instance_action(ctx.inner().clone(), host_id, instance, action).await
}

#[tauri::command]
pub async fn env_rename(ctx: Cx<'_>, host_id: String, instance: String, new_name: String) -> Result<Option<String>, String> {
    mango_envs::incus::env_rename(ctx.inner().clone(), host_id, instance, new_name).await
}

#[tauri::command]
pub async fn env_resize(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    input: mango_envs::incus::EnvResizeInput,
) -> Result<Option<String>, String> {
    mango_envs::incus::env_resize(ctx.inner().clone(), host_id, instance, input).await
}

#[tauri::command]
pub async fn env_create(ctx: Cx<'_>, input: mango_envs::incus::EnvCreateInput, cols: u16, rows: u16) -> Result<String, String> {
    mango_envs::incus::env_create(ctx.inner().clone(), input, cols, rows).await
}

#[tauri::command]
pub async fn env_server_shell(ctx: Cx<'_>, host_id: String, cols: u16, rows: u16) -> Result<String, String> {
    mango_envs::server::env_server_shell(ctx.inner().clone(), host_id, cols, rows).await
}

#[tauri::command]
pub async fn env_server_setup(ctx: Cx<'_>, host_id: String, cols: u16, rows: u16) -> Result<String, String> {
    mango_envs::server::env_server_setup(ctx.inner().clone(), host_id, cols, rows).await
}

#[tauri::command]
pub async fn env_components(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
) -> Result<Vec<mango_envs::recipes::EnvComponent>, String> {
    mango_envs::recipes::env_components(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn env_install(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    components: Vec<String>,
    versions: Option<mango_envs::recipes::Versions>,
    unity: Option<mango_envs::recipes::UnityEditor>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    mango_envs::recipes::env_install(ctx.inner().clone(), host_id, instance, components, versions, unity, cols, rows).await
}

#[tauri::command]
pub async fn env_versions(ctx: Cx<'_>, component: String) -> Result<Vec<mango_envs::recipes::EnvVersion>, String> {
    mango_envs::recipes::env_versions(ctx.inner().clone(), component).await
}

#[tauri::command]
pub async fn env_lore_server(ctx: Cx<'_>, host_id: String, instance: String) -> Result<mango_envs::lore::EnvLoreServer, String> {
    mango_envs::lore::env_lore_server(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
pub async fn env_lore_publish(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    address: String,
    port: u16,
) -> Result<mango_envs::lore::EnvLoreServer, String> {
    mango_envs::lore::env_lore_publish(ctx.inner().clone(), host_id, instance, address, port).await
}

#[tauri::command]
pub async fn env_lore_unpublish(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
) -> Result<mango_envs::lore::EnvLoreServer, String> {
    mango_envs::lore::env_lore_unpublish(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
pub async fn env_host_addresses(ctx: Cx<'_>, host_id: String) -> Result<mango_envs::lore::EnvHostAddresses, String> {
    mango_envs::lore::env_host_addresses(ctx.inner().clone(), host_id).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn env_lore_auth(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    action: String,
    sign_in: Option<mango_envs::lore_auth::LoreSignIn>,
    email: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    mango_envs::lore::env_lore_auth(ctx.inner().clone(), host_id, instance, action, sign_in, email, cols, rows).await
}

#[tauri::command]
pub async fn env_shell(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    mango_envs::remote::env_shell(ctx.inner().clone(), host_id, instance, cwd, cols, rows).await
}

#[tauri::command]
pub async fn env_login(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    tool: String,
    host: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    mango_envs::remote::env_login(ctx.inner().clone(), host_id, instance, tool, host, cols, rows).await
}

#[tauri::command]
pub async fn env_agent_auth(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
) -> Result<Vec<mango_envs::agent_auth::AuthStatus>, String> {
    mango_envs::remote::env_agent_auth(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
pub async fn env_prepare_dir(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    dir: String,
    clone_url: Option<String>,
    git_init: Option<bool>,
    lore: Option<mango_envs::lore_url::LoreNew>,
) -> Result<String, String> {
    mango_envs::remote::env_prepare_dir(ctx.inner().clone(), host_id, instance, dir, clone_url, git_init, lore).await
}

#[tauri::command]
pub async fn env_list_dir(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    dir: String,
) -> Result<mango_envs::remote::EnvDirListing, String> {
    mango_envs::remote::env_list_dir(ctx.inner().clone(), host_id, instance, dir).await
}

#[tauri::command]
pub async fn env_desktop_open(ctx: Cx<'_>, host_id: String, instance: String) -> Result<mango_envs::remote::EnvDesktop, String> {
    mango_envs::remote::env_desktop_open(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
pub async fn env_desktop_close(ctx: Cx<'_>, host_id: String, instance: String) -> Result<(), String> {
    mango_envs::remote::env_desktop_close(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
pub async fn env_shares(ctx: Cx<'_>, host_id: String, instance: String) -> Result<Vec<mango_envs::shares::EnvShare>, String> {
    mango_envs::shares::env_shares(ctx.inner().clone(), host_id, instance).await
}

#[tauri::command]
pub async fn env_share_create(
    ctx: Cx<'_>,
    host_id: String,
    instance: String,
    label: String,
    via: String,
    expires_in_days: Option<u32>,
    tailnet_port: Option<bool>,
) -> Result<mango_envs::shares::EnvShareLink, String> {
    mango_envs::shares::env_share_create(ctx.inner().clone(), host_id, instance, label, via, expires_in_days, tailnet_port).await
}

#[tauri::command]
pub async fn env_share_revoke(ctx: Cx<'_>, host_id: String, instance: String, share_id: String) -> Result<(), String> {
    mango_envs::shares::env_share_revoke(ctx.inner().clone(), host_id, instance, share_id).await
}

#[tauri::command]
pub async fn env_join_preview(ctx: Cx<'_>, link: String) -> Result<mango_envs::join::EnvJoinPreview, String> {
    mango_envs::join::env_join_preview(ctx.inner().clone(), link).await
}

#[tauri::command]
pub async fn env_join(ctx: Cx<'_>, link: String, name: Option<String>) -> Result<mango_envs::EnvHost, String> {
    mango_envs::join::env_join(ctx.inner().clone(), link, name).await
}
