//! Ядро локального приложения «Аукцион PRO» (Tauri 2).
//! SQLite (rusqlite), локальные файлы, резервные копии, экспорт.
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use log::LevelFilter;
use serde_json::Value;

mod backup;
mod commands;
mod db;
mod logger;
mod paths;

pub struct App {
    pub conn: Mutex<rusqlite::Connection>,
    pub paths: paths::Paths,
}

pub type CmdResult<T> = Result<T, String>;

pub fn err<E: std::fmt::Display>(e: E) -> String {
    format!("Ошибка: {e}")
}

/// Точка входа Tauri.
pub fn run() {
    logger::init(LevelFilter::Info).expect("не удалось инициализировать журнал");
    let paths = paths::Paths::init().expect("не удалось подготовить каталоги данных");
    let conn = db::open_and_migrate(&paths.db_path).expect("не удалось открыть базу данных");

    // Ежедневная резервная копия (фон, не блокирует запуск).
    let b_paths = paths.clone();
    std::thread::spawn(move || {
        if let Err(e) = backup::ensure_daily_backup(&b_paths) {
            log::error!("Ежедневное резервное копирование не выполнено: {e}");
        } else {
            log::info!("Ежедневная резервная копия в порядке");
        }
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(App {
            conn: Mutex::new(conn),
            paths,
        })
        .invoke_handler(tauri::generate_handler![
            commands::auth::profile_status,
            commands::auth::create_profile,
            commands::auth::login,
            commands::auth::get_me,
            commands::auth::update_settings,
            commands::auth::lock_app,
            commands::lots::lots_list,
            commands::lots::lot_create,
            commands::lots::lot_get,
            commands::lots::lot_patch,
            commands::lots::properties_patch,
            commands::lots::valuation_patch,
            commands::lots::valuation_recalc,
            commands::lots::notes_put,
            commands::lots::auction_create,
            commands::lots::auction_patch,
            commands::lots::auction_history,
            commands::lots::analog_create,
            commands::lots::analog_patch,
            commands::lots::analog_delete,
            commands::lots::favorite_set,
            commands::lots::lot_archive,
            commands::lots::lot_restore,
            commands::lots::lot_delete,
            commands::links::additional_links_list,
            commands::links::additional_link_patch,
            commands::links::additional_link_add,
            commands::links::additional_link_delete,
            commands::links::external_links_list,
            commands::links::external_link_create,
            commands::links::external_link_patch,
            commands::links::external_link_delete,
            commands::documents::document_upload,
            commands::documents::documents_list,
            commands::documents::document_open,
            commands::documents::document_reveal,
            commands::documents::document_delete,
            commands::reminders::reminders_list,
            commands::reminders::reminder_create,
            commands::reminders::reminder_patch,
            commands::reminders::reminder_delete,
            commands::system::system_info,
            commands::system::backup_create,
            commands::system::backups_list,
            commands::system::backup_verify,
            commands::system::backup_restore,
            commands::system::export_lot_json,
            commands::system::open_external,
            commands::system::open_path,
        ])
        .run(tauri::generate_context!())
        .expect("не удалось запустить приложение");
}

/// Активный пользователь (локальный профиль) из app_meta.active_user_id.
pub fn active_user_id(conn: &rusqlite::Connection) -> CmdResult<i64> {
    let v: Option<String> = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'active_user_id'",
            [],
            |r| r.get(0),
        )
        .map(Some)
        .or_else(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            e => Err(e),
        })
        .map_err(err)?;
    match v.and_then(|s| s.parse::<i64>().ok()) {
        Some(id) => Ok(id),
        None => Err("Профиль не выбран — создайте локальный профиль".into()),
    }
}

/// Лот текущего пользователя либо «не найден» (как в серверной версии).
pub fn lot_checked(conn: &rusqlite::Connection, lot_id: i64, user_id: i64) -> CmdResult<()> {
    let found: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM lots WHERE id = ? AND user_id = ?)",
            [lot_id, user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found {
        Ok(())
    } else {
        Err("Лот не найден".into())
    }
}

/// Сериализация строки запроса в JSON (имена колонок → ключи).
pub fn row_to_json(row: &rusqlite::Row, cols: &[String]) -> Value {
    use rusqlite::types::ValueRef;
    let mut m = serde_json::Map::new();
    for (i, c) in cols.iter().enumerate() {
        let v = match row.get_ref(i) {
            Ok(ValueRef::Null) => Value::Null,
            Ok(ValueRef::Integer(n)) => serde_json::json!(n),
            Ok(ValueRef::Real(f)) => serde_json::json!(f),
            Ok(ValueRef::Text(t)) => serde_json::json!(String::from_utf8_lossy(t)),
            Ok(ValueRef::Blob(b)) => serde_json::json!(b.len()),
            Err(_) => Value::Null,
        };
        m.insert(c.clone(), v);
    }
    Value::Object(m)
}

pub fn query_rows<P: rusqlite::Params>(
    conn: &rusqlite::Connection,
    sql: &str,
    params: P,
) -> CmdResult<Vec<Value>> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let cols: Vec<String> = stmt
        .column_names()
        .iter()
        .map(|s| s.to_string())
        .collect();
    let mut rows = stmt.query(params).map_err(err)?;
    let mut out = Vec::new();
    while let Some(r) = rows.next().map_err(err)? {
        out.push(row_to_json(r, &cols));
    }
    Ok(out)
}

pub fn query_row_json<P: rusqlite::Params>(
    conn: &rusqlite::Connection,
    sql: &str,
    params: P,
) -> CmdResult<Option<Value>> {
    let rows = query_rows(conn, sql, params)?;
    Ok(rows.into_iter().next())
}

/// Текущая метка времени в формате этапа 1 (UTC, "YYYY-MM-DD HH:MM:SS").
pub fn now_iso() -> String {
    chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

/// Преобразование значения JSON в параметр SQL (bool → 0/1).
pub fn json_to_sql(v: &Value) -> rusqlite::types::Value {
    use rusqlite::types::Value as RV;
    match v {
        Value::Null => RV::Null,
        Value::Bool(b) => RV::Integer(if *b { 1 } else { 0 }),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                RV::Integer(i)
            } else {
                RV::Real(n.as_f64().unwrap_or(0.0))
            }
        }
        Value::String(s) => RV::Text(s.clone()),
        other => RV::Text(other.to_string()),
    }
}

/// Каталог файлов лота по категории документа (структура §3: files/documents|photos|attachments).
pub fn category_dir(files_dir: &std::path::Path, category: &str) -> PathBuf {
    match category {
        "photos" => files_dir.join("photos"),
        "tender_docs" | "extracts" | "reports" | "legal" | "other" => files_dir.join("documents"),
        _ => files_dir.join("attachments"),
    }
}

/// Размер файла (0, если отсутствует).
pub fn fs_size(path: &std::path::Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}
