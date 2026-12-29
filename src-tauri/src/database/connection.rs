use rusqlite::{Connection, Result};
use std::sync::Mutex;

pub struct Database {
    pub conn: Mutex<Connection>,
}

impl Database {
    pub fn new(path: &str) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")?;
        let db = Database {
            conn: Mutex::new(conn),
        };
        db.run_migrations()?;
        Ok(db)
    }

    fn run_migrations(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS entries (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                date TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL DEFAULT '',
                content_html TEXT NOT NULL DEFAULT '',
                content_text TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS entities (
                id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                value TEXT NOT NULL,
                normalized_value TEXT NOT NULL,
                confidence REAL NOT NULL DEFAULT 1.0,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_entities_type_value ON entities(entity_type, normalized_value);

            CREATE TABLE IF NOT EXISTS entry_entities (
                entry_id TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                PRIMARY KEY (entry_id, entity_id),
                FOREIGN KEY (entry_id) REFERENCES entries(id),
                FOREIGN KEY (entity_id) REFERENCES entities(id)
            );

            CREATE INDEX IF NOT EXISTS idx_entry_entities_entity_id ON entry_entities(entity_id);

            CREATE TABLE IF NOT EXISTS relationships (
                id TEXT PRIMARY KEY,
                entity_a_id TEXT NOT NULL,
                entity_b_id TEXT NOT NULL,
                weight INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                UNIQUE(entity_a_id, entity_b_id),
                FOREIGN KEY (entity_a_id) REFERENCES entities(id),
                FOREIGN KEY (entity_b_id) REFERENCES entities(id)
            );

            CREATE INDEX IF NOT EXISTS idx_relationships_entity_b_id ON relationships(entity_b_id);

            CREATE TABLE IF NOT EXISTS memory_chunks (
                id TEXT PRIMARY KEY,
                entry_id TEXT NOT NULL,
                date TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                text TEXT NOT NULL,
                FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_memory_chunks_entry_id ON memory_chunks(entry_id);
            CREATE INDEX IF NOT EXISTS idx_memory_chunks_date ON memory_chunks(date);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_memory_chunks_entry_idx ON memory_chunks(entry_id, chunk_index);

            CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
                entry_id UNINDEXED,
                date UNINDEXED,
                content_text,
                tokenize='unicode61'
            );

            CREATE VIRTUAL TABLE IF NOT EXISTS memory_chunks_fts USING fts5(
                chunk_id UNINDEXED,
                entry_id UNINDEXED,
                date UNINDEXED,
                text,
                tokenize='unicode61'
            );

            CREATE TRIGGER IF NOT EXISTS entries_ai AFTER INSERT ON entries BEGIN
                INSERT INTO entries_fts(entry_id, date, content_text)
                VALUES (new.id, new.date, new.content_text);
            END;

            CREATE TRIGGER IF NOT EXISTS entries_ad AFTER DELETE ON entries BEGIN
                DELETE FROM entries_fts WHERE entry_id = old.id;
            END;

            CREATE TRIGGER IF NOT EXISTS entries_au AFTER UPDATE ON entries BEGIN
                DELETE FROM entries_fts WHERE entry_id = old.id;
                INSERT INTO entries_fts(entry_id, date, content_text)
                VALUES (new.id, new.date, new.content_text);
            END;

            CREATE TRIGGER IF NOT EXISTS memory_chunks_ai AFTER INSERT ON memory_chunks BEGIN
                INSERT INTO memory_chunks_fts(chunk_id, entry_id, date, text)
                VALUES (new.id, new.entry_id, new.date, new.text);
            END;

            CREATE TRIGGER IF NOT EXISTS memory_chunks_ad AFTER DELETE ON memory_chunks BEGIN
                DELETE FROM memory_chunks_fts WHERE chunk_id = old.id;
            END;

            CREATE TRIGGER IF NOT EXISTS memory_chunks_au AFTER UPDATE ON memory_chunks BEGIN
                DELETE FROM memory_chunks_fts WHERE chunk_id = old.id;
                INSERT INTO memory_chunks_fts(chunk_id, entry_id, date, text)
                VALUES (new.id, new.entry_id, new.date, new.text);
            END;

            CREATE TABLE IF NOT EXISTS entity_aliases (
                id TEXT PRIMARY KEY,
                entity_id TEXT NOT NULL,
                alias TEXT NOT NULL,
                alias_normalized TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL,
                FOREIGN KEY (entity_id) REFERENCES entities(id)
            );

            CREATE INDEX IF NOT EXISTS idx_entity_aliases_alias_normalized ON entity_aliases(alias_normalized);
            CREATE INDEX IF NOT EXISTS idx_entity_aliases_entity_id ON entity_aliases(entity_id);",
        )?;
        let _ = conn.execute_batch("ALTER TABLE entities ADD COLUMN confidence REAL NOT NULL DEFAULT 1.0");

        // Append-only backfill migration for existing databases (v2: FTS5 + memory_chunks).
        let version: i32 = conn.query_row("PRAGMA user_version;", [], |row| row.get(0))?;
        if version < 2 {
            conn.execute_batch(
                "BEGIN IMMEDIATE;
                 DELETE FROM entries_fts;
                 INSERT INTO entries_fts(entry_id, date, content_text)
                 SELECT id, date, content_text FROM entries;
                 DELETE FROM memory_chunks;
                 COMMIT;",
            )?;

            let existing_entries: Vec<(String, String, String)> = {
                let mut stmt = conn.prepare("SELECT id, date, content_text FROM entries")?;
                let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
                rows.collect::<Result<Vec<_>>>()?
            };

            conn.execute_batch("BEGIN IMMEDIATE;")?;
            let backfill_result = (|| -> Result<()> {
                for (id, date, content_text) in &existing_entries {
                    crate::repositories::sync_entry_chunks(&conn, id, date, content_text)?;
                }
                conn.execute_batch("PRAGMA user_version = 2;")?;
                Ok(())
            })();
            match backfill_result {
                Ok(()) => conn.execute_batch("COMMIT;")?,
                Err(e) => {
                    let _ = conn.execute_batch("ROLLBACK;");
                    return Err(e);
                }
            }
        }
        if version < 3 {
            conn.execute_batch("PRAGMA user_version = 3;")?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{EntityInput, Entry};
    use crate::repositories;

    #[test]
    fn migration_on_existing_db_and_fts_retrieval() {
        let tmp_path = std::env::temp_dir().join(format!(
            "atlas_migration_test_{}.db",
            uuid::Uuid::new_v4()
        ));
        let path_str = tmp_path.to_str().unwrap().to_string();

        // Simulate an existing v1 database with pre-existing data (user_version = 0).
        {
            let conn = Connection::open(&path_str).unwrap();
            conn.execute_batch(
                "CREATE TABLE entries (
                    id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    date TEXT NOT NULL UNIQUE,
                    title TEXT NOT NULL DEFAULT '',
                    content_html TEXT NOT NULL DEFAULT '',
                    content_text TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE entities (
                    id TEXT PRIMARY KEY,
                    entity_type TEXT NOT NULL,
                    value TEXT NOT NULL,
                    normalized_value TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE entry_entities (
                    entry_id TEXT NOT NULL,
                    entity_id TEXT NOT NULL,
                    PRIMARY KEY (entry_id, entity_id),
                    FOREIGN KEY (entry_id) REFERENCES entries(id),
                    FOREIGN KEY (entity_id) REFERENCES entities(id)
                );
                CREATE TABLE relationships (
                    id TEXT PRIMARY KEY,
                    entity_a_id TEXT NOT NULL,
                    entity_b_id TEXT NOT NULL,
                    weight INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    UNIQUE(entity_a_id, entity_b_id),
                    FOREIGN KEY (entity_a_id) REFERENCES entities(id),
                    FOREIGN KEY (entity_b_id) REFERENCES entities(id)
                );
                INSERT INTO entries VALUES (
                    'entry-1', '1', '1', '2025-12-15', 'Launch Day',
                    '<p>Met Sarah at Blue Bottle Coffee to discuss the Atlas roadmap.</p>',
                    'Met Sarah at Blue Bottle Coffee to discuss the Atlas roadmap.'
                );",
            )
            .unwrap();
        }

        // Open with Database::new to trigger append-only v2 migration.
        let db = Database::new(&path_str).unwrap();
        {
            let mut conn = db.conn.lock().unwrap();

            let user_version: i32 = conn
                .query_row("PRAGMA user_version;", [], |r| r.get(0))
                .unwrap();
            assert_eq!(user_version, 3);

            // Indexes exist.
            let idx_count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='index'
                     AND name IN ('idx_entry_entities_entity_id', 'idx_relationships_entity_b_id')",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(idx_count, 2);

            // Existing entry preserved + FTS5/chunks backfilled.
            let chunk_hits =
                repositories::search_memory_chunks(&conn, "Why did I meet Sarah for coffee?", 5)
                    .unwrap();
            assert_eq!(chunk_hits.len(), 1);
            assert_eq!(chunk_hits[0].entry_id, "entry-1");
            assert_eq!(chunk_hits[0].date, "2025-12-15");

            // search_all uses FTS5.
            let search = repositories::search_all(&conn, "roadmap").unwrap();
            assert_eq!(search.entries.len(), 1);

            // find_dates_in_month handles December rollover cleanly.
            let dates = repositories::find_dates_in_month(&conn, 2025, 12).unwrap();
            assert_eq!(dates, vec!["2025-12-15".to_string()]);

            // save_entities_tx is idempotent on repeated saves.
            let entities = vec![
                EntityInput {
                    entity_type: "Person".into(),
                    value: "Sarah".into(),
                    normalized_value: "sarah".into(),
                    confidence: 0.9,
                },
                EntityInput {
                    entity_type: "Place".into(),
                    value: "Blue Bottle Coffee".into(),
                    normalized_value: "blue bottle coffee".into(),
                    confidence: 0.9,
                },
            ];
            repositories::save_entities_tx(&mut conn, "entry-1", &entities).unwrap();
            repositories::save_entities_tx(&mut conn, "entry-1", &entities).unwrap();

            let weight: i64 = conn
                .query_row("SELECT weight FROM relationships", [], |r| r.get(0))
                .unwrap();
            assert_eq!(weight, 1);

            // Removing an entity cleans up its edge.
            repositories::save_entities_tx(&mut conn, "entry-1", &entities[..1]).unwrap();
            let rel_count: i64 = conn
                .query_row("SELECT COUNT(*) FROM relationships", [], |r| r.get(0))
                .unwrap();
            assert_eq!(rel_count, 0);

            // upsert_entry syncs FTS5 & chunks cleanly.
            repositories::upsert_entry(
                &conn,
                &Entry {
                    id: "entry-1".into(),
                    created_at: "1".into(),
                    updated_at: "2".into(),
                    date: "2025-12-15".into(),
                    title: "Launch Day".into(),
                    content_html: "<p>Quiet evening walk by the river.</p>".into(),
                    content_text: "Quiet evening walk by the river.".into(),
                },
            )
            .unwrap();
            let old_hits = repositories::search_memory_chunks(&conn, "roadmap", 5).unwrap();
            let new_hits = repositories::search_memory_chunks(&conn, "river", 5).unwrap();
            assert!(old_hits.is_empty());
            assert_eq!(new_hits.len(), 1);
        }

        // Reopening migrated DB is a clean no-op.
        drop(db);
        let _db2 = Database::new(&path_str).unwrap();

        let _ = std::fs::remove_file(&tmp_path);
        let _ = std::fs::remove_file(format!("{}-wal", path_str));
        let _ = std::fs::remove_file(format!("{}-shm", path_str));
    }

    #[test]
    fn entity_card_and_anchor_preserving_recall() {
        let tmp_path = std::env::temp_dir().join(format!(
            "atlas_entity_card_test_{}.db",
            uuid::Uuid::new_v4()
        ));
        let path_str = tmp_path.to_str().unwrap().to_string();

        let db = Database::new(&path_str).unwrap();
        {
            let mut conn = db.conn.lock().unwrap();
            let sarah = EntityInput {
                entity_type: "Person".into(),
                value: "Sarah".into(),
                normalized_value: "sarah".into(),
                confidence: 0.95,
            };
            let cafe = EntityInput {
                entity_type: "Place".into(),
                value: "Blue Bottle".into(),
                normalized_value: "blue bottle".into(),
                confidence: 0.9,
            };
            let art = EntityInput {
                entity_type: "Topic".into(),
                value: "art".into(),
                normalized_value: "art".into(),
                confidence: 0.8,
            };

            // Seed 12 entries mentioning Sarah (2026-01-10 through 2026-12-20).
            for i in 1..=12 {
                let date = format!("2026-{:02}-10", i);
                let id = format!("sarah-{}", i);
                let text = if i == 1 {
                    "First met Sarah at Blue Bottle after the conference."
                } else if i == 12 {
                    "Had lunch with Sarah and laughed about old projects."
                } else {
                    "Caught up with Sarah over coffee."
                };
                repositories::upsert_entry(
                    &conn,
                    &Entry {
                        id: id.clone(),
                        created_at: "1".into(),
                        updated_at: "1".into(),
                        date,
                        title: "".into(),
                        content_html: format!("<p>{}</p>", text),
                        content_text: text.into(),
                    },
                )
                .unwrap();

                let ents = if i == 1 || i == 12 {
                    vec![sarah.clone(), cafe.clone()]
                } else if i == 2 {
                    vec![sarah.clone(), art.clone()]
                } else {
                    vec![sarah.clone()]
                };
                repositories::save_entities_tx(&mut conn, &id, &ents).unwrap();
            }

            // Simulate casual chat message: word-boundary matches "Sarah", must NOT match "art" inside "started".
            let cards = repositories::get_matching_entity_cards(
                &conn,
                "I ran into Sarah again today, it started raining.",
                3,
            )
            .unwrap();
            assert_eq!(cards.len(), 1);
            let card = &cards[0];
            assert_eq!(card.value, "Sarah");
            assert_eq!(card.entity_type, "Person");
            assert_eq!(card.mention_count, 12);
            assert_eq!(card.first_date, "2026-01-10");
            assert!(card.first_snippet.contains("First met Sarah at Blue Bottle"));
            assert_eq!(card.last_date, "2026-12-10");
            assert!(!card.linked_entities.is_empty());
            assert!(card.linked_entities[0].contains("Blue Bottle"));
            assert_eq!(card.recent_snippets.len(), 3);
            assert_eq!(card.recent_snippets[0].date, "2026-12-10");
            assert!(card.recent_snippets.iter().all(|s| s.date != card.first_date));

            // No matches -> zero cards injected.
            let empty_cards =
                repositories::get_matching_entity_cards(&conn, "just drinking tea tonight", 3)
                    .unwrap();
            assert!(empty_cards.is_empty());

            // Anchor-preserving recall: limit=10 over 12 entries must still include earliest (2026-01-10).
            let recalled = repositories::find_entries_by_entity_name(&conn, "Sarah", 10).unwrap();
            assert_eq!(recalled.len(), 10);
            assert_eq!(recalled[0].date, "2026-12-10");
            assert!(recalled.iter().any(|e| e.date == "2026-01-10"));
        }

        let _ = std::fs::remove_file(&tmp_path);
        let _ = std::fs::remove_file(format!("{}-wal", path_str));
        let _ = std::fs::remove_file(format!("{}-shm", path_str));
    }

    #[test]
    fn entity_aliases_resolution_and_word_boundary() {
        let tmp_path = std::env::temp_dir().join(format!(
            "atlas_alias_test_{}.db",
            uuid::Uuid::new_v4()
        ));
        let path_str = tmp_path.to_str().unwrap().to_string();

        let db = Database::new(&path_str).unwrap();
        {
            let mut conn = db.conn.lock().unwrap();
            let rahul = EntityInput {
                entity_type: "Person".into(),
                value: "Rahul".into(),
                normalized_value: "rahul".into(),
                confidence: 0.95,
            };
            let mom = EntityInput {
                entity_type: "Person".into(),
                value: "Priya".into(),
                normalized_value: "priya".into(),
                confidence: 0.95,
            };

            // Seed 12 entries for Rahul so anchor-preserving recall is tested too.
            for i in 1..=12 {
                let date = format!("2026-{:02}-05", i);
                let id = format!("rahul-{}", i);
                let text = if i == 1 {
                    "First met Rahul at the library."
                } else {
                    "Talked with Rahul about the project."
                };
                repositories::upsert_entry(
                    &conn,
                    &Entry {
                        id: id.clone(),
                        created_at: "1".into(),
                        updated_at: "1".into(),
                        date,
                        title: "".into(),
                        content_html: format!("<p>{}</p>", text),
                        content_text: text.into(),
                    },
                )
                .unwrap();
                let ents = if i == 1 {
                    vec![rahul.clone(), mom.clone()]
                } else {
                    vec![rahul.clone()]
                };
                repositories::save_entities_tx(&mut conn, &id, &ents).unwrap();
            }

            // Teach aliases: "Rahu" -> Rahul, "mom" -> Priya.
            let a1 = repositories::add_entity_alias(&conn, "Rahu", "Rahul")
                .unwrap()
                .expect("Rahul alias should save");
            assert_eq!(a1.alias_normalized, "rahu");
            assert_eq!(a1.entity_value, "Rahul");

            repositories::add_entity_alias(&conn, "mom", "Priya")
                .unwrap()
                .expect("Priya alias should save");

            let all_aliases = repositories::list_entity_aliases(&conn).unwrap();
            assert_eq!(all_aliases.len(), 2);

            // Unknown target returns None instead of inventing an entity.
            assert!(repositories::add_entity_alias(&conn, "Bud", "GhostPerson")
                .unwrap()
                .is_none());

            // "Rahu" pulls Rahul's Entity Card, and "moment" does NOT false-match alias "mom".
            let cards = repositories::get_matching_entity_cards(
                &conn,
                "I met Rahu for a moment today.",
                3,
            )
            .unwrap();
            assert_eq!(cards.len(), 1);
            assert_eq!(cards[0].value, "Rahul");
            assert_eq!(cards[0].mention_count, 12);
            assert_eq!(cards[0].first_date, "2026-01-05");
            assert!(cards[0].first_snippet.contains("First met Rahul"));

            // Mentioning both "Rahu" and "Rahul" deduplicates by entity_id to a single card.
            let dedup_cards = repositories::get_matching_entity_cards(
                &conn,
                "Rahu (Rahul) texted me.",
                3,
            )
            .unwrap();
            assert_eq!(dedup_cards.len(), 1);
            assert_eq!(dedup_cards[0].value, "Rahul");

            // Explicit recall via alias resolves to Rahul's entries and keeps pinned earliest.
            let recalled = repositories::find_entries_by_entity_name(&conn, "Rahu", 10).unwrap();
            assert_eq!(recalled.len(), 10);
            assert_eq!(recalled[0].date, "2026-12-05");
            assert!(recalled.iter().any(|e| e.date == "2026-01-05"));
        }

        let _ = std::fs::remove_file(&tmp_path);
        let _ = std::fs::remove_file(format!("{}-wal", path_str));
        let _ = std::fs::remove_file(format!("{}-shm", path_str));
    }
}
