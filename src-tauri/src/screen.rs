//! Whether a remote environment has the screenshot tool (`mango-screen`), which every agent run there then gets
//! (`app/agents/screen.ts`). The tool itself is installed with a desktop (`SCREENSHOT` in `mango-envs`' recipes) and
//! started by the agent's CLI inside the environment.

use std::time::Duration;

use tauri::AppHandle;

/// `test -x` answers 0 or 1; anything else is a problem of the connection or the environment.
fn answer(code: Option<i32>) -> Option<bool> {
    match code {
        Some(0) => Some(true),
        Some(1) => Some(false),
        _ => None,
    }
}

#[tauri::command]
pub async fn screen_tool(app: AppHandle, project_path: String) -> Result<bool, String> {
    crate::git::blocking(move || {
        let Some(env) = crate::vcs::env_at(&app, &project_path) else { return Ok(false) };
        let argv = ["test", "-x", mango_envs::recipes::SCREEN_LAUNCHER].map(String::from);
        let out = env?.run_plain(&[], &argv, None, 4096, Duration::from_secs(20))?;
        answer(out.code).ok_or_else(|| out.error("Could not look for the screenshot tool"))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::answer;

    #[test]
    fn only_a_clear_answer_counts() {
        assert_eq!((answer(Some(0)), answer(Some(1))), (Some(true), Some(false)));
        assert_eq!((answer(Some(255)), answer(None)), (None, None));
    }
}
