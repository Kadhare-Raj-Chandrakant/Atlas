use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
const WHISPER_WIN_X64_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
const WHISPER_LINUX_X64_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-ubuntu-x64.tar.gz";
#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
const WHISPER_LINUX_ARM64_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-ubuntu-arm64.tar.gz";

const MODEL_BASE_FILE: &str = "ggml-base.bin";
const MODEL_BASE_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin";

const MODEL_TINY_EN_FILE: &str = "ggml-tiny.en.bin";
const MODEL_TINY_EN_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin";

const MIN_MODEL_BYTES: u64 = 10_000_000;

struct RunningServer {
    child: Child,
    port: u16,
    model_id: String,
    language: String,
}

impl Drop for RunningServer {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct WhisperServerState(Mutex<Option<RunningServer>>);

impl Default for WhisperServerState {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}

impl WhisperServerState {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.0.lock() {
            // Dropping RunningServer kills and reaps the child process.
            *guard = None;
        }
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSetupStatus {
    pub stage: String,
    pub message: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub ready: bool,
    pub engine_installed: bool,
    pub server_available: bool,
    pub installed_models: Vec<String>,
    pub active_model: Option<String>,
    pub platform_supported: bool,
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn emit_voice_status(app: &tauri::AppHandle, stage: &str, message: &str) {
    let _ = app.emit(
        "voice-setup-status",
        VoiceSetupStatus {
            stage: stage.to_string(),
            message: message.to_string(),
        },
    );
}

fn model_spec(model_id: &str) -> Result<(&'static str, &'static str, &'static str), String> {
    match model_id {
        "tiny.en" => Ok(("tiny.en", MODEL_TINY_EN_FILE, MODEL_TINY_EN_URL)),
        "base" | "" => Ok(("base", MODEL_BASE_FILE, MODEL_BASE_URL)),
        other => Err(format!("Unsupported voice model: {}", other)),
    }
}

fn normalize_language(model_id: &str, language: Option<&str>) -> String {
    if model_id == "tiny.en" {
        return "en".to_string();
    }
    match language.unwrap_or("en").trim().to_lowercase().as_str() {
        "auto" => "auto".to_string(),
        "hi" => "hi".to_string(),
        _ => "en".to_string(),
    }
}

fn voice_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not locate app data directory: {}", e))?;
    let dir = app_dir.join("voice");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create voice directory: {}", e))?;
    Ok(dir)
}

fn models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = voice_root(app)?.join("models");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create voice models directory: {}", e))?;
    Ok(dir)
}

fn bin_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = voice_root(app)?.join("bin");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create voice engine directory: {}", e))?;
    Ok(dir)
}

fn cli_binary_filename() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "whisper-cli.exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        "whisper-cli"
    }
}

fn server_binary_filename() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "whisper-server.exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        "whisper-server"
    }
}

fn search_binary_recursive(dir: &Path, target: &str, depth: usize) -> Option<PathBuf> {
    if depth == 0 {
        return None;
    }
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if name.eq_ignore_ascii_case(target) {
                    return Some(path);
                }
            }
        } else if path.is_dir() {
            if let Some(found) = search_binary_recursive(&path, target, depth - 1) {
                return Some(found);
            }
        }
    }
    None
}

fn find_named_binary(app: &tauri::AppHandle, filename: &str, bare_name: &str) -> Option<PathBuf> {
    if let Ok(local_bin) = bin_dir(app) {
        if let Some(found) = search_binary_recursive(&local_bin, filename, 4) {
            return Some(found);
        }
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("where.exe");
        cmd.arg(bare_name);
        super::apply_no_window(&mut cmd);
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                if let Some(first) = String::from_utf8_lossy(&out.stdout).lines().next() {
                    let p = PathBuf::from(first.trim());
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
        for prefix in ["/opt/homebrew/bin/", "/usr/local/bin/", "/usr/bin/"] {
            let p = PathBuf::from(format!("{}{}", prefix, bare_name));
            if p.exists() {
                return Some(p);
            }
        }
        let check = std::process::Command::new("which").arg(bare_name).output();
        if let Ok(out) = check {
            if out.status.success() {
                let first = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !first.is_empty() {
                    let p = PathBuf::from(first);
                    if p.exists() {
                        return Some(p);
                    }
                }
            }
        }
        None
    }
}

fn find_whisper_cli(app: &tauri::AppHandle) -> Option<PathBuf> {
    find_named_binary(app, cli_binary_filename(), "whisper-cli")
}

fn find_whisper_server(app: &tauri::AppHandle) -> Option<PathBuf> {
    find_named_binary(app, server_binary_filename(), "whisper-server")
}

fn is_valid_model_file(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|m| m.is_file() && m.len() >= MIN_MODEL_BYTES)
        .unwrap_or(false)
}

fn list_installed_models(app: &tauri::AppHandle) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(dir) = models_dir(app) {
        if is_valid_model_file(&dir.join(MODEL_BASE_FILE)) {
            out.push("base".to_string());
        }
        if is_valid_model_file(&dir.join(MODEL_TINY_EN_FILE)) {
            out.push("tiny.en".to_string());
        }
    }
    out
}

fn resolve_model(app: &tauri::AppHandle, requested: &str) -> Result<(&'static str, PathBuf), String> {
    let mdir = models_dir(app)?;
    let (canonical_id, filename, _) = model_spec(requested)?;
    let primary = mdir.join(filename);
    if is_valid_model_file(&primary) {
        return Ok((canonical_id, primary));
    }
    let alt = if canonical_id == "base" {
        ("tiny.en", MODEL_TINY_EN_FILE)
    } else {
        ("base", MODEL_BASE_FILE)
    };
    let alt_path = mdir.join(alt.1);
    if is_valid_model_file(&alt_path) {
        return Ok((alt.0, alt_path));
    }
    Err("No offline speech model is installed yet.".to_string())
}

fn pick_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Could not allocate local voice port: {}", e))?;
    listener
        .local_addr()
        .map(|a| a.port())
        .map_err(|e| format!("Could not read local voice port: {}", e))
}

fn port_is_open(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_millis(120)).is_ok()
}

fn wait_for_server(port: u16, child: &mut Child, timeout_secs: u64) -> Result<(), String> {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(timeout_secs);
    while std::time::Instant::now() < deadline {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("Offline voice server exited early ({}).", status));
        }
        if port_is_open(port) {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    Err("Offline voice server took too long to start.".to_string())
}

fn optimal_threads() -> String {
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let picked = cores.clamp(2, 6);
    picked.to_string()
}

fn ensure_server_running(
    app: &tauri::AppHandle,
    state: &WhisperServerState,
    requested_model: &str,
    requested_language: Option<&str>,
) -> Result<(u16, String, String), String> {
    let server_bin = match find_whisper_server(app) {
        Some(p) => p,
        None => return Err("NO_SERVER_BINARY".to_string()),
    };

    let (active_model, model_path) = resolve_model(app, requested_model)?;
    let lang = normalize_language(active_model, requested_language);

    {
        let mut guard = state.0.lock().map_err(|e| e.to_string())?;
        if let Some(srv) = guard.as_mut() {
            let alive = srv.child.try_wait().ok().flatten().is_none() && port_is_open(srv.port);
            if alive && srv.model_id == active_model && srv.language == lang {
                return Ok((srv.port, active_model.to_string(), lang));
            }
            // Config changed or process died — restart cleanly.
            *guard = None;
        }
    }

    let port = pick_free_port()?;
    let port_str = port.to_string();
    let threads = optimal_threads();

    let mut cmd = std::process::Command::new(&server_bin);
    cmd.args([
        "-m",
        model_path.to_str().unwrap_or(""),
        "--host",
        "127.0.0.1",
        "--port",
        &port_str,
        "-t",
        &threads,
        "-bs",
        "1",
        "-bo",
        "1",
        "-nf",
        "-nt",
        "-sns",
        "-l",
        &lang,
    ]);
    if let Some(parent) = server_bin.parent() {
        cmd.current_dir(parent);
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    super::apply_no_window(&mut cmd);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start offline voice server: {}", e))?;

    if let Err(err) = wait_for_server(port, &mut child, 15) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(err);
    }

    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    *guard = Some(RunningServer {
        child,
        port,
        model_id: active_model.to_string(),
        language: lang.clone(),
    });

    Ok((port, active_model.to_string(), lang))
}

fn download_file(url: &str, dest: &Path, timeout_secs: u64) -> Result<(), String> {
    let dest_str = dest
        .to_str()
        .ok_or_else(|| "Invalid destination path.".to_string())?;
    let max_time = timeout_secs.to_string();
    let mut cmd = std::process::Command::new(super::curl_bin());
    cmd.args([
        "-fL",
        "--retry",
        "2",
        "--max-time",
        &max_time,
        "-o",
        dest_str,
        url,
    ])
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::null())
    .stderr(std::process::Stdio::piped());
    super::apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to start download: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let _ = std::fs::remove_file(dest);
        return Err(if stderr.is_empty() {
            "Download failed. Check your internet connection and try again.".to_string()
        } else {
            format!("Download failed: {}", stderr)
        });
    }
    Ok(())
}

fn extract_archive(archive: &Path, target_dir: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let archive_str = archive
            .to_str()
            .ok_or_else(|| "Invalid archive path.".to_string())?;
        let target_str = target_dir
            .to_str()
            .ok_or_else(|| "Invalid extract path.".to_string())?;

        let mut tar_cmd = std::process::Command::new("tar.exe");
        tar_cmd
            .args(["-xf", archive_str, "-C", target_str])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::piped());
        super::apply_no_window(&mut tar_cmd);

        if let Ok(out) = tar_cmd.output() {
            if out.status.success() {
                return Ok(());
            }
        }

        let mut ps_cmd = std::process::Command::new("powershell.exe");
        let escaped_archive = archive_str.replace('\'', "''");
        let escaped_target = target_str.replace('\'', "''");
        let script = format!(
            "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
            escaped_archive, escaped_target
        );
        ps_cmd
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::piped());
        super::apply_no_window(&mut ps_cmd);

        let out = ps_cmd
            .output()
            .map_err(|e| format!("Failed to extract voice engine: {}", e))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(format!("Could not extract voice engine: {}", err));
        }
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let status = std::process::Command::new("tar")
            .args([
                "-xzf",
                archive.to_str().unwrap_or(""),
                "-C",
                target_dir.to_str().unwrap_or(""),
            ])
            .status()
            .map_err(|e| format!("Failed to extract voice engine: {}", e))?;
        if !status.success() {
            return Err("Could not extract voice engine archive.".to_string());
        }
        Ok(())
    }
}

fn ensure_engine_installed(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(existing) = find_whisper_server(app).or_else(|| find_whisper_cli(app)) {
        return Ok(existing);
    }

    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        let bdir = bin_dir(app)?;
        let zip_path =
            std::env::temp_dir().join(format!("atlas-whisper-{}.zip", uuid::Uuid::new_v4()));
        let _zip_guard = TempFileGuard(zip_path.clone());

        emit_voice_status(
            app,
            "downloading-engine",
            "Downloading offline voice engine (~9 MB)...",
        );
        download_file(WHISPER_WIN_X64_URL, &zip_path, 300)?;

        emit_voice_status(app, "extracting", "Unpacking voice engine...");
        extract_archive(&zip_path, &bdir)?;

        find_whisper_server(app)
            .or_else(|| find_whisper_cli(app))
            .ok_or_else(|| {
                "Voice engine downloaded, but whisper executable was not found inside.".to_string()
            })
    }

    #[cfg(all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64")))]
    {
        #[cfg(target_arch = "aarch64")]
        let url = WHISPER_LINUX_ARM64_URL;
        #[cfg(target_arch = "x86_64")]
        let url = WHISPER_LINUX_X64_URL;
        let bdir = bin_dir(app)?;
        let tar_path =
            std::env::temp_dir().join(format!("atlas-whisper-{}.tar.gz", uuid::Uuid::new_v4()));
        let _tar_guard = TempFileGuard(tar_path.clone());

        emit_voice_status(
            app,
            "downloading-engine",
            "Downloading offline voice engine (~10 MB)...",
        );
        download_file(url, &tar_path, 300)?;

        emit_voice_status(app, "extracting", "Unpacking voice engine...");
        extract_archive(&tar_path, &bdir)?;

        for candidate in [find_whisper_server(app), find_whisper_cli(app)]
            .into_iter()
            .flatten()
        {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(meta) = std::fs::metadata(&candidate) {
                    let mut perms = meta.permissions();
                    perms.set_mode(0o755);
                    let _ = std::fs::set_permissions(&candidate, perms);
                }
            }
        }

        find_whisper_server(app)
            .or_else(|| find_whisper_cli(app))
            .ok_or_else(|| {
                "Voice engine downloaded, but whisper executable was not found inside.".to_string()
            })
    }

    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64"))
    )))]
    {
        Err(
            "Install whisper.cpp first (on macOS: `brew install whisper-cpp`), then try again."
                .to_string(),
        )
    }
}

fn clean_transcript(raw: &str) -> String {
    let mut cleaned = raw.to_string();
    for artifact in [
        "[BLANK_AUDIO]",
        "(BLANK_AUDIO)",
        "[MUSIC]",
        "(music)",
        "[Music]",
        "(Music)",
        "[SILENCE]",
        "(silence)",
        "[Silence]",
        "[LAUGHTER]",
        "(laughter)",
        "[APPLAUSE]",
        "(applause)",
        "[INAUDIBLE]",
        "(inaudible)",
        "[SOUND]",
        "(sound)",
        "(sighs)",
        "[sighs]",
        "(coughing)",
        "[coughing]",
        "(clicking)",
        "[clicking]",
        "(breathing)",
        "[breathing]",
        "♪",
    ] {
        cleaned = cleaned.replace(artifact, " ");
    }

    cleaned
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn transcribe_via_server(port: u16, wav_path: &Path) -> Result<String, String> {
    let url = format!("http://127.0.0.1:{}/inference", port);
    let file_arg = format!("file=@{}", wav_path.to_str().unwrap_or(""));

    let mut cmd = std::process::Command::new(super::curl_bin());
    cmd.args([
        "-sS",
        "--max-time",
        "20",
        "-F",
        &file_arg,
        "-F",
        "response_format=json",
        "-F",
        "temperature=0.0",
        &url,
    ])
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::piped())
    .stderr(std::process::Stdio::piped());
    super::apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to reach local voice server: {}", e))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Local voice server request failed.".to_string()
        } else {
            err
        });
    }

    let body = String::from_utf8_lossy(&output.stdout).to_string();
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
        if let Some(text) = json.get("text").and_then(|v| v.as_str()) {
            return Ok(clean_transcript(text));
        }
        if let Some(err) = json.get("error").and_then(|v| v.as_str()) {
            return Err(err.to_string());
        }
    }
    Ok(clean_transcript(&body))
}

fn transcribe_via_cli(
    bin: &Path,
    model_path: &Path,
    wav_path: &Path,
    lang: &str,
) -> Result<String, String> {
    let threads = optimal_threads();
    let mut cmd = std::process::Command::new(bin);
    cmd.args([
        "-m",
        model_path.to_str().unwrap_or(""),
        "-f",
        wav_path.to_str().unwrap_or(""),
        "-t",
        &threads,
        "-bs",
        "1",
        "-bo",
        "1",
        "-nf",
        "-nt",
        "-np",
        "-sns",
        "-l",
        lang,
    ]);
    if let Some(parent) = bin.parent() {
        cmd.current_dir(parent);
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    super::apply_no_window(&mut cmd);

    let output = cmd
        .output()
        .map_err(|e| format!("Could not run offline speech engine: {}", e))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Transcription failed.".to_string()
        } else {
            format!("Transcription failed: {}", err)
        });
    }
    Ok(clean_transcript(&String::from_utf8_lossy(&output.stdout)))
}

#[tauri::command]
pub fn voice_status(app: tauri::AppHandle) -> Result<VoiceStatus, String> {
    let server_available = find_whisper_server(&app).is_some();
    let engine_installed = server_available || find_whisper_cli(&app).is_some();
    let installed_models = list_installed_models(&app);
    let active_model = if installed_models.contains(&"base".to_string()) {
        Some("base".to_string())
    } else {
        installed_models.first().cloned()
    };
    let platform_supported = cfg!(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64"))
    )) || engine_installed;

    Ok(VoiceStatus {
        ready: engine_installed && !installed_models.is_empty(),
        engine_installed,
        server_available,
        installed_models,
        active_model,
        platform_supported,
    })
}

#[tauri::command]
pub async fn setup_voice_engine(
    app: tauri::AppHandle,
    model_id: String,
) -> Result<VoiceStatus, String> {
    let (canonical_id, filename, url) = model_spec(&model_id)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<VoiceStatus, String> {
        let _bin = ensure_engine_installed(&app)?;

        let mdir = models_dir(&app)?;
        let model_path = mdir.join(filename);
        if !is_valid_model_file(&model_path) {
            let size_label = if canonical_id == "tiny.en" {
                "~75 MB"
            } else {
                "~142 MB"
            };
            emit_voice_status(
                &app,
                "downloading-model",
                &format!(
                    "Downloading offline speech model ({}, {})...",
                    canonical_id, size_label
                ),
            );
            let part_path = mdir.join(format!("{}.part", filename));
            let _ = std::fs::remove_file(&part_path);
            download_file(url, &part_path, 900)?;

            if !is_valid_model_file(&part_path) {
                let _ = std::fs::remove_file(&part_path);
                return Err(
                    "Downloaded speech model appears incomplete. Please try again.".to_string(),
                );
            }

            std::fs::rename(&part_path, &model_path)
                .map_err(|e| format!("Could not save speech model: {}", e))?;
        }

        emit_voice_status(&app, "ready", "Offline voice typing is ready.");
        voice_status(app)
    })
    .await
    .map_err(|e| format!("Voice setup task failed: {}", e))?
}

#[tauri::command]
pub async fn start_voice_server(
    app: tauri::AppHandle,
    model_id: Option<String>,
    language: Option<String>,
) -> Result<bool, String> {
    let requested = model_id.unwrap_or_else(|| "base".to_string());
    tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
        let state = app.state::<WhisperServerState>();
        match ensure_server_running(&app, &state, &requested, language.as_deref()) {
            Ok(_) => Ok(true),
            Err(e) if e == "NO_SERVER_BINARY" => Ok(false),
            Err(e) => Err(e),
        }
    })
    .await
    .map_err(|e| format!("Voice server startup failed: {}", e))?
}

#[tauri::command]
pub fn stop_voice_server(app: tauri::AppHandle) {
    let state = app.state::<WhisperServerState>();
    state.stop();
}

#[tauri::command]
pub async fn transcribe_audio(
    app: tauri::AppHandle,
    wav_bytes: Vec<u8>,
    model_id: Option<String>,
    language: Option<String>,
) -> Result<String, String> {
    if wav_bytes.len() <= 44 {
        return Ok(String::new());
    }

    let requested = model_id.unwrap_or_else(|| "base".to_string());
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let wav_path =
            std::env::temp_dir().join(format!("atlas-voice-{}.wav", uuid::Uuid::new_v4()));
        let _wav_guard = TempFileGuard(wav_path.clone());
        std::fs::write(&wav_path, &wav_bytes)
            .map_err(|e| format!("Could not buffer audio for transcription: {}", e))?;

        let state = app.state::<WhisperServerState>();
        match ensure_server_running(&app, &state, &requested, language.as_deref()) {
            Ok((port, _, _)) => return transcribe_via_server(port, &wav_path),
            Err(e) if e == "NO_SERVER_BINARY" => {
                // Fall back to one-shot whisper-cli if server binary isn't installed.
            }
            Err(e) => return Err(e),
        }

        let cli = find_whisper_cli(&app)
            .ok_or_else(|| "Offline voice engine is not set up yet.".to_string())?;
        let (active_model, model_path) = resolve_model(&app, &requested)?;
        let lang = normalize_language(active_model, language.as_deref());
        transcribe_via_cli(&cli, &model_path, &wav_path, &lang)
    })
    .await
    .map_err(|e| format!("Transcription task failed: {}", e))?
}
