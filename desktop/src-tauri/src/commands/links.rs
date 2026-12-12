//! Ссылки карточки лота: дополнительные (§4.8 — ровно три независимых поля,
//! расширение позициями 4+) и внешние ресурсы (§4.7). Логика routers/links.py.
use rusqlite::{params, types::Value as RV};
use serde_json::{json, Map, Value};
use tauri::State;

use crate::{active_user_id, err, lot_checked, now_iso, App, CmdResult};

const LINK_SERVICE_TYPES: &[&str] =
    &["nspd", "avito", "cian", "rosreestr", "etp", "maps", "other"];

fn fields_map(fields: Value) -> CmdResult<Map<String, Value>> {
    fields.as_object().cloned().ok_or_else(|| "Ожидается объект с полями".to_string())
}

fn get_link_row(conn: &rusqlite::Connection, lot_id: i64, position: i64) -> CmdResult<Option<Value>> {
    crate::query_row_json(
        conn,
        "SELECT * FROM additional_links WHERE lot_id = ? AND position = ?",
        params![lot_id, position],
    )
}

// ── Дополнительные ссылки (§4.8) ──────────────────────────────────────────

#[tauri::command]
pub fn additional_links_list(state: State<App>, lot_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    let links = crate::query_rows(
        &conn,
        "SELECT id, lot_id, position, title, url, comment, created_at, updated_at
         FROM additional_links WHERE lot_id = ? ORDER BY position",
        [lot_id],
    )?;
    Ok(json!({ "links": links }))
}

#[tauri::command]
pub fn additional_link_patch(state: State<App>, lot_id: i64, position: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;

    let row = match get_link_row(&conn, lot_id, position)? {
        Some(r) => r,
        None => {
            if !(1..=3).contains(&position) {
                return Err("Ссылка не найдена".into());
            }
            // страховка для лотов, созданных до появления трёх полей
            conn.execute(
                "INSERT OR IGNORE INTO additional_links (lot_id, position) VALUES (?1, ?2)",
                params![lot_id, position],
            )
            .map_err(err)?;
            get_link_row(&conn, lot_id, position)?.ok_or("Ссылка не найдена")?
        }
    };
    let link_id = row["id"].as_i64().ok_or("Ссылка не найдена")?;

    if fields.get("clear").and_then(|v| v.as_bool()).unwrap_or(false) {
        conn.execute(
            "UPDATE additional_links SET title = NULL, url = NULL, comment = NULL, updated_at = ?1
             WHERE id = ?2",
            params![now_iso(), link_id],
        )
        .map_err(err)?;
        let updated = get_link_row(&conn, lot_id, position)?.ok_or("Ссылка не найдена")?;
        return Ok(json!({ "link": updated }));
    }

    let mut sets: Vec<String> = Vec::new();
    let mut sql_params: Vec<RV> = Vec::new();
    for key in ["title", "comment"] {
        if let Some(v) = fields.get(key) {
            sets.push(format!("{key} = ?"));
            sql_params.push(crate::json_to_sql(v));
        }
    }
    if let Some(v) = fields.get("url") {
        let normalized = crate::commands::normalize_url(Some(v))?;
        sets.push("url = ?".into());
        sql_params.push(normalized.map(RV::Text).unwrap_or(RV::Null));
    }
    if sets.is_empty() {
        return Err("Нет полей для обновления".into());
    }
    sets.push("updated_at = ?".into());
    sql_params.push(RV::Text(now_iso()));
    sql_params.push(RV::Integer(link_id));
    conn.execute(
        &format!("UPDATE additional_links SET {} WHERE id = ?", sets.join(", ")),
        rusqlite::params_from_iter(sql_params),
    )
    .map_err(err)?;
    let updated = get_link_row(&conn, lot_id, position)?.ok_or("Ссылка не найдена")?;
    Ok(json!({ "link": updated }))
}

#[tauri::command]
pub fn additional_link_add(state: State<App>, lot_id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    let max_pos: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(position), 0) FROM additional_links WHERE lot_id = ?",
            [lot_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    let position = max_pos.max(3) + 1;
    let url = crate::commands::normalize_url(fields.get("url"))?;
    conn.execute(
        "INSERT INTO additional_links (lot_id, position, title, url, comment) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            lot_id,
            position,
            fields.get("title").map(crate::json_to_sql),
            url,
            fields.get("comment").map(crate::json_to_sql),
        ],
    )
    .map_err(err)?;
    let link = get_link_row(&conn, lot_id, position)?.ok_or("Ссылка не создана")?;
    Ok(json!({ "link": link }))
}

#[tauri::command]
pub fn additional_link_delete(state: State<App>, lot_id: i64, position: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    if position <= 3 {
        return Err("Основные поля 1–3 удалить нельзя, используйте очистку".into());
    }
    let row = get_link_row(&conn, lot_id, position)?.ok_or("Ссылка не найдена")?;
    let link_id = row["id"].as_i64().ok_or("Ссылка не найдена")?;
    conn.execute("DELETE FROM additional_links WHERE id = ?1", [link_id])
        .map_err(err)?;
    Ok(json!({ "ok": true }))
}

// ── Внешние ресурсы (§4.7) ────────────────────────────────────────────────

#[tauri::command]
pub fn external_links_list(state: State<App>, lot_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    let links = crate::query_rows(
        &conn,
        "SELECT * FROM external_links WHERE lot_id = ? ORDER BY id",
        [lot_id],
    )?;
    Ok(json!({ "links": links }))
}

#[tauri::command]
pub fn external_link_create(state: State<App>, lot_id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;

    let service_type = fields.get("service_type").and_then(|v| v.as_str()).unwrap_or("other");
    crate::commands::ensure_one_of(service_type, LINK_SERVICE_TYPES, "типа сервиса")?;
    let url = crate::commands::normalize_url(fields.get("url"))?.ok_or("URL обязателен")?;
    conn.execute(
        "INSERT INTO external_links (lot_id, service_type, title, url, comment) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            lot_id,
            service_type,
            fields.get("title").map(crate::json_to_sql),
            url,
            fields.get("comment").map(crate::json_to_sql),
        ],
    )
    .map_err(err)?;
    let link = crate::query_row_json(&conn, "SELECT * FROM external_links WHERE id = ?", [conn.last_insert_rowid()])?
        .ok_or("Ссылка не создана")?;
    Ok(json!({ "link": link }))
}

#[tauri::command]
pub fn external_link_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let link = crate::query_row_json(
        &conn,
        "SELECT e.* FROM external_links e JOIN lots l ON l.id = e.lot_id WHERE e.id = ? AND l.user_id = ?",
        params![id, user_id],
    )?
    .ok_or("Ссылка не найдена")?;

    let mut sets: Vec<String> = Vec::new();
    let mut sql_params: Vec<RV> = Vec::new();
    if let Some(v) = fields.get("service_type") {
        let t = v.as_str().unwrap_or("other");
        crate::commands::ensure_one_of(t, LINK_SERVICE_TYPES, "типа сервиса")?;
        sets.push("service_type = ?".into());
        sql_params.push(RV::Text(t.into()));
    }
    if let Some(v) = fields.get("title") {
        sets.push("title = ?".into());
        sql_params.push(crate::json_to_sql(v));
    }
    if let Some(v) = fields.get("comment") {
        sets.push("comment = ?".into());
        sql_params.push(crate::json_to_sql(v));
    }
    if let Some(v) = fields.get("url") {
        let url = crate::commands::normalize_url(Some(v))?.ok_or("URL не может быть пустым")?;
        sets.push("url = ?".into());
        sql_params.push(RV::Text(url));
    }
    if sets.is_empty() {
        return Err("Нет полей для обновления".into());
    }
    sets.push("updated_at = ?".into());
    sql_params.push(RV::Text(now_iso()));
    sql_params.push(RV::Integer(link["id"].as_i64().ok_or("Ссылка не найдена")?));
    conn.execute(
        &format!("UPDATE external_links SET {} WHERE id = ?", sets.join(", ")),
        rusqlite::params_from_iter(sql_params),
    )
    .map_err(err)?;
    let updated = crate::query_row_json(&conn, "SELECT * FROM external_links WHERE id = ?", [id])?
        .ok_or("Ссылка не найдена")?;
    Ok(json!({ "link": updated }))
}

#[tauri::command]
pub fn external_link_delete(state: State<App>, id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let found: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM external_links e JOIN lots l ON l.id = e.lot_id
             WHERE e.id = ? AND l.user_id = ?",
            params![id, user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found == 0 {
        return Err("Ссылка не найдена".into());
    }
    conn.execute("DELETE FROM external_links WHERE id = ?1", [id]).map_err(err)?;
    Ok(json!({ "ok": true }))
}
