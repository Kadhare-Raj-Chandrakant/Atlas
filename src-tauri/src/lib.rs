pub mod commands;
pub mod database;
pub mod errors;
pub mod models;
pub mod repositories;

use database::connection::Database;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_dir = app.path().app_data_dir().expect("failed to resolve app data dir");
            std::fs::create_dir_all(&app_dir).expect("failed to create app data dir");
            let db_path = app_dir.join("atlas.db");
            let database =
                Database::new(db_path.to_str().unwrap()).expect("failed to initialize database");
            app.manage(database);
            app.manage(commands::voice::WhisperServerState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::save_entry,
            commands::load_entry_by_date,
            commands::get_dates_with_entries,
            commands::save_entities,
            commands::get_entities,
            commands::get_entity_detail,
            commands::search_all,
            commands::get_related_entities,
            commands::get_global_graph,
            commands::get_memory_insights,
            commands::find_entries_between_dates,
            commands::find_recent_entries,
            commands::find_entries_by_entity_name,
            commands::search_memory_chunks,
            commands::get_matching_entity_cards,
            commands::add_entity_alias,
            commands::list_entity_aliases,
            commands::get_entity_card,
            commands::start_ai_engine_if_installed,
            commands::ensure_ai_engine,
            commands::ollama_http,
            commands::ollama_http_stream,
            commands::voice::voice_status,
            commands::voice::setup_voice_engine,
            commands::voice::start_voice_server,
            commands::voice::stop_voice_server,
            commands::voice::transcribe_audio,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
                if let Some(state) = app_handle.try_state::<commands::voice::WhisperServerState>() {
                    state.stop();
                }
            }
        });
}
