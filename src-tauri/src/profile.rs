use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager};
use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn registry_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data(app)?.join("profiles.json"))
}

fn read_registry(app: &AppHandle) -> Result<Value, String> {
    let path = registry_path(app)?;
    if !path.exists() {
        return Ok(json!({"schemaVersion": 1, "profiles": []}));
    }
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

fn write_registry(app: &AppHandle, registry: &Value) -> Result<(), String> {
    let path = registry_path(app)?;
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(
        path,
        format!(
            "{}\n",
            serde_json::to_string_pretty(registry).map_err(|e| e.to_string())?
        ),
    )
    .map_err(|e| e.to_string())
}

fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}
fn appdata_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join("AppData/Roaming"))
}

fn slugify(value: &str) -> String {
    let mut out = String::new();
    for ch in value.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let result = out.trim_matches('-').to_string();
    if result.is_empty() {
        "profile".into()
    } else {
        result
    }
}

fn profiles_mut(registry: &mut Value) -> &mut Vec<Value> {
    registry["profiles"].as_array_mut().unwrap()
}

fn protect_secret(value: &str) -> Result<String, String> {
    let mut input = value.as_bytes().to_vec();
    let source = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_mut_ptr(),
    };
    let mut target = CRYPT_INTEGER_BLOB::default();
    let ok = unsafe {
        CryptProtectData(
            &source,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut target,
        )
    };
    if ok == 0 {
        return Err("Windows DPAPI failed to protect the API key".into());
    }
    let bytes = unsafe { std::slice::from_raw_parts(target.pbData, target.cbData as usize) };
    let encoded = STANDARD.encode(bytes);
    unsafe {
        LocalFree(target.pbData as *mut std::ffi::c_void);
    }
    Ok(encoded)
}

fn store_secret(
    app: &AppHandle,
    profile_id: &str,
    provider_id: &str,
    value: &str,
) -> Result<(), String> {
    let file = app_data(app)?.join("secrets.dpapi.json");
    let mut data: Value = if file.exists() {
        serde_json::from_str(&fs::read_to_string(&file).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?
    } else {
        json!({})
    };
    let key = format!("{}:{}", profile_id, provider_id);
    data[key] = json!({"dpapi": protect_secret(value)?});
    fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(
        file,
        format!(
            "{}\n",
            serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?
        ),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_profiles(app: AppHandle, include_deleted: Option<bool>) -> Result<Vec<Value>, String> {
    let registry = read_registry(&app)?;
    Ok(registry["profiles"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|p| include_deleted.unwrap_or(false) || p["status"] != "deleted")
        .collect())
}

#[tauri::command]
pub fn create_profile(app: AppHandle, input: Value) -> Result<Value, String> {
    let name = input["name"].as_str().unwrap_or("").trim();
    if name.is_empty() {
        return Err("Profile name is required".into());
    }
    let mut registry = read_registry(&app)?;
    let base = slugify(name);
    let mut id = base.clone();
    let mut n = 2;
    while registry["profiles"]
        .as_array()
        .unwrap_or(&vec![])
        .iter()
        .any(|p| p["id"] == id)
    {
        id = format!("{}-{}", base, n);
        n += 1;
    }
    let codex_home = home_dir()
        .join(".codex-profiles")
        .join(&id)
        .join("codex-home");
    let user_data = appdata_dir()
        .join("Codex Profiles")
        .join(&id)
        .join("user-data");
    let launcher = home_dir()
        .join("Desktop")
        .join("Codex Profiles")
        .join(format!("{}.cmd", name));
    fs::create_dir_all(&codex_home).map_err(|e| e.to_string())?;
    fs::create_dir_all(&user_data).map_err(|e| e.to_string())?;
    fs::create_dir_all(launcher.parent().unwrap()).map_err(|e| e.to_string())?;
    let provider_type = input["provider"]["type"]
        .as_str()
        .unwrap_or("third_party_responses");
    let provider_name = input["provider"]["displayName"]
        .as_str()
        .unwrap_or("Provider");
    let model = input["provider"]["model"].as_str().unwrap_or("gpt-5.2");
    let profile = json!({
      "id": id, "name": name, "status": "active",
      "paths": {"codexAppPath": input["codexAppPath"].as_str().unwrap_or("ChatGPT.exe"), "codexHome": codex_home, "userDataDir": user_data, "launcherPath": launcher},
      "provider": {"type": provider_type, "id": if provider_type == "official_openai" {"openai"} else {"proxy"}, "displayName": provider_name, "baseUrl": input["provider"]["baseUrl"], "wireApi": "responses", "envKeyName": if provider_type == "official_openai" {"OPENAI_API_KEY"} else {"CODEX_PROFILE_API_KEY"}, "model": model, "reasoningEffort": input["provider"]["reasoningEffort"].as_str().unwrap_or("medium")},
      "auth": {"mode": input["authMode"].as_str().unwrap_or("api_key")},
      "appearance": {"iconBackgroundColor": input["appearance"]["iconBackgroundColor"].as_str().unwrap_or("#34C759")},
      "launch": {"lastLaunchedAt": null, "lastKnownPid": null, "lastKnownUserDataDir": user_data},
      "timestamps": {"createdAt": chrono::Utc::now().to_rfc3339(), "updatedAt": chrono::Utc::now().to_rfc3339()}
    });
    if let Some(api_key) = input["provider"]["apiKey"]
        .as_str()
        .filter(|value| !value.is_empty())
    {
        store_secret(
            &app,
            &id,
            if provider_type == "official_openai" {
                "openai"
            } else {
                "proxy"
            },
            api_key,
        )?;
    }
    let config = format!("model = \"{}\"\n", model.replace('"', ""));
    fs::write(codex_home.join("config.toml"), config).map_err(|e| e.to_string())?;
    profiles_mut(&mut registry).push(profile.clone());
    write_registry(&app, &registry)?;
    Ok(
        json!({"profile": profile, "configPath": codex_home.join("config.toml"), "launcherPath": launcher}),
    )
}

#[tauri::command]
pub fn delete_profile(app: AppHandle, profile_id: String) -> Result<Value, String> {
    update_status(&app, &profile_id, "deleted")
}
#[tauri::command]
pub fn restore_profile(app: AppHandle, profile_id: String) -> Result<Value, String> {
    update_status(&app, &profile_id, "active")
}

#[tauri::command]
pub fn permanently_delete_profile(app: AppHandle, profile_id: String) -> Result<Value, String> {
    let mut registry = read_registry(&app)?;
    let index = profiles_mut(&mut registry)
        .iter()
        .position(|p| p["id"] == profile_id)
        .ok_or("Profile not found")?;
    let profile = profiles_mut(&mut registry).remove(index);
    for key in ["codexHome", "userDataDir", "launcherPath"] {
        if let Some(raw) = profile["paths"][key].as_str() {
            let target = PathBuf::from(raw);
            if target.exists() {
                fs::remove_dir_all(&target)
                    .or_else(|_| fs::remove_file(&target))
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    write_registry(&app, &registry)?;
    Ok(json!({"ok": true}))
}

#[tauri::command]
pub fn open_profile(app: AppHandle, profile_id: String) -> Result<Value, String> {
    let profiles = list_profiles(app.clone(), Some(true))?;
    let profile = profiles
        .into_iter()
        .find(|p| p["id"] == profile_id)
        .ok_or("Profile not found")?;
    let executable = profile["paths"]["codexAppPath"]
        .as_str()
        .unwrap_or("ChatGPT.exe");
    let codex_home = profile["paths"]["codexHome"].as_str().unwrap_or("");
    let user_data = profile["paths"]["userDataDir"].as_str().unwrap_or("");
    let child = Command::new(executable)
        .arg(format!("--user-data-dir={}", user_data))
        .env("CODEX_HOME", codex_home)
        .spawn()
        .map_err(|e| format!("Failed to launch Codex: {e}"))?;
    Ok(json!({"pid": child.id()}))
}

fn update_status(app: &AppHandle, id: &str, status: &str) -> Result<Value, String> {
    let mut registry = read_registry(app)?;
    let profile = profiles_mut(&mut registry)
        .iter_mut()
        .find(|p| p["id"] == id)
        .ok_or("Profile not found")?;
    profile["status"] = json!(status);
    write_registry(app, &registry)?;
    Ok(json!({"ok": true}))
}

#[tauri::command]
pub fn profiles_runtime(app: AppHandle) -> Result<Vec<Value>, String> {
    let profiles = list_profiles(app.clone(), Some(false))?;
    let output = Command::new("powershell.exe").args(["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"]).output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout);
    let rows: Vec<Value> = serde_json::from_str::<Value>(&text)
        .ok()
        .map(|v| {
            if v.is_array() {
                v.as_array().cloned().unwrap_or_default()
            } else {
                vec![v]
            }
        })
        .unwrap_or_default();
    Ok(profiles.into_iter().map(|p| { let dir=p["paths"]["userDataDir"].as_str().unwrap_or(""); let row=rows.iter().find(|r| r["CommandLine"].as_str().unwrap_or("").contains(dir)); json!({"profileId":p["id"],"status":if row.is_some(){"running"}else{"not_running"},"pid":row.and_then(|r|r["ProcessId"].as_i64()),"detail":"Matched by user-data-dir"}) }).collect())
}
