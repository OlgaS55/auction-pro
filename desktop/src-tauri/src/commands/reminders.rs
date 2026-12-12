//! Напоминания (§6, §11): события торгов и пользовательские напоминания.
use rusqlite::params;
use serde_json::{json, Map, Value};
use tauri::State;

use crate::{active_user_id, err, App, CmdResult};

const KINDS: &[&str] = &["auction_start", "deadline", "auction_date", "deposit", "custom"];
const ALLOWED: &[&str] = &["title", "due_at", "kind", "lot_id", "is_done"];

fn fields_map(fields: Value) -> CmdResult<Map<String, Value>> {
    fields.as_object().cloned().ok_or_else(|| "Ожидается объект с полями".to_string())
}

#[tauri::command]
pub fn reminders_list(state: State<App>) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let reminders = crate::query_rows(
        &conn,
        "SELECT * FROM reminders WHERE user_id = ? ORDER BY due_at, id",
        [user_id],
    )?;
    Ok(json!({ "reminders": reminders }))
}

#[tauri::command]
pub fn reminder_create(state: State<App>, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;

    let title = fields
        .get("title")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or("Укажите название напоминания")?;
    let due_at = fields
        .get("due_at")
        .and_then(|v| v.as_str())
        .filter(|s| s.len() >= 10)
        .ok_or("Укажите дату напоминания (YYYY-MM-DD)")?;
    let kind = fields.get("kind").and_then(|v| v.as_str()).unwrap_or("custom");
    if !KINDS.contains(&kind) {
        return Err("Недопустимый тип напоминания".into());
    }
    let lot_id = fields.get("lot_id").and_then(|v| v.as_i64());
    if let Some(lid) = lot_id {
        let found: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM lots WHERE id = ? AND user_id = ?",
                params![lid, user_id],
                |r| r.get(0),
            )
            .map_err(err)?;
        if found == 0 {
            return Err("Лот не найден".into());
        }
    }
    conn.execute(
        "INSERT INTO reminders (user_id, lot_id, title, due_at, kind) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![user_id, lot_id, title.trim(), due_at, kind],
    )
    .map_err(err)?;
    let reminder = crate::query_row_json(&conn, "SELECT * FROM reminders WHERE id = ?", [conn.last_insert_rowid()])?
        .ok_or("Напоминание не создано")?;
    Ok(json!({ "reminder": reminder }))
}

#[tauri::command]
pub fn reminder_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let found: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM reminders WHERE id = ? AND user_id = ?",
            params![id, user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found == 0 {
        return Err("Напоминание не найдено".into());
    }
    if let Some(kind) = fields.get("kind").and_then(|v| v.as_str()) {
        if !KINDS.contains(&kind) {
            return Err("Недопустимый тип напоминания".into());
        }
    }
    crate::commands::patch_update(&conn, "reminders", ALLOWED, &fields, "id", id)?;
    let reminder = crate::query_row_json(&conn, "SELECT * FROM reminders WHERE id = ?", [id])?
        .ok_or("Напоминание не найдено")?;
    Ok(json!({ "reminder": reminder }))
}

#[tauri::command]
pub fn reminder_delete(state: State<App>, id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let found: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM reminders WHERE id = ? AND user_id = ?",
            params![id, user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found == 0 {
        return Err("Напоминание не найдено".into());
    }
    conn.execute("DELETE FROM reminders WHERE id = ?1", [id]).map_err(err)?;
    Ok(json!({ "ok": true }))
}
