//! Running a command by its name, as Mango Cloud's `POST /api/call/{command}` does: the same names,
//! arguments (camelCase, as the frontend sends them) and answers as the desktop's `call()`.
//!
//! Left out on purpose: `pty_spawn`, a shell on the computer Mango runs on, and `env_desktop_open`,
//! whose answer is a port on that computer.

use serde_json::Value;

use crate::Ctx;

macro_rules! commands {
    ($($module:ident :: $name:ident ( $($arg:ident : $ty:ty),* );)*) => {
        /// Every command [`dispatch`] knows.
        pub const COMMANDS: &[&str] = &[$(stringify!($name)),*];

        /// Run `command` with `args`. An unknown command, or arguments that do not fit, is an error a person can read.
        pub async fn dispatch(ctx: &Ctx, command: &str, args: Value) -> Result<Value, String> {
            // No arguments at all is the same as an empty object.
            let args = if args.is_null() { Value::Object(Default::default()) } else { args };
            match command {
                $(stringify!($name) => {
                    #[derive(serde::Deserialize)]
                    #[serde(rename_all = "camelCase")]
                    struct Args { $($arg: $ty),* }
                    #[allow(unused_variables)]
                    let a: Args = serde_json::from_value(args).map_err(|e| format!("{command} got arguments it can't use: {e}."))?;
                    let answer = crate::$module::$name(ctx.clone() $(, a.$arg)*).await?;
                    serde_json::to_value(answer).map_err(|e| format!("Could not send the answer of {command}: {e}"))
                })*
                _ => Err(format!("\"{command}\" can't be run here.")),
            }
        }
    };
}

commands! {
    hosts::env_hosts();
    hosts::env_host_save(host: crate::EnvHost);
    hosts::env_host_remove(id: String);
    hosts::env_ping(host_id: String);
    hosts::env_probe(host_id: String);
    machine::env_machine_look(access: Option<crate::machine::EnvMachineAccess>, host_id: Option<String>);
    machine::env_machine_add(input: crate::machine::EnvMachineInput);
    machine::env_machine_setup(host_id: String, components: Vec<String>, versions: Option<crate::recipes::Versions>, cols: u16, rows: u16);
    machine::env_machine_lore(host_id: String, lore: crate::lore_machines::LoreSetup, action: String, email: Option<String>, admin: Option<bool>, cols: u16, rows: u16);
    machine::env_machine_lore_save(host_id: String, lore: Option<crate::lore_machines::LoreSetup>);
    incus::env_instances(host_id: String);
    incus::env_instance_action(host_id: String, instance: String, action: String);
    incus::env_rename(host_id: String, instance: String, new_name: String);
    incus::env_resize(host_id: String, instance: String, input: crate::incus::EnvResizeInput);
    incus::env_create(input: crate::incus::EnvCreateInput, cols: u16, rows: u16);
    server::env_server_shell(host_id: String, cols: u16, rows: u16);
    server::env_server_setup(host_id: String, cols: u16, rows: u16);
    recipes::env_components(host_id: String, instance: String);
    recipes::env_install(host_id: String, instance: String, components: Vec<String>, versions: Option<crate::recipes::Versions>, unity: Option<crate::recipes::UnityEditor>, cols: u16, rows: u16);
    recipes::env_versions(component: String);
    lore::env_lore_server(host_id: String, instance: String);
    lore::env_lore_publish(host_id: String, instance: String, address: String, port: u16);
    lore::env_lore_unpublish(host_id: String, instance: String);
    lore::env_host_addresses(host_id: String);
    lore::env_lore_auth(host_id: String, instance: String, action: String, sign_in: Option<crate::lore_auth::LoreSignIn>, email: Option<String>, cols: u16, rows: u16);
    remote::env_shell(host_id: String, instance: String, cwd: Option<String>, cols: u16, rows: u16);
    remote::env_login(host_id: String, instance: String, tool: String, host: Option<String>, cols: u16, rows: u16);
    remote::env_agent_auth(host_id: String, instance: String);
    remote::env_prepare_dir(host_id: String, instance: String, dir: String, clone_url: Option<String>, git_init: Option<bool>, lore: Option<crate::lore_url::LoreNew>);
    remote::env_list_dir(host_id: String, instance: String, dir: String);
    remote::env_desktop_close(host_id: String, instance: String);
    shares::env_shares(host_id: String, instance: String);
    shares::env_share_create(host_id: String, instance: String, label: String, via: String, expires_in_days: Option<u32>, tailnet_port: Option<bool>);
    shares::env_share_revoke(host_id: String, instance: String, share_id: String);
    join::env_join_preview(link: String);
    join::env_join(link: String, name: Option<String>);
    pty::pty_write(id: String, data: String);
    pty::pty_resize(id: String, cols: u16, rows: u16);
    pty::pty_kill(id: String);
}

/// Whether [`dispatch`] knows `command`.
pub fn is_command(command: &str) -> bool {
    COMMANDS.contains(&command)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ctx::testing::TestShell;
    use serde_json::json;

    #[tokio::test]
    async fn never_a_shell_or_a_port_on_this_computer() {
        let ctx = Ctx::new(TestShell::new("dispatch-no"));
        for c in ["pty_spawn", "env_desktop_open", "fs_read_file", "agent_spawn", "", "env_hosts "] {
            assert!(!is_command(c), "{c}");
            let e = dispatch(&ctx, c, json!({ "cols": 80, "rows": 24 })).await.unwrap_err();
            assert!(e.contains("can't be run here"), "{c}: {e}");
        }
        assert!(COMMANDS.iter().all(|c| c.starts_with("env_") || ["pty_write", "pty_resize", "pty_kill"].contains(c)));
    }

    /// Every environment command the frontend can call is here, except the ones left out on purpose.
    #[test]
    fn knows_every_command_of_the_contract() {
        let ipc = include_str!("../../../app/types/ipc.ts");
        let i = ipc.find("export interface Commands").expect("the Commands interface");
        let mut seen = 0;
        for line in ipc[i..].lines() {
            let Some(name) = line.strip_prefix("  ").and_then(|l| l.split([':', '(', '?']).next()) else { continue };
            // `env_files` and `env_gitignore_add` are a project's .env files, nothing remote.
            if name.starts_with("env_") && !["env_files", "env_gitignore_add", "env_desktop_open"].contains(&name) {
                seen += 1;
                assert!(is_command(name), "{name}");
            }
        }
        assert!(seen > 30, "found {seen} commands in ipc.ts");
    }

    #[tokio::test]
    async fn takes_and_answers_what_the_frontend_does() {
        let shell = TestShell::new("dispatch");
        let ctx = Ctx::new(shell.clone());
        assert_eq!(dispatch(&ctx, "env_hosts", Value::Null).await.unwrap(), json!([]));
        let host = json!({ "id": "", "name": "Forge", "ssh": "me@forge", "port": 2222, "identityFile": null, "incusRemote": null, "tailscale": null });
        let saved = dispatch(&ctx, "env_host_save", json!({ "host": host })).await.unwrap();
        assert_eq!((saved["name"].as_str(), saved["port"].as_u64()), (Some("Forge"), Some(2222)));
        let list = dispatch(&ctx, "env_hosts", json!({})).await.unwrap();
        assert_eq!(list.as_array().unwrap().len(), 1);
        // camelCase arguments; what is missing or wrong is named.
        let e = dispatch(&ctx, "env_host_remove", json!({})).await.unwrap_err();
        assert!(e.contains("`id`"), "{e}");
        let e = dispatch(&ctx, "env_ping", json!({ "host_id": "x" })).await.unwrap_err();
        assert!(e.contains("`hostId`"), "{e}");
        let e = dispatch(&ctx, "env_ping", json!({ "hostId": "gone" })).await.unwrap_err();
        assert!(e.contains("no longer in Mango's list"), "{e}");
        assert_eq!(dispatch(&ctx, "env_host_remove", json!({ "id": saved["id"] })).await.unwrap(), Value::Null);
        assert!(dispatch(&ctx, "pty_write", json!({ "id": "none", "data": "x" })).await.unwrap_err().contains("not running"));
        std::fs::remove_dir_all(&shell.dir).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn terminals_stream_to_the_shell() {
        let shell = TestShell::new("pty");
        let ctx = Ctx::new(shell.clone());
        let argv = ["sh", "-c", "read x; echo got-$x; exit 3"].map(String::from).to_vec();
        let id = crate::pty::start(&ctx, None, 80, 24, argv, &[]).unwrap();
        dispatch(&ctx, "pty_resize", json!({ "id": id, "cols": 100, "rows": 30 })).await.unwrap();
        dispatch(&ctx, "pty_write", json!({ "id": id, "data": "hi\n" })).await.unwrap();
        for _ in 0..200 {
            if shell.events.lock().unwrap().iter().any(|(e, _)| e == "pty://exit") {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        let events = shell.events.lock().unwrap();
        let text: String = events.iter().filter(|(e, _)| e == "pty://data").filter_map(|(_, p)| p["data"].as_str()).collect();
        assert!(text.contains("got-hi"), "{text}");
        let (last, exit) = events.last().unwrap();
        assert_eq!(last, "pty://exit");
        assert_eq!((exit["id"].as_str(), exit["code"].as_i64()), (Some(id.as_str()), Some(3)));
    }
}
