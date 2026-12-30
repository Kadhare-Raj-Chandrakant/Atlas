pub mod voice;

use tauri::State;
use crate::database::connection::Database;
use crate::models::{Entry, EntryProjection, EntityInput, EntitySummary, EntityDetail, EntityCard, EntityAlias, SearchResults, MemoryChunkResult, RelatedEntitiesResponse, GlobalGraphResponse, MemoryInsights};

#[tauri::command]
pub fn save_entry(state: State<Database>, entry: Entry) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::upsert_entry(&conn, &entry).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn load_entry_by_date(state: State<Database>, date: String) -> Result<Option<Entry>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::find_entry_by_date(&conn, &date).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_entities(
    state: State<Database>,
    entry_id: String,
    entities: Vec<EntityInput>,
) -> Result<(), String> {
    let mut conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::save_entities_tx(&mut conn, &entry_id, &entities)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn get_dates_with_entries(
    state: State<Database>,
    year: i32,
    month: u32,
) -> Result<Vec<String>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::find_dates_in_month(&conn, year, month).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_entities(
    state: State<Database>,
    query: Option<String>,
) -> Result<Vec<EntitySummary>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::get_entities(&conn, query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn search_all(state: State<Database>, query: String) -> Result<SearchResults, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::search_all(&conn, &query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_related_entities(
    state: State<Database>,
    entity_id: String,
) -> Result<Option<RelatedEntitiesResponse>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::get_related_entities(&conn, &entity_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_global_graph(state: State<Database>) -> Result<GlobalGraphResponse, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::get_global_graph(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_memory_insights(state: State<Database>) -> Result<MemoryInsights, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::get_memory_insights(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_entity_detail(
    state: State<Database>,
    entity_id: String,
) -> Result<Option<EntityDetail>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::get_entity_detail(&conn, &entity_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn find_entries_between_dates(
    state: State<Database>,
    from_date: String,
    to_date: String,
    limit: Option<i64>,
) -> Result<Vec<EntryProjection>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::find_entries_between_dates(&conn, &from_date, &to_date, limit.unwrap_or(50))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn find_recent_entries(
    state: State<Database>,
    days: i64,
    limit: Option<i64>,
) -> Result<Vec<EntryProjection>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::find_recent_entries(&conn, days, limit.unwrap_or(50))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn find_entries_by_entity_name(
    state: State<Database>,
    entity_name: String,
    limit: Option<i64>,
) -> Result<Vec<EntryProjection>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::find_entries_by_entity_name(&conn, &entity_name, limit.unwrap_or(50))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn search_memory_chunks(
    state: State<Database>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<MemoryChunkResult>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::search_memory_chunks(&conn, &query, limit.unwrap_or(10))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_matching_entity_cards(
    state: State<Database>,
    message: String,
    max_cards: Option<i64>,
) -> Result<Vec<EntityCard>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::get_matching_entity_cards(&conn, &message, max_cards.unwrap_or(3))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_entity_alias(
    state: State<Database>,
    alias: String,
    entity_name_or_id: String,
) -> Result<Option<EntityAlias>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::add_entity_alias(&conn, &alias, &entity_name_or_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_entity_aliases(state: State<Database>) -> Result<Vec<EntityAlias>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::list_entity_aliases(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_entity_card(
    state: State<Database>,
    entity_id: String,
) -> Result<Option<EntityCard>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    crate::repositories::build_entity_card(&conn, &entity_id).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Local AI Engine lifecycle (single-app one-click setup for non-tech users)
// ---------------------------------------------------------------------------

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSetupStatus {
    pub stage: String,
    pub message: String,
}

fn emit_ai_status(app: &tauri::AppHandle, stage: &str, message: &str) {
    use tauri::Emitter;
    let _ = app.emit(
        "ai-setup-status",
        AiSetupStatus {
            stage: stage.to_string(),
            message: message.to_string(),
        },
    );
}

fn ollama_is_reachable() -> bool {
    let addr: std::net::SocketAddr = match "127.0.0.1:11434".parse() {
        Ok(a) => a,
        Err(_) => return false,
    };
    std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_millis(600)).is_ok()
}

fn find_ollama_binary() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let p = std::path::PathBuf::from(local)
                .join("Programs")
                .join("Ollama")
                .join("ollama.exe");
            if p.exists() {
                return Some(p);
            }
        }
        let check = std::process::Command::new("where.exe")
            .arg("ollama")
            .output();
        if let Ok(out) = check {
            if out.status.success() {
                if let Some(first) = String::from_utf8_lossy(&out.stdout).lines().next() {
                    let p = std::path::PathBuf::from(first.trim());
                    if p.exists() {
                        return Some(p);
                    }
                }
            }
        }
        None
    }
    #[cfg(not(target_os = "windows"))]
    {
        for candidate in ["/usr/local/bin/ollama", "/usr/bin/ollama", "/opt/homebrew/bin/ollama"] {
            let p = std::path::PathBuf::from(candidate);
            if p.exists() {
                return Some(p);
            }
        }
        let check = std::process::Command::new("which").arg("ollama").output();
        if let Ok(out) = check {
            if out.status.success() {
                let first = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !first.is_empty() {
                    return Some(std::path::PathBuf::from(first));
                }
            }
        }
        None
    }
}

fn spawn_ollama_serve(bin: &std::path::Path) -> Result<(), String> {
    let mut cmd = std::process::Command::new(bin);
    cmd.arg("serve")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to start local AI engine: {}", e))
}

fn wait_for_ollama(timeout_secs: u64) -> bool {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(timeout_secs);
    while std::time::Instant::now() < deadline {
        if ollama_is_reachable() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
    false
}

#[tauri::command]
pub fn start_ai_engine_if_installed() -> Result<bool, String> {
    if ollama_is_reachable() {
        return Ok(true);
    }
    if let Some(bin) = find_ollama_binary() {
        spawn_ollama_serve(&bin)?;
        return Ok(wait_for_ollama(10));
    }
    Ok(false)
}

#[tauri::command]
pub async fn ensure_ai_engine(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        if ollama_is_reachable() {
            emit_ai_status(&app, "ready", "AI engine is ready.");
            return Ok("running".to_string());
        }

        if let Some(bin) = find_ollama_binary() {
            emit_ai_status(&app, "starting", "Starting AI engine...");
            spawn_ollama_serve(&bin)?;
            if wait_for_ollama(15) {
                emit_ai_status(&app, "ready", "AI engine is ready.");
                return Ok("started".to_string());
            }
            return Err("AI engine installed but did not start in time.".to_string());
        }

        #[cfg(target_os = "windows")]
        {
            emit_ai_status(&app, "downloading", "Downloading Atlas AI engine...");
            let installer_path = std::env::temp_dir().join("AtlasOllamaSetup.exe");
            let mut dl_cmd = std::process::Command::new("curl.exe");
            dl_cmd
                .args([
                    "-fL",
                    "--retry",
                    "2",
                    "-o",
                    installer_path.to_str().unwrap_or("AtlasOllamaSetup.exe"),
                    "https://ollama.com/download/OllamaSetup.exe",
                ]);
            {
                use std::os::windows::process::CommandExt;
                dl_cmd.creation_flags(0x0800_0000);
            }
            let dl_status = dl_cmd
                .status()
                .map_err(|e| format!("Download failed: {}", e))?;
            if !dl_status.success() {
                let _ = std::fs::remove_file(&installer_path);
                return Err("Could not download the local AI engine. Check your internet connection.".to_string());
            }

            emit_ai_status(&app, "installing", "Installing Atlas AI engine...");
            let install_status = std::process::Command::new(&installer_path)
                .args(["/VERYSILENT", "/NORESTART", "/SP-"])
                .status()
                .map_err(|e| format!("Install failed: {}", e))?;
            let _ = std::fs::remove_file(&installer_path);
            if !install_status.success() {
                return Err("Silent installation of the AI engine did not complete.".to_string());
            }

            emit_ai_status(&app, "starting", "Starting AI engine...");
            if !wait_for_ollama(10) {
                if let Some(bin) = find_ollama_binary() {
                    spawn_ollama_serve(&bin)?;
                }
            }
            if wait_for_ollama(20) {
                emit_ai_status(&app, "ready", "AI engine is ready.");
                return Ok("installed".to_string());
            }
            return Err("AI engine installed, but please wait a moment and try again.".to_string());
        }

        #[cfg(target_os = "linux")]
        {
            emit_ai_status(&app, "installing", "Installing Atlas AI engine...");
            let status = std::process::Command::new("sh")
                .args(["-c", "curl -fsSL https://ollama.com/install.sh | sh"])
                .status()
                .map_err(|e| format!("Install failed: {}", e))?;
            if !status.success() {
                return Err("Could not install the local AI engine automatically.".to_string());
            }
            emit_ai_status(&app, "starting", "Starting AI engine...");
            if !wait_for_ollama(10) {
                if let Some(bin) = find_ollama_binary() {
                    spawn_ollama_serve(&bin)?;
                }
            }
            if wait_for_ollama(20) {
                emit_ai_status(&app, "ready", "AI engine is ready.");
                return Ok("installed".to_string());
            }
            return Err("AI engine installed, but did not start in time.".to_string());
        }

        #[cfg(not(any(target_os = "windows", target_os = "linux")))]
        {
            Err("Automatic AI engine setup is currently supported on Windows and Linux. Please install Ollama from ollama.com.".to_string())
        }
    })
    .await
    .map_err(|e| format!("Setup task failed: {}", e))?
}

// ---------------------------------------------------------------------------
// Localhost Ollama proxy (avoids WebView2/tauri.localhost CORS 403 errors)
// ---------------------------------------------------------------------------

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaHttpResponse {
    pub status: u16,
    pub body: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaStreamChunk {
    pub stream_id: String,
    pub line: String,
}

fn ensure_loopback_url(url: &str) -> Result<(), String> {
    if url.starts_with("http://localhost:") || url.starts_with("http://127.0.0.1:") {
        Ok(())
    } else {
        Err("Only local Ollama URLs (localhost / 127.0.0.1) are allowed.".to_string())
    }
}

fn curl_bin() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "curl.exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        "curl"
    }
}

fn apply_no_window(cmd: &mut std::process::Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let _ = cmd;
}

#[tauri::command]
pub async fn ollama_http(
    method: String,
    url: String,
    body: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<OllamaHttpResponse, String> {
    ensure_loopback_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<OllamaHttpResponse, String> {
        use std::io::Write;
        let max_time = timeout_secs.unwrap_or(60).to_string();
        let mut cmd = std::process::Command::new(curl_bin());
        cmd.args([
            "-sS",
            "--max-time",
            &max_time,
            "-X",
            &method,
            "-w",
            "\n__ATLAS_STATUS__:%{http_code}",
        ]);
        if body.is_some() {
            cmd.args(["-H", "Content-Type: application/json", "--data-binary", "@-"]);
        }
        cmd.arg(&url)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        apply_no_window(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to invoke curl: {}", e))?;

        if let Some(payload) = body {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(payload.as_bytes());
            }
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Local AI request failed: {}", e))?;

        if !output.status.success() {
            let err_text = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err_text.is_empty() {
                "Could not reach local AI engine.".to_string()
            } else {
                err_text
            });
        }

        let raw = String::from_utf8_lossy(&output.stdout).to_string();
        if let Some(idx) = raw.rfind("\n__ATLAS_STATUS__:") {
            let body_part = raw[..idx].to_string();
            let code_str = raw[idx + "\n__ATLAS_STATUS__:".len()..].trim();
            let status = code_str.parse::<u16>().unwrap_or(0);
            Ok(OllamaHttpResponse {
                status,
                body: body_part,
            })
        } else {
            Ok(OllamaHttpResponse { status: 200, body: raw })
        }
    })
    .await
    .map_err(|e| format!("Request task failed: {}", e))?
}

#[tauri::command]
pub async fn ollama_http_stream(
    app: tauri::AppHandle,
    stream_id: String,
    url: String,
    body: String,
    timeout_secs: Option<u64>,
) -> Result<(), String> {
    ensure_loopback_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        use std::io::{BufRead, BufReader, Write};
        use tauri::Emitter;

        let max_time = timeout_secs.unwrap_or(300).to_string();
        let mut cmd = std::process::Command::new(curl_bin());
        cmd.args([
            "-sS",
            "-N",
            "--no-buffer",
            "--fail-with-body",
            "--max-time",
            &max_time,
            "-X",
            "POST",
            "-H",
            "Content-Type: application/json",
            "--data-binary",
            "@-",
            &url,
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
        apply_no_window(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start stream: {}", e))?;

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(body.as_bytes());
        }

        if let Some(stdout) = child.stdout.take() {
            let reader = BufReader::new(stdout);
            for line_res in reader.lines() {
                if let Ok(line) = line_res {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        let _ = app.emit(
                            "ollama-stream",
                            OllamaStreamChunk {
                                stream_id: stream_id.clone(),
                                line: trimmed.to_string(),
                            },
                        );
                    }
                }
            }
        }

        let status = child
            .wait()
            .map_err(|e| format!("Stream failed: {}", e))?;
        if !status.success() {
            let mut err_buf = String::new();
            if let Some(stderr) = child.stderr.take() {
                use std::io::Read;
                let mut s = stderr;
                let _ = s.read_to_string(&mut err_buf);
            }
            let msg = err_buf.trim().to_string();
            return Err(if msg.is_empty() {
                "Local AI stream failed.".to_string()
            } else {
                msg
            });
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Stream task failed: {}", e))?
}
