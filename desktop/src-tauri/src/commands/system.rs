//! Системные команды: сведения о хранилище, резервные копии, экспорт,
//! открытие внешних ссылок и папок.
use serde_json::{json, Value};
use tauri::State;

use crate::{active_user_id, backup, err, fs_size, App, CmdResult};

#[tauri::command]
pub fn system_info(state: State<App>) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let lots_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM lots", [], |r| r.get(0))
        .map_err(err)?;
    let last_backup_at: Option<String> = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'last_backup_at'",
            [],
            |r| r.get(0),
        )
        .ok();
    let p = &state.paths;
    Ok(json!({
        "ok": true,
        "app": "auction-pro",
        "version": env!("CARGO_PKG_VERSION"),
        "stage": "2 (desktop)",
        "data_dir": p.root.to_string_lossy(),
        "db_path": p.db_path.to_string_lossy(),
        "files_dir": p.files_dir.to_string_lossy(),
        "backups_dir": p.backups_dir.to_string_lossy(),
        "exports_dir": p.exports_dir.to_string_lossy(),
        "logs_dir": p.logs_dir.to_string_lossy(),
        "db_size_bytes": fs_size(&p.db_path),
        "lots_count": lots_count,
        "last_backup_at": last_backup_at,
    }))
}

#[tauri::command]
pub fn backup_create(state: State<App>, kind: String) -> CmdResult<Value> {
    if kind != "manual" && kind != "daily" {
        return Err("Недопустимый тип копии".into());
    }
    backup::create_backup(&state.paths, &kind)
}

#[tauri::command]
pub fn backups_list(state: State<App>) -> CmdResult<Value> {
    backup::list_backups(&state.paths)
}

#[tauri::command]
pub fn backup_verify(state: State<App>, file: String) -> CmdResult<Value> {
    let path = std::path::PathBuf::from(file);
    if !path.is_file() {
        return Err("Файл копии не найден".into());
    }
    backup::verify_backup(&path)
}

#[tauri::command]
pub fn backup_restore(state: State<App>, file: String) -> CmdResult<Value> {
    let path = std::path::PathBuf::from(&file);
    if !path.is_file() {
        return Err("Файл копии не найден".into());
    }
    // Закрываем активное соединение, выполняем восстановление, подменяем соединение.
    {
        let mut guard = state.conn.lock().map_err(err)?;
        let _ = guard.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)");
        let placeholder = rusqlite::Connection::open_in_memory().map_err(err)?;
        let old = std::mem::replace(&mut *guard, placeholder);
        drop(old);
    }
    let (result, new_conn) = backup::restore_backup(&state.paths, &path)?;
    {
        let mut guard = state.conn.lock().map_err(err)?;
        let _ = std::mem::replace(&mut *guard, new_conn);
    }
    log::info!("Восстановление из {} выполнено", file);
    Ok(result)
}

#[tauri::command]
pub fn export_lot_json(state: State<App>, lot_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    crate::lot_checked(&conn, lot_id, user_id)?;
    let payload = crate::commands::lots::lot_full_payload(&conn, lot_id)?;
    drop(conn);

    let ts = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();
    let path = state.paths.exports_dir.join(format!("lot_{lot_id}_{ts}.json"));
    let pretty = serde_json::to_string_pretty(&payload).map_err(err)?;
    std::fs::write(&path, pretty).map_err(err)?;
    Ok(json!({ "path": path.to_string_lossy() }))
}

#[tauri::command]
pub fn open_external(url: String) -> CmdResult<Value> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Открывать можно только http(s)-ссылки".into());
    }
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(err)?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub fn open_path(path: String) -> CmdResult<Value> {
    let p = std::path::PathBuf::from(path);
    if !p.is_dir() {
        return Err("Каталог не найден".into());
    }
    tauri_plugin_opener::open_path(&p, None::<&str>).map_err(err)?;
    Ok(json!({ "ok": true }))
}
