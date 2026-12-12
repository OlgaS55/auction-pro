//! Локальный профиль пользователя: один пользователь на компьютере,
//! схема users/user_settings сохранена (задел на второго пользователя).
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use tauri::State;

use crate::{active_user_id, err, App, CmdResult};

const DEFAULT_SETTINGS: &str =
    "{\"theme\":\"light\",\"locale\":\"ru\",\"notify_before_hours\":24}";

fn user_payload(conn: &Connection, user_id: i64) -> CmdResult<Value> {
    crate::query_row_json(
        conn,
        "SELECT id, login, email, display_name FROM users WHERE id = ?",
        params![user_id],
    )?
    .map(|mut v| {
        if v["display_name"].is_null() {
            if let Some(login) = v["login"].as_str() {
                v["display_name"] = json!(login);
            }
        }
        v
    })
    .ok_or_else(|| "Пользователь не найден".into())
}

fn settings_payload(conn: &Connection, user_id: i64) -> CmdResult<Value> {
    crate::query_row_json(
        conn,
        "SELECT theme, locale, notify_before_hours FROM user_settings WHERE user_id = ?",
        params![user_id],
    )?
    .or_else(|| serde_json::from_str(DEFAULT_SETTINGS).ok())
    .ok_or_else(|| "Не удалось прочитать настройки".into())
}

fn set_active(conn: &Connection, user_id: i64) -> CmdResult<()> {
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES ('active_user_id', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![user_id.to_string()],
    )
    .map_err(err)?;
    Ok(())
}

fn hash_password(password: &str) -> (String, String) {
    use sha2::{Digest, Sha256};
    let salt_bytes: [u8; 16] = rand::random();
    let salt = hex::encode(salt_bytes);
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(password.as_bytes());
    (salt, hex::encode(hasher.finalize()))
}

fn verify_password(password: &str, salt: &str, expected: &str) -> bool {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(password.as_bytes());
    hex::encode(hasher.finalize()) == expected
}

#[tauri::command]
pub fn profile_status(state: State<App>) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    match active_user_id(&conn) {
        Ok(id) => Ok(json!({
            "exists": true,
            "user": user_payload(&conn, id)?,
            "settings": settings_payload(&conn, id)?,
        })),
        Err(_) => {
            let exists: i64 = conn
                .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
                .map_err(err)?;
            Ok(json!({ "exists": exists > 0, "user": null, "settings": null }))
        }
    }
}

#[tauri::command]
pub fn create_profile(
    state: State<App>,
    login: String,
    display_name: Option<String>,
    password: Option<String>,
) -> CmdResult<Value> {
    let login = login.trim().to_lowercase();
    if login.len() < 3 {
        return Err("Логин должен содержать минимум 3 символа".into());
    }
    if let Some(p) = password.as_ref() {
        if !p.is_empty() && p.len() < 8 {
            return Err("Пароль должен содержать минимум 8 символов (или оставьте поле пустым)".into());
        }
    }
    let mut conn = state.conn.lock().map_err(err)?;
    let taken: i64 = conn
        .query_row("SELECT COUNT(*) FROM users WHERE login = ?", [&login], |r| r.get(0))
        .map_err(err)?;
    if taken > 0 {
        return Err("Профиль с таким логином уже существует".into());
    }
    let (salt, hash) = password
        .as_deref()
        .filter(|p| !p.is_empty())
        .map(hash_password)
        .unwrap_or_default();
    conn.execute(
        "INSERT INTO users (login, email, display_name, password_hash, password_salt)
         VALUES (?1, NULL, ?2, ?3, ?4)",
        params![login, display_name, hash, salt],
    )
    .map_err(err)?;
    let user_id = conn.last_insert_rowid();
    conn.execute("INSERT INTO user_settings (user_id) VALUES (?1)", params![user_id])
        .map_err(err)?;
    set_active(&conn, user_id)?;
    let user = user_payload(&conn, user_id)?;
    let settings = settings_payload(&conn, user_id)?;
    log::info!("Создан локальный профиль: {login}");
    Ok(json!({ "ok": true, "user": user, "settings": settings }))
}

#[tauri::command]
pub fn login(state: State<App>, login: String, password: String) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let login = login.trim().to_lowercase();
    let row = crate::query_row_json(
        &conn,
        "SELECT id, password_hash, password_salt FROM users WHERE login = ?",
        [&login],
    )?
    .ok_or("Профиль не найден")?;
    let user_id = row["id"].as_i64().ok_or("Профиль не найден")?;
    let hash = row["password_hash"].as_str().unwrap_or("");
    if !hash.is_empty() {
        let salt = row["password_salt"].as_str().unwrap_or("");
        if !verify_password(&password, salt, hash) {
            return Err("Неверный пароль".into());
        }
    }
    set_active(&conn, user_id)?;
    let user = user_payload(&conn, user_id)?;
    let settings = settings_payload(&conn, user_id)?;
    Ok(json!({ "ok": true, "user": user, "settings": settings }))
}

#[tauri::command]
pub fn get_me(state: State<App>) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let id = active_user_id(&conn)?;
    Ok(json!({
        "user": user_payload(&conn, id)?,
        "settings": settings_payload(&conn, id)?,
    }))
}

#[tauri::command]
pub fn update_settings(state: State<App>, fields: Value) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let id = active_user_id(&conn)?;
    let fields = fields.as_object().ok_or("Нет полей для обновления")?;
    const ALLOWED: &[&str] = &["theme", "locale", "notify_before_hours"];
    crate::commands::patch_update(&conn, "user_settings", ALLOWED, fields, "user_id", id)?;
    settings_payload(&conn, id)
}

/// «Выйти»: сброс активного профиля (данные остаются на компьютере).
#[tauri::command]
pub fn lock_app(state: State<App>) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    conn.execute("DELETE FROM app_meta WHERE key = 'active_user_id'", [])
        .map_err(err)?;
    Ok(json!({ "ok": true }))
}
