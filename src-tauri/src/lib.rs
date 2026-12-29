mod agent_proc;
mod agent_sessions;
mod assets;
mod attachments;
mod agents;
mod auth;
mod blend;
mod browser;
mod browser_mcp;
mod browser_remote;
mod chats;
mod chats_remote;
mod chat_runs;
mod coordinator;
mod desktop_audio;
mod env_files;
mod envs;
mod file_ops;
mod files;
mod git;
mod github;
mod gitlab;
mod gitlab_items;
mod hosting;
mod gitlab_releases;
mod images;
mod lore;
mod lore_servers;
mod local_site;
mod lsp;
mod mango_cloud;
mod mcp;
mod mcp_http;
mod agents_mcp;
mod screen;
mod notify;
mod plastic;
mod plugin_data;
mod plugin_tools;
mod plugins;
mod projects;
mod providers;
mod releases;
mod run;
mod pty;
mod setup;
mod shells;
mod slices;
mod trash_bin;
mod updater;
mod vcs;
mod voice;
mod windows;

use mango_envs::bin;
use tauri::webview::{PageLoadEvent, PermissionKind, PermissionResponse};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = windows::with_quit_item(builder);
    builder
        // First: a second Mango (started by a mango:// link on Windows and Linux) hands its
        // arguments to this one (through the deep-link plugin, see `envs::join`) and exits.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| envs::join::focus_main(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        // Voice input records in the webview. Mango loads only its own pages, and recording
        // starts only when the user presses the microphone, so grant it without a second prompt
        // (WebKitGTK would otherwise deny it outright). Only for Mango's own views (`main`, `w-<n>`):
        // pages in the browser (`browser-*` webviews) get the webview's default answer.
        .on_permission_request(|webview, kind| match kind {
            PermissionKind::Microphone if windows::is_mango_window(webview.label()) => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .manage(agent_proc::AgentProcState::default())
        .manage(chat_runs::ChatRunsState::default())
        .manage(projects::ProjectsState::default())
        .manage(updater::UpdaterState::default())
        .manage(voice::VoiceState::default())
        .manage(envs::join::JoinLinkState::default())
        .manage(browser::BrowserState::default())
        .manage(agents_mcp::AgentsMcpState::default())
        .manage(plugin_tools::PluginToolsState::default())
        .manage(chats::ChatsState::default())
        .manage(lsp::LspState::default())
        .manage(slices::SlicesState::default())
        .manage(windows::CloseState::default())
        .manage(mcp::McpState::default())
        .manage(providers::ProvidersState::default())
        .manage(mango_cloud::MangoCloudState::default())
        .manage(plugins::PluginsState::default())
        .manage(plugin_data::PluginDataState::default())
        .manage(assets::AssetsState::default())
        .manage(browser_remote::RemoteBrowserState::default())
        .setup(|app| {
            app.manage(envs::context(app.handle()));
            // Before a window can start any: agents a killed Mango left at work.
            if let Some(dir) = agent_proc::left::folder(app.handle()) {
                agent_proc::left::end(&dir);
            }
            envs::join::setup_deep_link(app.handle());
            // Before the page asks for either list: Lore servers older builds set up on a machine move to Environments.
            lore_servers::migrate_machines(app.handle());
            // Keep the Lore CLI's background service running while Mango is open.
            lore::service::watch();
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                coordinator::cancel_questions(window.label());
                window.state::<slices::SlicesState>().window_gone(window.label());
                window.state::<agent_proc::AgentProcState>().window_gone(window.label());
                desktop_audio::close(window.label());
            }
            lsp::on_window_event(window, event);
            windows::on_event(window, event);
        })
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                coordinator::cancel_questions(webview.label());
                webview.state::<slices::SlicesState>().window_gone(webview.label());
                webview.state::<agent_proc::AgentProcState>().window_gone(webview.label());
                desktop_audio::close(webview.label());
                lsp::on_page_started(webview);
                windows::on_page_started(webview);
            }
            if payload.event() == PageLoadEvent::Finished && webview.label() == "main" {
                envs::join::page_loaded(webview.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            projects::recent_projects,
            projects::open_project,
            projects::forget_project,
            projects::create_project,
            projects::lore_init_info,
            projects::lore_init,
            projects::git_clone,
            projects::default_projects_dir,
            plugins::plugins_list,
            plugins::plugins_probe,
            plugins::plugins_install,
            plugins::plugins_add_local,
            plugins::plugins_set_enabled,
            plugins::plugins_remove,
            plugins::plugins_check_updates,
            plugins::plugins_update,
            plugins::plugins_read,
            plugins::plugins_asset,
            plugins::plugins_catalog,
            plugins::plugins_repos,
            plugins::plugins_repo_add,
            plugins::plugins_repo_remove,
            plugins::plugins_dir,
            plugins::plugins_reveal,
            plugin_data::plugin_data_list,
            plugin_data::plugin_data_get,
            plugin_data::plugin_data_count,
            plugin_data::plugin_data_changes,
            plugin_data::plugin_data_write,
            plugin_data::plugin_data_clear,
            assets::assets_folders,
            assets::assets_folder_add,
            assets::assets_folder_rename,
            assets::assets_folder_remove,
            assets::assets_list,
            assets::assets_make_folder,
            assets::assets_move,
            assets::assets_delete,
            assets::assets_copy_in,
            assets::assets_write,
            assets::assets_save,
            assets::assets_read,
            assets::assets_look_put,
            assets::assets_thumbs,
            assets::assets_guids,
            assets::assets_reveal,
            assets::assets_outside,
            assets::assets_outside_read,
            assets::assets_cancel,
            agents::detect_agents,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            shells::terminal_profiles,
            agent_proc::agent_spawn,
            agent_proc::agent_write,
            agent_proc::agent_close_stdin,
            agent_proc::agent_kill,
            agent_proc::agent_reconnect_now,
            chat_runs::chat_run_start,
            chat_runs::chat_run_attach,
            chat_runs::chat_run_holder,
            chat_runs::chat_run_leave,
            chat_runs::chat_run_stop,
            agent_sessions::agent_transcript,
            attachments::attachment_save,
            attachments::attachment_import,
            attachments::attachment_read,
            attachments::attachment_put_remote,
            images::chat_image,
            notify::notify,
            chats::chats_index,
            chats::chats_read,
            chats::chats_save,
            chats::orchestrations_load,
            chats::orchestrations_save,
            chats_remote::chats_remote_list,
            chats_remote::chats_remote_fetch,
            chats_remote::chats_remote_put,
            chats_remote::chats_remote_remove,
            chats_remote::runs_remote_list,
            chats_remote::runs_remote_fetch,
            chats_remote::runs_remote_put,
            chats_remote::runs_remote_remove,
            coordinator::coordinator_check,
            coordinator::run_workspace,
            slices::slice_op,
            slices::slice_op_cancel,
            coordinator::run_question,
            coordinator::plugin_question,
            coordinator::plugin_question_cancel,
            desktop_audio::desktop_audio_start,
            desktop_audio::desktop_audio_read,
            coordinator::coordinator_start,
            coordinator::coordinator_control,
            coordinator::coordinator_message,
            coordinator::coordinator_alive,
            auth::agent_auth_status,
            auth::agent_logout,
            setup::setup_check,
            setup::setup_install,
            lsp::lsp_servers,
            lsp::lsp_folder,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            lsp::lsp_install,
            vcs::git_status,
            vcs::git_diff,
            vcs::git_base,
            vcs::git_stage,
            vcs::git_unstage,
            vcs::git_discard,
            vcs::git_commit,
            vcs::git_fetch,
            vcs::git_pull,
            vcs::git_push,
            vcs::git_log,
            vcs::git_graph,
            vcs::git_commit_show,
            vcs::git_commit_diff,
            vcs::git_commit_bytes,
            vcs::git_branches,
            vcs::git_checkout,
            vcs::git_checkout_commit,
            vcs::git_init,
            vcs::git_branch_list,
            vcs::git_branch_create,
            vcs::git_checkout_remote,
            vcs::git_merge,
            vcs::git_merge_preview,
            vcs::git_rebase,
            vcs::git_operation_abort,
            vcs::git_operation_continue,
            vcs::git_operation_skip,
            vcs::git_conflict,
            vcs::git_conflict_take,
            vcs::git_conflict_history,
            vcs::git_branch_rename,
            vcs::git_branch_delete,
            vcs::git_after_merge,
            vcs::git_worktrees,
            vcs::git_worktree_add,
            vcs::git_worktree_remove,
            vcs::git_worktree_states,
            vcs::git_ahead,
            plastic::reviews::plastic_reviews,
            plastic::reviews::plastic_review_create,
            vcs::vcs_locks,
            vcs::vcs_lock,
            vcs::vcs_unlock,
            plastic::shelves::vcs_shelves,
            plastic::shelves::vcs_shelve,
            plastic::shelves::vcs_shelve_apply,
            plastic::shelves::vcs_shelve_delete,
            github::gh_item,
            github::gh_open_items,
            github::gh_repo_link,
            github::gh_merge,
            github::gh_pr_create,
            github::gh_issue_create,
            github::gh_issue_comment,
            github::gh_issue_close,
            github::gh_issue_edit,
            github::gh_issue_read,
            github::gh_issue_find,
            github::gh_run_workflow,
            github::gh_repo_push,
            github::gh_job,
            gitlab::gitlab_hosts,
            gitlab::gitlab_hosts_save,
            hosting::hosting_status,
            hosting::hosting_login,
            hosting::hosting_logout,
            lore_servers::lore_cli,
            lore_servers::lore_servers,
            lore_servers::lore_server_upsert,
            lore_servers::lore_server_remove,
            lore_servers::lore_server_check,
            lore_servers::lore_login,
            lore_servers::lore_logout,
            releases::gh_releases,
            releases::gh_runs,
            releases::gh_tag_run,
            releases::gh_run,
            releases::gh_run_action,
            files::fs_list_dir,
            files::fs_read_file,
            files::fs_read_bytes,
            blend::fs_blend_thumbnail,
            files::fs_write_file,
            files::fs_create_file,
            files::fs_delete_file,
            files::fs_inside,
            file_ops::fs_create_dir,
            file_ops::fs_rename,
            file_ops::fs_duplicate,
            file_ops::fs_delete,
            file_ops::fs_reveal,
            file_ops::fs_open_external,
            env_files::env_files,
            env_files::env_gitignore_add,
            updater::update_check,
            updater::update_download,
            updater::update_install,
            voice::voice_models,
            voice::voice_download,
            voice::voice_download_cancel,
            voice::voice_delete,
            voice::voice_prepare,
            voice::voice_transcribe,
            voice::voice_transcribe_cancel,
            envs::commands::env_hosts,
            envs::commands::env_host_save,
            envs::commands::env_host_remove,
            envs::commands::env_probe,
            envs::commands::env_machine_look,
            envs::commands::env_machine_add,
            envs::commands::env_machine_setup,
            envs::commands::env_machine_lore,
            envs::commands::env_machine_lore_save,
            envs::commands::env_ping,
            envs::commands::env_instances,
            envs::commands::env_instance_action,
            envs::commands::env_create,
            envs::commands::env_rename,
            envs::commands::env_resize,
            envs::commands::env_server_shell,
            envs::commands::env_server_setup,
            envs::commands::env_components,
            envs::commands::env_install,
            envs::commands::env_versions,
            envs::commands::env_lore_server,
            envs::commands::env_lore_publish,
            envs::commands::env_lore_auth,
            envs::commands::env_lore_unpublish,
            envs::commands::env_host_addresses,
            run::run_manifests,
            run::run_start,
            run::run_forward,
            run::run_unforward,
            envs::commands::env_shell,
            envs::commands::env_login,
            envs::commands::env_agent_auth,
            envs::commands::env_prepare_dir,
            envs::commands::env_list_dir,
            envs::commands::env_desktop_open,
            envs::commands::env_desktop_close,
            envs::commands::env_shares,
            envs::commands::env_share_create,
            envs::commands::env_share_revoke,
            envs::commands::env_join_preview,
            envs::commands::env_join,
            browser::browser_open,
            browser::browser_bounds,
            browser::browser_navigate,
            browser::browser_go,
            browser::browser_devtools,
            browser::browser_close,
            browser::browser_reset,
            browser::browser_screenshot,
            browser::browser_local_file,
            browser_mcp::browser_mcp,
            agents_mcp::agents_mcp,
            screen::screen_tool,
            agents_mcp::agent_call_answer,
            plugin_tools::plugin_tools_mcp,
            plugin_tools::plugin_tool_answer,
            mcp::mcp_servers,
            mcp::mcp_servers_save,
            mango_cloud::mango_cloud_account,
            mango_cloud::mango_cloud_connect,
            mango_cloud::mango_cloud_wait,
            mango_cloud::mango_cloud_cancel,
            mango_cloud::mango_cloud_disconnect,
            mango_cloud::mango_cloud_look,
            mango_cloud::mango_cloud_sync_save,
            mango_cloud::mango_cloud_planner,
            mango_cloud::mango_cloud_assets,
            mango_cloud::mango_cloud_asset_save,
            mango_cloud::mango_cloud_take,
            mango_cloud::mango_cloud_drop,
            mango_cloud::mango_cloud_put,
            mango_cloud::mango_cloud_people,
            mango_cloud::mango_cloud_let_in,
            mango_cloud::mango_cloud_destinations,
            providers::providers_list,
            providers::provider_key_save,
            providers::provider_key_clear,
            providers::provider_remote_set,
            providers::provider_custom_save,
            providers::provider_balance,
            windows::window_open,
            windows::window_focus,
            windows::window_list,
            windows::window_at,
            windows::window_alone,
            windows::window_close_heard,
            windows::window_close_answer,
            windows::window_unsaved,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Mango")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<envs::Ctx>().shutdown();
                app.state::<agent_proc::AgentProcState>().kill_all();
                app.state::<lsp::LspState>().kill_all();
                app.state::<slices::SlicesState>().kill_all();
                app.state::<browser_remote::RemoteBrowserState>().kill_all();
            }
        });
}
