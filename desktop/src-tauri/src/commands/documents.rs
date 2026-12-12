//! Документы и фотографии (§4.10): файлы на диске (files/), метаданные в БД,
//! sha256, мягкое удаление. Открытие — системным приложением по умолчанию.
use std::fs;
use std::path::PathBuf;

use rusqlite::params;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::{active_user_id, category_dir, err, lot_checked, now_iso, App, CmdResult};

const ALLOWED_EXT: &[&str] = &[
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "jpg", "jpeg", "png", "webp", "gif",
    "bmp", "tif", "tiff", "heic", "txt", "csv", "rtf", "zip", "rar", "7z", "msg", "eml",
];
const DOC_CATEGORIES: &[&str] =
    &["tender_docs", "extracts", "reports", "photos", "legal", "other"];

fn max_upload_mb() -> u64 {
    std::env::var("AUCTIONPRO_MAX_UPLOAD_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(50)
}

fn doc_path(state: &State<App>, stored_path: &str) -> PathBuf {
    state.paths.files_dir.join(stored_path)
}

#[tauri::command]
pub fn document_upload(
    state: State<App>,
    lot_id: i64,
    category: String,
    source_path: String,
) -> CmdResult<Value> {
    if !DOC_CATEGORIES.contains(&category.as_str()) {
        return Err("Недопустимая категория документа".into());
    }
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;

    let src = PathBuf::from(&source_path);
    if !src.is_file() {
        return Err("Выбранный файл не найден".into());
    }
    let original_name = src
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let ext = src
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !ALLOWED_EXT.contains(&ext.as_str()) {
        return Err(format!(
            "Формат .{ext} не разрешён. Разрешены: {}",
            ALLOWED_EXT.join(", ")
        ));
    }
    let max_bytes = max_upload_mb() * 1024 * 1024;
    let size = fs::metadata(&src).map_err(err)?.len();
    if size == 0 {
        return Err("Пустой файл".into());
    }
    if size > max_bytes {
        return Err(format!("Файл больше {} МБ", max_upload_mb()));
    }

    // Копия в локальное хранилище: files/<категория>/<lot_id>/<метка>_<имя>
    let safe_name: String = original_name
        .chars()
        .map(|c| if c.is_alphanumeric() || "._- ".contains(c) { c } else { '_' })
        .collect::<String>()
        .chars()
        .take(100)
        .collect();
    let stored_name = format!(
        "{}_{}",
        chrono::Utc::now().format("%Y%m%d%H%M%S"),
        if safe_name.is_empty() { format!("file.{ext}") } else { safe_name }
    );
    let lot_dir = category_dir(&state.paths.files_dir, &category).join(lot_id.to_string());
    fs::create_dir_all(&lot_dir).map_err(err)?;
    let rel_dir = lot_dir.strip_prefix(&state.paths.files_dir).map_err(err)?;
    let stored_rel = format!("{}/{stored_name}", rel_dir.to_string_lossy().replace('\\', "/"));
    let target = state.paths.files_dir.join(&stored_rel);
    fs::copy(&src, &target).map_err(err)?;

    // sha256 копии
    let mut file = fs::File::open(&target).map_err(err)?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher).map_err(err)?;
    let sha = hex::encode(hasher.finalize());

    let mime = match ext.as_str() {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "txt" | "csv" => "text/plain",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    };
    conn.execute(
        "INSERT INTO documents (lot_id, category, original_name, stored_path, mime_type,
         size_bytes, sha256, uploaded_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            lot_id,
            category,
            original_name,
            stored_rel,
            mime,
            size as i64,
            sha,
            now_iso()
        ],
    )
    .map_err(err)?;
    let document = crate::query_row_json(&conn, "SELECT * FROM documents WHERE id = ?", [conn.last_insert_rowid()])?
        .ok_or("Документ не сохранён")?;
    Ok(json!({ "document": document }))
}

#[tauri::command]
pub fn documents_list(state: State<App>, lot_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    let documents = crate::query_rows(
        &conn,
        "SELECT id, lot_id, category, original_name, mime_type, size_bytes, sha256, uploaded_at
         FROM documents WHERE lot_id = ? AND is_deleted = 0 ORDER BY uploaded_at DESC, id DESC",
        [lot_id],
    )?;
    Ok(json!({ "documents": documents }))
}

#[tauri::command]
pub fn document_open(state: State<App>, doc_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let doc = crate::query_row_json(
        &conn,
        "SELECT d.* FROM documents d JOIN lots l ON l.id = d.lot_id
         WHERE d.id = ? AND l.user_id = ? AND d.is_deleted = 0",
        params![doc_id, user_id],
    )?
    .ok_or("Документ не найден")?;
    let path = doc_path(&state, doc["stored_path"].as_str().unwrap_or(""));
    if !path.is_file() {
        return Err("Файл отсутствует на диске".into());
    }
    drop(conn);
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(err)?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub fn document_reveal(state: State<App>, doc_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let doc = crate::query_row_json(
        &conn,
        "SELECT d.* FROM documents d JOIN lots l ON l.id = d.lot_id
         WHERE d.id = ? AND l.user_id = ? AND d.is_deleted = 0",
        params![doc_id, user_id],
    )?
    .ok_or("Документ не найден")?;
    let path = doc_path(&state, doc["stored_path"].as_str().unwrap_or(""));
    if !path.is_file() {
        return Err("Файл отсутствует на диске".into());
    }
    drop(conn);
    tauri_plugin_opener::reveal_item_in_dir(&path).map_err(err)?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub fn document_delete(state: State<App>, doc_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let found: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM documents d JOIN lots l ON l.id = d.lot_id
             WHERE d.id = ? AND l.user_id = ? AND d.is_deleted = 0",
            params![doc_id, user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found == 0 {
        return Err("Документ не найден".into());
    }
    // Мягкое удаление: файл остаётся на диске и в резервных копиях.
    conn.execute(
        "UPDATE documents SET is_deleted = 1, deleted_at = ?1 WHERE id = ?2",
        params![now_iso(), doc_id],
    )
    .map_err(err)?;
    Ok(json!({ "ok": true }))
}
