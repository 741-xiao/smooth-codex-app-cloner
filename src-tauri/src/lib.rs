#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_info,
            environment_get,
            profile::list_profiles,
            profile::profiles_runtime,
            announcement_get,
            profile::create_profile,
            profile::delete_profile,
            profile::restore_profile,
            profile::permanently_delete_profile,
            profile::open_profile
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn app_info() -> serde_json::Value {
    serde_json::json!({
      "name": "Codex Manager Pro",
      "version": env!("CARGO_PKG_VERSION"),
      "author": "Codex Manager Pro",
      "authorUrl": "https://github.com/JqyModi",
      "repositoryUrl": "https://github.com/JqyModi/codex-multi-launcher",
      "releasesUrl": "https://github.com/JqyModi/codex-multi-launcher/releases/latest",
      "issuesUrl": "https://github.com/JqyModi/codex-multi-launcher/issues",
      "sponsorUrl": "https://github.com/sponsors/JqyModi",
      "productPageUrl": "https://jqymodi.github.io/codex-multi-launcher/"
    })
}

#[tauri::command]
fn environment_get() -> serde_json::Value {
    let cli_path = std::process::Command::new("where.exe")
        .arg("codex")
        .output()
        .ok()
        .and_then(|output| {
            let value = String::from_utf8_lossy(&output.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            if value.is_empty() {
                None
            } else {
                Some(value)
            }
        });
    let candidates = [
        std::env::var("LOCALAPPDATA")
            .ok()
            .map(|root| format!("{root}\\Programs\\ChatGPT\\ChatGPT.exe")),
        std::env::var("PROGRAMFILES")
            .ok()
            .map(|root| format!("{root}\\ChatGPT\\ChatGPT.exe")),
        Some("C:\\Program Files\\WindowsApps\\OpenAI.Codex\\app\\ChatGPT.exe".to_string()),
    ];
    let executable = candidates
        .into_iter()
        .flatten()
        .find(|path| std::path::Path::new(path).exists())
        .unwrap_or_default();
    let mut checks = vec![
        serde_json::json!({"id":"tauri-runtime","label":"Tauri runtime","status":"pass","importance":"required","detail":"Tauri 2 shell is running."}),
    ];
    if cli_path.is_some() {
        checks.push(serde_json::json!({"id":"codex-cli","label":"Codex CLI","status":"pass","importance":"optional","detail":"Codex CLI was found on PATH."}));
    }
    if !executable.is_empty() {
        checks.push(serde_json::json!({"id":"codex-desktop","label":"Codex Desktop","status":"pass","importance":"required","detail":"A desktop executable was found.","path":executable}));
    }
    serde_json::json!({
    "codexAppPath": executable,
    "codexExecutablePath": executable,
    "codexAppExists": !executable.is_empty(),
    "codexExecutableExists": !executable.is_empty(),
    "codexCliPath": cli_path,
      "codexCliVersion": null,
      "nodePath": null,
      "nodeVersion": null,
      "checks": [{"id":"tauri-runtime","label":"Tauri runtime","status":"pass","importance":"required","detail":"Tauri 2 shell is running."}]
    })
}

#[tauri::command]
fn announcement_get() -> serde_json::Value {
    serde_json::json!({"item":null,"source":"none"})
}
mod profile;
