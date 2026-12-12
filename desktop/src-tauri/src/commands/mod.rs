//! Хелперы команд: частичное обновление полей (PATCH-семантика этапа 1),
//! проверка перечислений, нормализация URL.
use std::collections::HashSet;

use rusqlite::types::Value as RV;
use serde_json::{Map, Value};

use crate::{err, json_to_sql, now_iso, CmdResult};

pub mod auth;
pub mod documents;
pub mod links;
pub mod lots;
pub mod reminders;
pub mod system;

/// UPDATE таблицы только разрешёнными полями; updated_at обновляется автоматически.
pub fn patch_update(
    conn: &rusqlite::Connection,
    table: &str,
    allowed: &[&str],
    fields: &Map<String, Value>,
    where_col: &str,
    where_val: i64,
) -> CmdResult<usize> {
    let mut sets: Vec<String> = Vec::new();
    let mut params: Vec<RV> = Vec::new();
    for k in allowed {
        if let Some(v) = fields.get(*k) {
            sets.push(format!("{k} = ?"));
            params.push(json_to_sql(v));
        }
    }
    if sets.is_empty() {
        return Err("Нет полей для обновления".into());
    }
    sets.push("updated_at = ?".into());
    params.push(RV::Text(now_iso()));
    params.push(RV::Integer(where_val));
    let sql = format!("UPDATE {table} SET {} WHERE {where_col} = ?", sets.join(", "));
    conn.execute(&sql, rusqlite::params_from_iter(params.iter()))
        .map_err(err)
}

/// Вставка-обновление дочерней записи карточки (lot_properties / valuations / notes).
/// Возвращает SQL-значения колонок и выполняет upsert по lot_id.
pub fn upsert_child(
    conn: &rusqlite::Connection,
    table: &str,
    lot_id: i64,
    values: Vec<(&str, RV)>,
) -> CmdResult<()> {
    let mut cols = vec!["lot_id".to_string()];
    let mut placeholders = vec!["?".to_string()];
    let mut params: Vec<RV> = vec![RV::Integer(lot_id)];
    for (c, v) in values {
        cols.push(c.to_string());
        placeholders.push("?".to_string());
        params.push(v);
    }
    let updates: Vec<String> = cols
        .iter()
        .filter(|c| c.as_str() != "lot_id")
        .map(|c| format!("{c} = excluded.{c}"))
        .collect();
    let sql = format!(
        "INSERT INTO {table} ({}) VALUES ({}) ON CONFLICT(lot_id) DO UPDATE SET {}",
        cols.join(", "),
        placeholders.join(", "),
        updates.join(", ")
    );
    conn.execute(&sql, rusqlite::params_from_iter(params.iter()))
        .map_err(err)?;
    Ok(())
}

/// Проверка значения из перечисления (этапы/статусы/причины — как в этапе 1).
pub fn ensure_one_of(value: &str, set: &[&str], label: &str) -> CmdResult<()> {
    if set.contains(&value) {
        Ok(())
    } else {
        Err(format!("Недопустимое значение {label}: {value}"))
    }
}

/// 'www...' → 'https://www...', пустая строка → NULL (очистка).
pub fn normalize_url(url: Option<&Value>) -> CmdResult<Option<String>> {
    let v = match url {
        None => return Ok(None),
        Some(Value::Null) => return Ok(None),
        Some(Value::String(s)) => s.trim().to_string(),
        Some(other) => other.to_string(),
    };
    if v.is_empty() {
        return Ok(None);
    }
    let out = if v.to_lowercase().starts_with("http://") || v.to_lowercase().starts_with("https://") {
        v
    } else {
        format!("https://{}", v.trim_start_matches('/'))
    };
    if out.len() > 2048 {
        return Err("Слишком длинный URL".into());
    }
    Ok(Some(out))
}

/// Извлечение строкового поля из JSON-объекта.
pub fn get_str<'a>(fields: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    fields.get(key).and_then(|v| v.as_str())
}

/// Собранное множество разрешённых полей (для фильтрации patch-объектов).
pub fn allowed_set(allowed: &[&str]) -> HashSet<String> {
    allowed.iter().map(|s| s.to_string()).collect()
}
