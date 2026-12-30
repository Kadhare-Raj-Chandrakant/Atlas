use std::collections::BTreeSet;
use rusqlite::{params, Connection, OptionalExtension};
use crate::models::{Entry, EntryProjection, EntityInput, EntitySummary, EntityDetail, EntityCard, EntitySnippet, EntityAlias, EntrySearchResult, EntitySearchResult, SearchResults, MemoryChunkResult, RelatedEntity, RelatedEntitiesResponse, GlobalGraphResponse, GraphLinkData, MemoryInsights, EntityInsightItem, EntryInsightItem, DayActivity, RelationshipInsightItem};

const TARGET_CHUNK_CHARS: usize = 800;
const MAX_CHUNK_CHARS: usize = 1200;
const MIN_MERGE_CHARS: usize = 120;
const MAX_PROJECTION_LIMIT: i64 = 200;
const MAX_CHUNK_LIMIT: i64 = 50;

const STOPWORDS: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "did", "do", "does",
    "for", "from", "had", "has", "have", "he", "her", "him", "his", "how", "i",
    "in", "is", "it", "its", "me", "my", "of", "on", "or", "our", "she", "so",
    "that", "the", "their", "them", "then", "there", "they", "this", "to", "was",
    "we", "were", "what", "when", "where", "which", "who", "why", "with", "you",
    "your", "about", "been", "could", "would", "should", "just", "very", "also",
];

fn split_long_paragraph(para: &str) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    for sentence in para.split_inclusive(['.', '!', '?']) {
        let s = sentence.trim();
        if s.is_empty() {
            continue;
        }
        if !current.is_empty() && current.len() + 1 + s.len() > MAX_CHUNK_CHARS {
            chunks.push(current.trim().to_string());
            current.clear();
        }
        if s.len() > MAX_CHUNK_CHARS {
            for word in s.split_whitespace() {
                if !current.is_empty() && current.len() + 1 + word.len() > MAX_CHUNK_CHARS {
                    chunks.push(current.trim().to_string());
                    current.clear();
                }
                if !current.is_empty() {
                    current.push(' ');
                }
                current.push_str(word);
            }
        } else {
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(s);
        }
    }
    if !current.trim().is_empty() {
        chunks.push(current.trim().to_string());
    }
    chunks
}

pub fn chunk_entry_text(content_text: &str) -> Vec<String> {
    let normalized = content_text.replace("\r\n", "\n");
    let raw_paragraphs: Vec<&str> = normalized
        .split('\n')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect();

    if raw_paragraphs.is_empty() {
        return Vec::new();
    }

    let mut chunks = Vec::new();
    let mut buffer = String::new();

    for para in raw_paragraphs {
        if para.len() > MAX_CHUNK_CHARS {
            if !buffer.is_empty() {
                chunks.push(buffer.trim().to_string());
                buffer.clear();
            }
            chunks.extend(split_long_paragraph(para));
            continue;
        }

        if buffer.is_empty() {
            buffer.push_str(para);
        } else if buffer.len() < MIN_MERGE_CHARS || buffer.len() + 2 + para.len() <= TARGET_CHUNK_CHARS {
            buffer.push_str("\n\n");
            buffer.push_str(para);
        } else {
            chunks.push(buffer.trim().to_string());
            buffer.clear();
            buffer.push_str(para);
        }
    }

    if !buffer.trim().is_empty() {
        chunks.push(buffer.trim().to_string());
    }

    chunks
}

pub fn sync_entry_chunks(
    conn: &Connection,
    entry_id: &str,
    date: &str,
    content_text: &str,
) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM memory_chunks WHERE entry_id = ?1 OR date = ?2", params![entry_id, date])?;
    let chunks = chunk_entry_text(content_text);
    if chunks.is_empty() {
        return Ok(());
    }
    let mut stmt = conn.prepare(
        "INSERT INTO memory_chunks (id, entry_id, date, chunk_index, text)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for (idx, text) in chunks.iter().enumerate() {
        let chunk_id = format!("{}:{}", entry_id, idx);
        stmt.execute(params![chunk_id, entry_id, date, idx as i64, text])?;
    }
    Ok(())
}

fn extract_fts_tokens(raw: &str, drop_stopwords: bool) -> Vec<String> {
    let all: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase())
        .collect();

    if !drop_stopwords {
        return all;
    }

    let filtered: Vec<String> = all
        .iter()
        .filter(|t| !STOPWORDS.contains(&t.as_str()) && t.len() >= 2)
        .cloned()
        .collect();

    if filtered.is_empty() {
        all
    } else {
        filtered
    }
}

fn quote_fts_token(token: &str, prefix: bool) -> String {
    let escaped = token.replace('"', "\"\"");
    if prefix {
        format!("\"{}\"*", escaped)
    } else {
        format!("\"{}\"", escaped)
    }
}

fn build_fts_query_prefix(raw: &str) -> Option<String> {
    let tokens = extract_fts_tokens(raw, false);
    if tokens.is_empty() {
        return None;
    }
    Some(
        tokens
            .iter()
            .map(|t| quote_fts_token(t, true))
            .collect::<Vec<_>>()
            .join(" AND "),
    )
}

fn build_fts_query_or(raw: &str) -> Option<String> {
    let mut seen = BTreeSet::new();
    let tokens: Vec<String> = extract_fts_tokens(raw, true)
        .into_iter()
        .filter(|t| seen.insert(t.clone()))
        .collect();
    if tokens.is_empty() {
        return None;
    }
    Some(
        tokens
            .iter()
            .map(|t| quote_fts_token(t, false))
            .collect::<Vec<_>>()
            .join(" OR "),
    )
}

pub fn upsert_entry(conn: &Connection, entry: &Entry) -> rusqlite::Result<()> {
    conn.execute_batch("SAVEPOINT upsert_entry_sp;")?;
    let res = (|| -> rusqlite::Result<()> {
        conn.execute("DELETE FROM memory_chunks WHERE date = ?1", params![entry.date])?;
        conn.execute(
            "INSERT INTO entries (id, created_at, updated_at, date, title, content_html, content_text)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(date) DO UPDATE SET
                id = excluded.id,
                updated_at = excluded.updated_at,
                title = excluded.title,
                content_html = excluded.content_html,
                content_text = excluded.content_text",
            params![
                entry.id,
                entry.created_at,
                entry.updated_at,
                entry.date,
                entry.title,
                entry.content_html,
                entry.content_text,
            ],
        )?;
        sync_entry_chunks(conn, &entry.id, &entry.date, &entry.content_text)?;
        Ok(())
    })();
    match res {
        Ok(()) => {
            conn.execute_batch("RELEASE SAVEPOINT upsert_entry_sp;")?;
            Ok(())
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK TO SAVEPOINT upsert_entry_sp; RELEASE SAVEPOINT upsert_entry_sp;");
            Err(e)
        }
    }
}

pub fn find_entry_by_date(conn: &Connection, date: &str) -> rusqlite::Result<Option<Entry>> {
    let mut stmt = conn.prepare(
        "SELECT id, created_at, updated_at, date, title, content_html, content_text
         FROM entries WHERE date = ?1",
    )?;

    let mut rows = stmt.query_map(params![date], |row| {
        Ok(Entry {
            id: row.get(0)?,
            created_at: row.get(1)?,
            updated_at: row.get(2)?,
            date: row.get(3)?,
            title: row.get(4)?,
            content_html: row.get(5)?,
            content_text: row.get(6)?,
        })
    })?;

    match rows.next() {
        Some(Ok(entry)) => Ok(Some(entry)),
        _ => Ok(None),
    }
}

pub fn find_or_create_entity(
    conn: &Connection,
    input: &EntityInput,
) -> rusqlite::Result<String> {
    let mut stmt = conn.prepare(
        "SELECT id, confidence FROM entities WHERE entity_type = ?1 AND normalized_value = ?2",
    )?;
    let existing: Option<(String, f64)> = stmt
        .query_row(params![input.entity_type, input.normalized_value], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .optional()?;

    if let Some((id, current_confidence)) = existing {
        if input.confidence > current_confidence {
            conn.execute(
                "UPDATE entities SET confidence = ?1, value = ?2 WHERE id = ?3",
                params![input.confidence, input.value, id],
            )?;
        }
        Ok(id)
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs()
            .to_string();
        conn.execute(
            "INSERT INTO entities (id, entity_type, value, normalized_value, confidence, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, input.entity_type, input.value, input.normalized_value, input.confidence, now],
        )?;
        Ok(id)
    }
}

pub fn get_entities(
    conn: &Connection,
    query: Option<String>,
) -> rusqlite::Result<Vec<EntitySummary>> {
    let (sql, param): (String, Vec<Box<dyn rusqlite::types::ToSql>>) = if let Some(q) = query {
        let pattern = format!("%{}%", q);
        (
            "SELECT e.id, e.entity_type, e.value, e.normalized_value, e.confidence,
                    COUNT(ee.entry_id) AS occurrence_count
             FROM entities e
             LEFT JOIN entry_entities ee ON ee.entity_id = e.id
             WHERE e.value LIKE ?1 OR e.normalized_value LIKE ?1
             GROUP BY e.id
             ORDER BY e.entity_type, occurrence_count DESC"
                .to_string(),
            vec![Box::new(pattern)],
        )
    } else {
        (
            "SELECT e.id, e.entity_type, e.value, e.normalized_value, e.confidence,
                    COUNT(ee.entry_id) AS occurrence_count
             FROM entities e
             LEFT JOIN entry_entities ee ON ee.entity_id = e.id
             GROUP BY e.id
             ORDER BY e.entity_type, occurrence_count DESC"
                .to_string(),
            vec![],
        )
    };

    let mut stmt = conn.prepare(&sql)?;
    let params_refs: Vec<&dyn rusqlite::types::ToSql> = param.iter().map(|p| p.as_ref()).collect();
    let rows = stmt.query_map(params_refs.as_slice(), |row| {
        Ok(EntitySummary {
            id: row.get(0)?,
            entity_type: row.get(1)?,
            value: row.get(2)?,
            normalized_value: row.get(3)?,
            confidence: row.get(4)?,
            occurrence_count: row.get(5)?,
        })
    })?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row?);
    }
    Ok(results)
}

pub fn get_entity_detail(
    conn: &Connection,
    entity_id: &str,
) -> rusqlite::Result<Option<EntityDetail>> {
    let mut stmt = conn.prepare(
        "SELECT id, entity_type, value, normalized_value, confidence
         FROM entities WHERE id = ?1",
    )?;
    let entity = stmt
        .query_row(params![entity_id], |row| {
            Ok(EntityDetail {
                id: row.get(0)?,
                entity_type: row.get(1)?,
                value: row.get(2)?,
                normalized_value: row.get(3)?,
                confidence: row.get(4)?,
                entry_dates: Vec::new(),
            })
        })
        .optional()?;

    if let Some(mut detail) = entity {
        let mut stmt = conn.prepare(
            "SELECT e.date FROM entries e
             INNER JOIN entry_entities ee ON ee.entry_id = e.id
             WHERE ee.entity_id = ?1
             ORDER BY e.date DESC",
        )?;
        let rows = stmt.query_map(params![entity_id], |row| {
            row.get::<_, String>(0)
        })?;
        for row in rows {
            detail.entry_dates.push(row?);
        }
        Ok(Some(detail))
    } else {
        Ok(None)
    }
}

pub fn link_entry_entity(
    conn: &Connection,
    entry_id: &str,
    entity_id: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO entry_entities (entry_id, entity_id) VALUES (?1, ?2)",
        params![entry_id, entity_id],
    )?;
    Ok(())
}

pub fn save_entities_tx(
    conn: &mut Connection,
    entry_id: &str,
    entities: &[EntityInput],
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;

    let old_entity_ids: Vec<String> = {
        let mut stmt = tx.prepare(
            "SELECT entity_id FROM entry_entities WHERE entry_id = ?1 ORDER BY entity_id",
        )?;
        let rows = stmt.query_map(params![entry_id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    let mut new_set = BTreeSet::new();
    for entity in entities {
        let entity_id = find_or_create_entity(&tx, entity)?;
        new_set.insert(entity_id);
    }
    let new_entity_ids: Vec<String> = new_set.into_iter().collect();

    let old_set: BTreeSet<&str> = old_entity_ids.iter().map(String::as_str).collect();
    let new_str_set: BTreeSet<&str> = new_entity_ids.iter().map(String::as_str).collect();

    for removed_id in old_set.difference(&new_str_set) {
        tx.execute(
            "DELETE FROM entry_entities WHERE entry_id = ?1 AND entity_id = ?2",
            params![entry_id, removed_id],
        )?;
    }

    for added_id in new_str_set.difference(&old_set) {
        link_entry_entity(&tx, entry_id, added_id)?;
    }

    update_relationships_diff(&tx, &old_entity_ids, &new_entity_ids)?;
    tx.commit()?;
    Ok(())
}

pub fn search_all(
    conn: &Connection,
    query: &str,
) -> rusqlite::Result<SearchResults> {
    let mut entries = Vec::new();
    if let Some(fts_query) = build_fts_query_prefix(query) {
        let mut entry_stmt = conn.prepare(
            "SELECT e.id, e.date, e.title,
                    snippet(entries_fts, 2, '', '', '...', 32) AS preview
             FROM entries_fts f
             INNER JOIN entries e ON e.id = f.entry_id
             WHERE entries_fts MATCH ?1
             ORDER BY bm25(entries_fts) ASC, e.date DESC
             LIMIT 20",
        )?;

        let entry_rows = entry_stmt.query_map(params![fts_query], |row| {
            Ok(EntrySearchResult {
                id: row.get(0)?,
                date: row.get(1)?,
                title: row.get(2)?,
                preview: row.get(3)?,
            })
        })?;

        for row in entry_rows {
            entries.push(row?);
        }
    }

    let pattern = format!("%{}%", query);
    let mut entity_stmt = conn.prepare(
        "SELECT e.id, e.entity_type, e.value, COUNT(ee.entry_id) AS occurrence_count
         FROM entities e
         LEFT JOIN entry_entities ee ON ee.entity_id = e.id
         WHERE e.value LIKE ?1 OR e.normalized_value LIKE ?1
         GROUP BY e.id
         ORDER BY occurrence_count DESC
         LIMIT 20",
    )?;

    let entity_rows = entity_stmt.query_map(params![pattern], |row| {
        Ok(EntitySearchResult {
            id: row.get(0)?,
            entity_type: row.get(1)?,
            value: row.get(2)?,
            occurrence_count: row.get(3)?,
        })
    })?;

    let mut entities = Vec::new();
    for row in entity_rows {
        entities.push(row?);
    }

    Ok(SearchResults { entries, entities })
}

pub fn search_memory_chunks(
    conn: &Connection,
    query: &str,
    limit: i64,
) -> rusqlite::Result<Vec<MemoryChunkResult>> {
    let fts_query = match build_fts_query_or(query) {
        Some(q) => q,
        None => return Ok(Vec::new()),
    };
    let bounded_limit = limit.clamp(1, MAX_CHUNK_LIMIT);

    let mut stmt = conn.prepare(
        "SELECT f.entry_id, f.date,
                snippet(memory_chunks_fts, 3, '', '', '...', 32) AS snippet,
                bm25(memory_chunks_fts) AS rank
         FROM memory_chunks_fts f
         WHERE memory_chunks_fts MATCH ?1
         ORDER BY rank ASC, f.date DESC
         LIMIT ?2",
    )?;

    let rows = stmt.query_map(params![fts_query, bounded_limit], |row| {
        Ok(MemoryChunkResult {
            entry_id: row.get(0)?,
            date: row.get(1)?,
            snippet: row.get(2)?,
            rank: row.get(3)?,
        })
    })?;

    rows.collect::<Result<Vec<_>, _>>()
}

fn unordered_pairs(sorted_unique_ids: &[String]) -> BTreeSet<(&str, &str)> {
    let mut pairs = BTreeSet::new();
    for i in 0..sorted_unique_ids.len() {
        for j in (i + 1)..sorted_unique_ids.len() {
            pairs.insert((sorted_unique_ids[i].as_str(), sorted_unique_ids[j].as_str()));
        }
    }
    pairs
}

pub fn update_relationships_diff(
    conn: &Connection,
    old_entity_ids: &[String],
    new_entity_ids: &[String],
) -> rusqlite::Result<()> {
    let mut old_sorted = old_entity_ids.to_vec();
    old_sorted.sort();
    old_sorted.dedup();

    let mut new_sorted = new_entity_ids.to_vec();
    new_sorted.sort();
    new_sorted.dedup();

    let old_pairs = unordered_pairs(&old_sorted);
    let new_pairs = unordered_pairs(&new_sorted);

    for (a, b) in old_pairs.difference(&new_pairs) {
        conn.execute(
            "UPDATE relationships SET weight = weight - 1 WHERE entity_a_id = ?1 AND entity_b_id = ?2",
            params![a, b],
        )?;
        conn.execute(
            "DELETE FROM relationships WHERE entity_a_id = ?1 AND entity_b_id = ?2 AND weight <= 0",
            params![a, b],
        )?;
    }

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .to_string();

    for (a, b) in new_pairs.difference(&old_pairs) {
        let id = uuid::Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO relationships (id, entity_a_id, entity_b_id, weight, created_at)
             VALUES (?1, ?2, ?3, 1, ?4)
             ON CONFLICT(entity_a_id, entity_b_id) DO UPDATE SET weight = weight + 1",
            params![id, a, b, now],
        )?;
    }

    Ok(())
}

/// Idempotent full rebuild of relationship weights from `entry_entities`.
/// Kept for compatibility with callers invoking `update_relationships(conn, entry_id)`;
/// the `save_entities` IPC path uses `save_entities_tx` + `update_relationships_diff`.
pub fn update_relationships(conn: &Connection, _entry_id: &str) -> rusqlite::Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .to_string();

    conn.execute_batch("SAVEPOINT rebuild_relationships_sp;")?;
    let res = (|| -> rusqlite::Result<()> {
        conn.execute("DELETE FROM relationships", [])?;
        let mut stmt = conn.prepare(
            "SELECT a.entity_id, b.entity_id, COUNT(*) AS weight
             FROM entry_entities a
             INNER JOIN entry_entities b
               ON a.entry_id = b.entry_id AND a.entity_id < b.entity_id
             GROUP BY a.entity_id, b.entity_id",
        )?;
        let rows: Vec<(String, String, i64)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut insert_stmt = conn.prepare(
            "INSERT INTO relationships (id, entity_a_id, entity_b_id, weight, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        for (a, b, weight) in rows {
            insert_stmt.execute(params![uuid::Uuid::new_v4().to_string(), a, b, weight, now])?;
        }
        Ok(())
    })();
    match res {
        Ok(()) => {
            conn.execute_batch("RELEASE SAVEPOINT rebuild_relationships_sp;")?;
            Ok(())
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK TO SAVEPOINT rebuild_relationships_sp; RELEASE SAVEPOINT rebuild_relationships_sp;");
            Err(e)
        }
    }
}

pub fn get_related_entities(
    conn: &Connection,
    entity_id: &str,
) -> rusqlite::Result<Option<RelatedEntitiesResponse>> {
    let mut center_stmt = conn.prepare(
        "SELECT e.id, e.entity_type, e.value, COUNT(ee.entry_id) AS occurrence_count,
                e.confidence,
                (SELECT COUNT(*) FROM relationships r WHERE r.entity_a_id = e.id OR r.entity_b_id = e.id) AS relationship_count
         FROM entities e
         LEFT JOIN entry_entities ee ON ee.entity_id = e.id
         WHERE e.id = ?1
         GROUP BY e.id",
    )?;
    let center = center_stmt
        .query_row(params![entity_id], |row| {
            Ok(RelatedEntity {
                id: row.get(0)?,
                entity_type: row.get(1)?,
                value: row.get(2)?,
                occurrence_count: row.get(3)?,
                relationship_weight: 0,
                confidence: row.get(4)?,
                relationship_count: row.get(5)?,
            })
        })
        .optional()?;

    let center = match center {
        Some(c) => c,
        None => return Ok(None),
    };

    let mut related_stmt = conn.prepare(
        "SELECT e.id, e.entity_type, e.value, COUNT(ee.entry_id) AS occurrence_count, r.weight,
                e.confidence,
                (SELECT COUNT(*) FROM relationships r2 WHERE r2.entity_a_id = e.id OR r2.entity_b_id = e.id) AS relationship_count
         FROM relationships r
         JOIN entities e ON e.id = CASE WHEN r.entity_a_id = ?1 THEN r.entity_b_id ELSE r.entity_a_id END
         LEFT JOIN entry_entities ee ON ee.entity_id = e.id
         WHERE r.entity_a_id = ?1 OR r.entity_b_id = ?1
         GROUP BY e.id
         ORDER BY r.weight DESC
         LIMIT 50",
    )?;
    let rows = related_stmt.query_map(params![entity_id], |row| {
        Ok(RelatedEntity {
            id: row.get(0)?,
            entity_type: row.get(1)?,
            value: row.get(2)?,
            occurrence_count: row.get(3)?,
            relationship_weight: row.get(4)?,
            confidence: row.get(5)?,
            relationship_count: row.get(6)?,
        })
    })?;

    let mut related = Vec::new();
    for row in rows {
        related.push(row?);
    }

    Ok(Some(RelatedEntitiesResponse { center, related }))
}

pub fn get_global_graph(conn: &Connection) -> rusqlite::Result<GlobalGraphResponse> {
    let mut nodes_stmt = conn.prepare(
        "SELECT e.id, e.entity_type, e.value, COUNT(ee.entry_id) AS occurrence_count,
                0 AS relationship_weight, e.confidence,
                (SELECT COUNT(*) FROM relationships r WHERE r.entity_a_id = e.id OR r.entity_b_id = e.id) AS relationship_count
         FROM entities e
         LEFT JOIN entry_entities ee ON ee.entity_id = e.id
         GROUP BY e.id
         ORDER BY occurrence_count DESC, e.confidence DESC
         LIMIT 1000",
    )?;
    let node_rows = nodes_stmt.query_map([], |row| {
        Ok(RelatedEntity {
            id: row.get(0)?,
            entity_type: row.get(1)?,
            value: row.get(2)?,
            occurrence_count: row.get(3)?,
            relationship_weight: row.get(4)?,
            confidence: row.get(5)?,
            relationship_count: row.get(6)?,
        })
    })?;

    let mut nodes = Vec::new();
    for row in node_rows {
        nodes.push(row?);
    }

    let mut links_stmt = conn.prepare(
        "SELECT entity_a_id, entity_b_id, weight FROM relationships ORDER BY weight DESC LIMIT 3000"
    )?;
    let link_rows = links_stmt.query_map([], |row| {
        Ok(GraphLinkData {
            source: row.get(0)?,
            target: row.get(1)?,
            weight: row.get(2)?,
        })
    })?;

    let mut links = Vec::new();
    for row in link_rows {
        links.push(row?);
    }

    Ok(GlobalGraphResponse { nodes, links })
}

fn parse_date(s: &str) -> (i32, u32, u32) {
    let parts: Vec<i32> = s.split('-').map(|p| p.parse().unwrap()).collect();
    (parts[0], parts[1] as u32, parts[2] as u32)
}

fn is_leap(year: i32) -> bool {
    year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if is_leap(year) { 29 } else { 28 },
        _ => 0,
    }
}

fn previous_date(date_str: &str) -> String {
    let (y, m, d) = parse_date(date_str);
    if d > 1 {
        format!("{:04}-{:02}-{:02}", y, m, d - 1)
    } else if m > 1 {
        let prev_m = m - 1;
        let prev_days = days_in_month(y, prev_m);
        format!("{:04}-{:02}-{:02}", y, prev_m, prev_days)
    } else {
        format!("{:04}-12-31", y - 1)
    }
}

fn date_diff_days(a: &str, b: &str) -> i64 {
    let (y1, m1, d1) = parse_date(a);
    let (y2, m2, d2) = parse_date(b);
    let days_from_epoch = |y: i32, m: u32, d: u32| -> i64 {
        let mut total = 0i64;
        for year in 0..y {
            total += if is_leap(year) { 366 } else { 365 };
        }
        for month in 1..m {
            total += days_in_month(y, month) as i64;
        }
        total + d as i64
    };
    days_from_epoch(y1, m1, d1) - days_from_epoch(y2, m2, d2)
}

fn compute_streaks(dates: &[String], today: &str) -> (i64, i64) {
    if dates.is_empty() {
        return (0, 0);
    }

    let mut sorted: Vec<&str> = dates.iter().map(|s| s.as_str()).collect();
    sorted.sort_by(|a, b| b.cmp(a));
    sorted.dedup();

    let mut current = 0i64;
    let mut check = today.to_string();
    for &d in &sorted {
        if d == check {
            current += 1;
            check = previous_date(&check);
        } else if d < check.as_str() {
            break;
        }
    }

    let mut longest = 0i64;
    let mut cur = 0i64;
    let mut prev: Option<&str> = None;
    for &d in sorted.iter().rev() {
        if let Some(p) = prev {
            if date_diff_days(p, d) == 1 {
                cur += 1;
            } else {
                longest = longest.max(cur);
                cur = 1;
            }
        } else {
            cur = 1;
        }
        prev = Some(d);
    }
    longest = longest.max(cur);

    (current, longest)
}

fn get_top_entities(conn: &Connection, entity_type: &str, limit: i64) -> rusqlite::Result<Vec<EntityInsightItem>> {
    let mut stmt = conn.prepare(
        "SELECT e.id, e.value, e.entity_type, COUNT(ee.entry_id) AS cnt
         FROM entities e
         JOIN entry_entities ee ON ee.entity_id = e.id
         WHERE e.entity_type = ?1
         GROUP BY e.id
         ORDER BY cnt DESC
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![entity_type, limit], |row| {
        Ok(EntityInsightItem {
            id: row.get(0)?,
            value: row.get(1)?,
            entity_type: row.get(2)?,
            count: row.get(3)?,
        })
    })?;
    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

pub fn get_memory_insights(conn: &Connection) -> rusqlite::Result<MemoryInsights> {
    let today: String = conn
        .query_row("SELECT date('now')", [], |row| row.get(0))
        .unwrap_or_default();

    let total_entries: i64 = conn
        .query_row("SELECT COUNT(*) FROM entries", [], |row| row.get(0))
        .unwrap_or(0);
    let total_entities: i64 = conn
        .query_row("SELECT COUNT(*) FROM entities", [], |row| row.get(0))
        .unwrap_or(0);
    let total_relationships: i64 = conn
        .query_row("SELECT COUNT(*) FROM relationships", [], |row| row.get(0))
        .unwrap_or(0);
    let days_written: i64 = conn
        .query_row("SELECT COUNT(DISTINCT date) FROM entries", [], |row| row.get(0))
        .unwrap_or(0);

    let mut date_stmt = conn.prepare("SELECT DISTINCT date FROM entries ORDER BY date")?;
    let all_dates: Vec<String> = date_stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    let (current_streak, longest_streak) = compute_streaks(&all_dates, &today);

    let top_people = get_top_entities(conn, "Person", 10)?;
    let top_places = get_top_entities(conn, "Place", 10)?;
    let top_projects = get_top_entities(conn, "Project", 10)?;
    let top_ideas = get_top_entities(conn, "Idea", 10)?;
    let top_topics = get_top_entities(conn, "Topic", 10)?;

    let mut activity_stmt = conn.prepare(
        "SELECT date, COUNT(*) FROM entries WHERE date >= date('now', '-365 days') GROUP BY date ORDER BY date",
    )?;
    let daily_activity: Vec<DayActivity> = activity_stmt
        .query_map([], |row| {
            Ok(DayActivity {
                date: row.get(0)?,
                count: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut recent_stmt = conn.prepare(
        "SELECT id, date, title, substr(content_text, 1, 150) FROM entries ORDER BY date DESC LIMIT 10",
    )?;
    let recent_entries: Vec<EntryInsightItem> = recent_stmt
        .query_map([], |row| {
            Ok(EntryInsightItem {
                id: row.get(0)?,
                date: row.get(1)?,
                title: row.get(2)?,
                preview: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut rel_stmt = conn.prepare(
        "SELECT r.weight, ea.id, ea.value, ea.entity_type, eb.id, eb.value, eb.entity_type
         FROM relationships r
         JOIN entities ea ON ea.id = r.entity_a_id
         JOIN entities eb ON eb.id = r.entity_b_id
         ORDER BY r.weight DESC
         LIMIT 10",
    )?;
    let top_relationships: Vec<RelationshipInsightItem> = rel_stmt
        .query_map([], |row| {
            Ok(RelationshipInsightItem {
                weight: row.get(0)?,
                entity_a_id: row.get(1)?,
                entity_a_value: row.get(2)?,
                entity_a_type: row.get(3)?,
                entity_b_id: row.get(4)?,
                entity_b_value: row.get(5)?,
                entity_b_type: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let avg_words: f64 = conn
        .query_row(
            "SELECT COALESCE(AVG(CASE WHEN length(trim(content_text)) = 0 THEN 0 ELSE length(trim(content_text)) - length(replace(trim(content_text), ' ', '')) + 1 END), 0) FROM entries",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0.0);
    let avg_entities: f64 = conn
        .query_row(
            "SELECT COALESCE(AVG(cnt), 0) FROM (SELECT COUNT(*) as cnt FROM entry_entities GROUP BY entry_id)",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0.0);
    let avg_relationships: f64 = if total_entries > 0 {
        total_relationships as f64 / total_entries as f64
    } else {
        0.0
    };

    Ok(MemoryInsights {
        total_entries,
        total_entities,
        total_relationships,
        days_written,
        current_streak,
        longest_streak,
        top_people,
        top_places,
        top_projects,
        top_ideas,
        top_topics,
        daily_activity,
        recent_entries,
        top_relationships,
        avg_words_per_entry: (avg_words * 100.0).round() / 100.0,
        avg_entities_per_entry: (avg_entities * 100.0).round() / 100.0,
        avg_relationships_per_entry: (avg_relationships * 100.0).round() / 100.0,
    })
}

pub fn find_dates_in_month(
    conn: &Connection,
    year: i32,
    month: u32,
) -> rusqlite::Result<Vec<String>> {
    let start = format!("{:04}-{:02}-01", year, month);
    let (next_year, next_month) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    let end = format!("{:04}-{:02}-01", next_year, next_month);
    let mut stmt = conn.prepare(
        "SELECT date FROM entries WHERE date >= ?1 AND date < ?2 ORDER BY date",
    )?;
    let rows = stmt.query_map(params![start, end], |row| {
        row.get::<_, String>(0)
    })?;
    let mut dates = Vec::new();
    for row in rows {
        dates.push(row?);
    }
    Ok(dates)
}

pub fn find_entries_between_dates(
    conn: &Connection,
    from_date: &str,
    to_date: &str,
    limit: i64,
) -> rusqlite::Result<Vec<EntryProjection>> {
    let bounded_limit = limit.clamp(1, MAX_PROJECTION_LIMIT);
    let mut stmt = conn.prepare(
        "SELECT id, date, title, substr(content_text, 1, 500)
         FROM entries WHERE date >= ?1 AND date <= ?2
         ORDER BY date DESC
         LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![from_date, to_date, bounded_limit], |row| {
        Ok(EntryProjection {
            id: row.get(0)?,
            date: row.get(1)?,
            title: row.get(2)?,
            content_text: row.get(3)?,
        })
    })?;
    let mut results = Vec::new();
    for row in rows {
        results.push(row?);
    }
    Ok(results)
}

pub fn find_recent_entries(
    conn: &Connection,
    days: i64,
    limit: i64,
) -> rusqlite::Result<Vec<EntryProjection>> {
    let offset = format!("-{} days", days);
    let bounded_limit = limit.clamp(1, MAX_PROJECTION_LIMIT);
    let mut stmt = conn.prepare(
        "SELECT id, date, title, substr(content_text, 1, 500)
         FROM entries WHERE date >= date('now', ?1)
         ORDER BY date DESC
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![offset, bounded_limit], |row| {
        Ok(EntryProjection {
            id: row.get(0)?,
            date: row.get(1)?,
            title: row.get(2)?,
            content_text: row.get(3)?,
        })
    })?;
    let mut results = Vec::new();
    for row in rows {
        results.push(row?);
    }
    Ok(results)
}

fn contains_word_boundary(haystack_lower: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return false;
    }
    let mut start = 0;
    while let Some(rel) = haystack_lower[start..].find(needle_lower) {
        let idx = start + rel;
        let end = idx + needle_lower.len();
        let before_ok = haystack_lower[..idx]
            .chars()
            .next_back()
            .map_or(true, |c| !c.is_alphanumeric());
        let after_ok = haystack_lower[end..]
            .chars()
            .next()
            .map_or(true, |c| !c.is_alphanumeric());
        if before_ok && after_ok {
            return true;
        }
        start = idx + needle_lower.chars().next().map_or(1, char::len_utf8);
    }
    false
}

fn compact_snippet(text: &str, max_chars: usize) -> String {
    let collapsed: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() <= max_chars {
        collapsed
    } else {
        let truncated: String = collapsed.chars().take(max_chars).collect();
        format!("{}...", truncated.trim_end())
    }
}

pub fn build_entity_card(conn: &Connection, entity_id: &str) -> rusqlite::Result<Option<EntityCard>> {
    let entity: Option<(String, String, String)> = conn
        .query_row(
            "SELECT id, entity_type, value FROM entities WHERE id = ?1",
            params![entity_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;

    let (id, entity_type, value) = match entity {
        Some(e) => e,
        None => return Ok(None),
    };

    // Uses idx_entry_entities_entity_id.
    let (mention_count, first_date, last_date): (i64, Option<String>, Option<String>) = conn
        .query_row(
            "SELECT COUNT(ee.entry_id), MIN(e.date), MAX(e.date)
             FROM entry_entities ee
             INNER JOIN entries e ON e.id = ee.entry_id
             WHERE ee.entity_id = ?1",
            params![entity_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;

    if mention_count == 0 {
        return Ok(None);
    }

    let first_date = first_date.unwrap_or_default();
    let last_date = last_date.unwrap_or_default();

    let first_text: String = conn
        .query_row(
            "SELECT substr(e.content_text, 1, 220)
             FROM entries e
             INNER JOIN entry_entities ee ON ee.entry_id = e.id
             WHERE ee.entity_id = ?1
             ORDER BY e.date ASC
             LIMIT 1",
            params![entity_id],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or_default();
    let first_snippet = compact_snippet(&first_text, 150);

    // Top 3 co-occurring/linked entities.
    let mut link_stmt = conn.prepare(
        "SELECT ent.value, ent.entity_type
         FROM relationships r
         INNER JOIN entities ent
           ON ent.id = CASE WHEN r.entity_a_id = ?1 THEN r.entity_b_id ELSE r.entity_a_id END
         WHERE r.entity_a_id = ?1 OR r.entity_b_id = ?1
         ORDER BY r.weight DESC
         LIMIT 3",
    )?;
    let linked_entities: Vec<String> = link_stmt
        .query_map(params![entity_id], |row| {
            let v: String = row.get(0)?;
            let t: String = row.get(1)?;
            Ok(format!("{} ({})", v, t))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // 2–3 most recent snippets, deduplicated against the earliest entry.
    let mut recent_stmt = conn.prepare(
        "SELECT e.date, substr(e.content_text, 1, 220)
         FROM entries e
         INNER JOIN entry_entities ee ON ee.entry_id = e.id
         WHERE ee.entity_id = ?1
         ORDER BY e.date DESC
         LIMIT 4",
    )?;
    let recent_rows: Vec<(String, String)> = recent_stmt
        .query_map(params![entity_id], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;

    let mut recent_snippets = Vec::new();
    for (d, text) in recent_rows {
        if d == first_date {
            continue;
        }
        recent_snippets.push(EntitySnippet {
            date: d,
            snippet: compact_snippet(&text, 150),
        });
        if recent_snippets.len() >= 3 {
            break;
        }
    }

    Ok(Some(EntityCard {
        id,
        entity_type,
        value,
        first_date,
        first_snippet,
        last_date,
        mention_count,
        linked_entities,
        recent_snippets,
    }))
}

pub fn add_entity_alias(
    conn: &Connection,
    alias: &str,
    entity_name_or_id: &str,
) -> rusqlite::Result<Option<EntityAlias>> {
    let trimmed_alias = alias.trim();
    let alias_normalized = trimmed_alias.to_lowercase();
    let target = entity_name_or_id.trim();
    let target_lower = target.to_lowercase();
    if alias_normalized.is_empty() || target_lower.is_empty() {
        return Ok(None);
    }

    // Resolve target entity by exact id first, then normalized_value/value (most-mentioned wins).
    let resolved: Option<(String, String)> = conn
        .query_row(
            "SELECT e.id, e.value
             FROM entities e
             LEFT JOIN entry_entities ee ON ee.entity_id = e.id
             WHERE e.id = ?1 OR e.normalized_value = ?2 OR lower(e.value) = ?2
             GROUP BY e.id
             ORDER BY CASE WHEN e.id = ?1 THEN 0 ELSE 1 END, COUNT(ee.entry_id) DESC, e.confidence DESC
             LIMIT 1",
            params![target, target_lower],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;

    let (entity_id, entity_value) = match resolved {
        Some(pair) => pair,
        None => return Ok(None),
    };

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .to_string();
    let new_id = uuid::Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO entity_aliases (id, entity_id, alias, alias_normalized, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(alias_normalized) DO UPDATE SET
            entity_id = excluded.entity_id,
            alias = excluded.alias",
        params![new_id, entity_id, trimmed_alias, alias_normalized, now],
    )?;

    let (id, created_at): (String, String) = conn.query_row(
        "SELECT id, created_at FROM entity_aliases WHERE alias_normalized = ?1",
        params![alias_normalized],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    Ok(Some(EntityAlias {
        id,
        entity_id,
        entity_value,
        alias: trimmed_alias.to_string(),
        alias_normalized,
        created_at,
    }))
}

pub fn list_entity_aliases(conn: &Connection) -> rusqlite::Result<Vec<EntityAlias>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.entity_id, e.value, a.alias, a.alias_normalized, a.created_at
         FROM entity_aliases a
         INNER JOIN entities e ON e.id = a.entity_id
         ORDER BY a.alias_normalized ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(EntityAlias {
            id: row.get(0)?,
            entity_id: row.get(1)?,
            entity_value: row.get(2)?,
            alias: row.get(3)?,
            alias_normalized: row.get(4)?,
            created_at: row.get(5)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>()
}

const IGNORED_CARD_TERMS: &[&str] = &[
    "hello", "hey", "hi", "bye", "goodbye", "thanks", "thank", "okay", "ok",
    "yes", "yeah", "yep", "nope", "sure", "test", "testing", "today", "tomorrow",
    "yesterday", "morning", "afternoon", "evening", "night", "work", "day", "week",
    "time", "nice", "good", "great", "fine", "bad", "went", "talk", "talked",
    "met", "walk", "like", "really", "actually", "almost", "around", "already",
    "always", "still", "well", "thing", "things", "just", "feeling", "feel",
];

pub fn get_matching_entity_cards(
    conn: &Connection,
    message: &str,
    max_cards: i64,
) -> rusqlite::Result<Vec<EntityCard>> {
    let lower_msg = message.to_lowercase();
    if lower_msg.trim().is_empty() {
        return Ok(Vec::new());
    }
    let cap = max_cards.clamp(1, 3) as usize;

    let mut stmt = conn.prepare(
        "SELECT id, term, confidence, cnt FROM (
            SELECT e.id AS id, e.normalized_value AS term, e.confidence AS confidence,
                   COUNT(ee.entry_id) AS cnt
            FROM entities e
            LEFT JOIN entry_entities ee ON ee.entity_id = e.id
            WHERE length(e.normalized_value) >= 2 AND e.entity_type != 'Date'
            GROUP BY e.id
            HAVING cnt > 0
            UNION ALL
            SELECT e.id AS id, a.alias_normalized AS term, e.confidence AS confidence,
                   COUNT(ee.entry_id) AS cnt
            FROM entity_aliases a
            INNER JOIN entities e ON e.id = a.entity_id
            LEFT JOIN entry_entities ee ON ee.entity_id = e.id
            WHERE length(a.alias_normalized) >= 2 AND e.entity_type != 'Date'
            GROUP BY a.id, e.id
            HAVING cnt > 0
        )
        ORDER BY length(term) DESC, cnt DESC, confidence DESC",
    )?;

    let candidates: Vec<(String, String)> = stmt
        .query_map([], |row| {
            let id: String = row.get(0)?;
            let term: String = row.get(1)?;
            Ok((id, term))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut seen_entity_ids = BTreeSet::new();
    let mut cards = Vec::new();
    for (id, term) in candidates {
        if seen_entity_ids.contains(&id) {
            continue;
        }
        let term_lower = term.to_lowercase();
        if IGNORED_CARD_TERMS.contains(&term_lower.as_str()) {
            continue;
        }
        if contains_word_boundary(&lower_msg, &term_lower) {
            if let Some(card) = build_entity_card(conn, &id)? {
                seen_entity_ids.insert(id);
                cards.push(card);
                if cards.len() >= cap {
                    break;
                }
            }
        }
    }

    Ok(cards)
}

pub fn find_entries_by_entity_name(
    conn: &Connection,
    entity_name: &str,
    limit: i64,
) -> rusqlite::Result<Vec<EntryProjection>> {
    let pattern = format!("%{}%", entity_name);
    let alias_norm = entity_name.trim().to_lowercase();
    let bounded_limit = limit.clamp(1, MAX_PROJECTION_LIMIT);
    let mut stmt = conn.prepare(
        "SELECT DISTINCT e.id, e.date, e.title, substr(e.content_text, 1, 500)
         FROM entries e
         INNER JOIN entry_entities ee ON ee.entry_id = e.id
         INNER JOIN entities ent ON ent.id = ee.entity_id
         LEFT JOIN entity_aliases a ON a.entity_id = ent.id
         WHERE ent.value LIKE ?1 OR ent.normalized_value LIKE ?1 OR a.alias_normalized = ?2
         ORDER BY e.date DESC
         LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![pattern, alias_norm, bounded_limit], |row| {
        Ok(EntryProjection {
            id: row.get(0)?,
            date: row.get(1)?,
            title: row.get(2)?,
            content_text: row.get(3)?,
        })
    })?;
    let mut results = Vec::new();
    for row in rows {
        results.push(row?);
    }

    // Always pin the earliest mention ("where it all began") when truncated.
    let oldest: Option<EntryProjection> = conn
        .query_row(
            "SELECT e.id, e.date, e.title, substr(e.content_text, 1, 500)
             FROM entries e
             INNER JOIN entry_entities ee ON ee.entry_id = e.id
             INNER JOIN entities ent ON ent.id = ee.entity_id
             LEFT JOIN entity_aliases a ON a.entity_id = ent.id
             WHERE ent.value LIKE ?1 OR ent.normalized_value LIKE ?1 OR a.alias_normalized = ?2
             ORDER BY e.date ASC
             LIMIT 1",
            params![pattern, alias_norm],
            |row| {
                Ok(EntryProjection {
                    id: row.get(0)?,
                    date: row.get(1)?,
                    title: row.get(2)?,
                    content_text: row.get(3)?,
                })
            },
        )
        .optional()?;

    if let Some(first) = oldest {
        if !results.iter().any(|r| r.id == first.id) {
            if results.len() >= bounded_limit as usize && !results.is_empty() {
                results.pop();
            }
            results.push(first);
        }
    }

    Ok(results)
}
