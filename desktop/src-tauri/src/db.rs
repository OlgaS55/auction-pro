//! Подключение к SQLite: WAL, foreign_keys, миграции по номерам (как в этапе 1).
use std::path::Path;

use rusqlite::Connection;

const MIGRATION_001: &str = include_str!("../migrations/001_init.sql");
const MIGRATION_002: &str = include_str!("../migrations/002_desktop.sql");

pub fn open_and_migrate(db_path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(db_path).map_err(|e| format!("не удалось открыть БД: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;",
    )
    .map_err(|e| format!("не удалось настроить БД: {e}"))?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        )",
    )
    .map_err(|e| format!("не удалось создать schema_migrations: {e}"))?;

    let applied: Vec<i64> = {
        let mut stmt = conn
            .prepare("SELECT version FROM schema_migrations")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        rows.filter_map(|r| r.ok()).collect()
    };

    for (version, sql) in [(1, MIGRATION_001), (2, MIGRATION_002)] {
        if applied.contains(&(version as i64)) {
            continue;
        }
        // Миграция целиком в одной транзакции: при сбое структура не портится.
        conn.execute_batch(&format!("BEGIN; {sql} COMMIT;"))
            .map_err(|e| format!("миграция {version} не применилась: {e}"))?;
        conn.execute(
            "INSERT INTO schema_migrations (version) VALUES (?1)",
            [version],
        )
        .map_err(|e| e.to_string())?;
        log::info!("Применена миграция {version}");
    }

    Ok(conn)
}

/// Проверка целостности БД (для проверки резервных копий).
pub fn quick_check(path: &Path) -> Result<String, String> {
    let conn = Connection::open(path).map_err(|e| e.to_string())?;
    conn.quick_check()conn.query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0))
        .map(|s| s == "ok")
        .map_err(|e| e.to_string())
}
