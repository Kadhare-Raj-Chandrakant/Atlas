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
