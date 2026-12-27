#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![app_info, environment_get, profiles_list, profiles_runtime, announcement_get])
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
  serde_json::json!({
    "codexAppPath": "",
    "codexExecutablePath": "",
    "codexAppExists": false,
    "codexExecutableExists": false,
    "codexCliPath": null,
    "codexCliVersion": null,
    "nodePath": null,
    "nodeVersion": null,
    "checks": [{"id":"tauri-runtime","label":"Tauri runtime","status":"pass","importance":"required","detail":"Tauri 2 shell is running."}]
  })
}

#[tauri::command]
fn profiles_list() -> Vec<serde_json::Value> { Vec::new() }

#[tauri::command]
fn profiles_runtime() -> Vec<serde_json::Value> { Vec::new() }

#[tauri::command]
fn announcement_get() -> serde_json::Value { serde_json::json!({"item":null,"source":"none"}) }
