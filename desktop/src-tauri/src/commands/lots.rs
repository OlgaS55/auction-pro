//! Лоты: карточки, характеристики, оценка, примечания, торги, аналоги,
//! избранное и архив. Логика повторяет routers/lots.py этапа 1.
use rusqlite::{params, types::Value as RV};
use serde_json::{json, Map, Value};
use tauri::State;

use crate::{active_user_id, err, lot_checked, now_iso, App, CmdResult};

const LOTS_FIELDS: &[&str] = &[
    "title", "lot_number", "tender_number", "organizer", "platform", "source_url",
    "description", "property_type", "processing_status",
];
const PROPS_FIELDS: &[&str] = &[
    "land_category", "vri", "cadastral_number", "area", "area_unit", "address",
    "region", "district", "locality", "latitude", "longitude",
    "cadastral_value", "encumbrances",
];
const VALUATION_FIELDS: &[&str] = &[
    "market_value", "price_per_sotka", "price_per_hectare",
    "analog_avg", "analog_min", "analog_max", "valued_at", "comment",
];
const AUCTION_FIELDS: &[&str] = &[
    "start_date", "deadline_date", "auction_date", "auction_time", "start_price",
    "bid_step", "deposit", "stage", "status", "platform_url",
];
const ANALOG_FIELDS: &[&str] = &[
    "title", "listing_url", "area", "area_unit", "price", "price_per_sotka",
    "location", "land_category", "vri", "comment", "checked_at",
];

const AUCTION_STAGES: &[&str] =
    &["primary", "repeated", "public_offer", "completed", "cancelled"];
const AUCTION_STATUSES: &[&str] = &["planned", "active", "finished", "cancelled"];
const ARCHIVE_REASONS: &[&str] = &["sold", "not_interesting", "cancelled", "finished"];

fn fields_map(fields: Value) -> CmdResult<Map<String, Value>> {
    fields.as_object().cloned().ok_or_else(|| "Ожидается объект с полями".to_string())
}

/// Полная карточка лота (та же структура ответа, что и в серверной версии).
pub fn lot_full_payload(conn: &rusqlite::Connection, lot_id: i64) -> CmdResult<Value> {
    let lot = crate::query_row_json(conn, "SELECT * FROM lots WHERE id = ?", [lot_id])?
        .ok_or("Лот не найден")?;
    let properties = crate::query_row_json(conn, "SELECT * FROM lot_properties WHERE lot_id = ?", [lot_id])?
        .unwrap_or(Value::Null);
    let valuation = crate::query_row_json(conn, "SELECT * FROM valuations WHERE lot_id = ?", [lot_id])?
        .unwrap_or(Value::Null);
    let notes = crate::query_row_json(conn, "SELECT body FROM notes WHERE lot_id = ?", [lot_id])?
        .and_then(|v| v["body"].as_str().map(|s| json!(s)))
        .unwrap_or(json!(""));
    let auctions = crate::query_rows(
        conn,
        "SELECT * FROM auctions WHERE lot_id = ? ORDER BY is_current DESC, id DESC",
        [lot_id],
    )?;
    let analogs = crate::query_rows(conn, "SELECT * FROM analogs WHERE lot_id = ? ORDER BY id DESC", [lot_id])?;
    let external_links =
        crate::query_rows(conn, "SELECT * FROM external_links WHERE lot_id = ? ORDER BY id", [lot_id])?;
    let additional_links = crate::query_rows(
        conn,
        "SELECT id, lot_id, position, title, url, comment, created_at, updated_at
         FROM additional_links WHERE lot_id = ? ORDER BY position",
        [lot_id],
    )?;
    let documents = crate::query_rows(
        conn,
        "SELECT id, lot_id, category, original_name, mime_type, size_bytes, sha256, uploaded_at
         FROM documents WHERE lot_id = ? AND is_deleted = 0 ORDER BY uploaded_at DESC, id DESC",
        [lot_id],
    )?;
    let is_favorite: bool = conn
        .query_row("SELECT EXISTS(SELECT 1 FROM favorites WHERE lot_id = ?1)", [lot_id], |r| {
            r.get::<_, i64>(0)
        })
        .map(|v| v > 0)
        .map_err(err)?;
    let archive = crate::query_row_json(conn, "SELECT * FROM archive WHERE lot_id = ?", [lot_id])?;

    let start_price = auctions
        .iter()
        .find(|a| a["is_current"].as_i64() == Some(1))
        .and_then(|a| a["start_price"].as_f64());
    let market_value = valuation["market_value"].as_f64();
    let potential_gain = match (start_price, market_value) {
        (Some(sp), Some(mv)) => json!(((mv - sp) * 100.0).round() / 100.0),
        _ => Value::Null,
    };

    Ok(json!({
        "lot": lot,
        "properties": properties,
        "valuation": valuation,
        "notes": notes,
        "auctions": auctions,
        "analogs": analogs,
        "external_links": external_links,
        "additional_links": additional_links,
        "documents": documents,
        "is_favorite": is_favorite,
        "archive": archive,
        "potential_gain": potential_gain,
    }))
}

fn auction_event(
    conn: &rusqlite::Connection,
    lot_id: i64,
    auction_id: Option<i64>,
    event_type: &str,
    old_value: Option<Value>,
    new_value: Option<Value>,
    comment: Option<&str>,
) -> CmdResult<()> {
    conn.execute(
        "INSERT INTO auction_history (lot_id, auction_id, event_type, old_value, new_value, comment)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            lot_id,
            auction_id,
            event_type,
            old_value.map(|v| v.to_string()),
            new_value.map(|v| v.to_string()),
            comment
        ],
    )
    .map_err(err)?;
    Ok(())
}

fn calc_price_per_sotka(price: Option<f64>, area: Option<f64>, unit: Option<&str>) -> Option<f64> {
    let area = area?;
    if area <= 0.0 {
        return None;
    }
    let price = price?;
    let raw = if unit == Some("га") {
        price / (area * 100.0)
    } else {
        price / area
    };
    Some((raw * 100.0).round() / 100.0)
}

// ── Команды ────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn lots_list(state: State<App>, status: String, q: String) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;

    let mut where_clause = "l.user_id = ?".to_string();
    let mut params_vec: Vec<RV> = vec![RV::Integer(user_id)];
    if status != "all" {
        where_clause.push_str(" AND l.status = ?");
        params_vec.push(RV::Text(status));
    }
    let q_trim = q.trim().to_string();
    if !q_trim.is_empty() {
        where_clause.push_str(
            " AND (l.title LIKE ? OR l.lot_number LIKE ? OR l.tender_number LIKE ?
             OR l.organizer LIKE ? OR p.cadastral_number LIKE ? OR p.region LIKE ? OR p.address LIKE ?)",
        );
        for _ in 0..7 {
            params_vec.push(RV::Text(format!("%{q_trim}%")));
        }
    }

    let sql = format!(
        "SELECT l.id, l.title, l.lot_number, l.tender_number, l.organizer, l.platform,
         l.processing_status, l.status, l.created_at, l.updated_at,
         p.region, p.district, p.locality, p.cadastral_number, p.area, p.area_unit,
         p.land_category, p.latitude, p.longitude,
         v.market_value,
         a.start_price, a.auction_date, a.deadline_date, a.stage AS auction_stage,
         a.status AS auction_status, a.start_date,
         (SELECT COUNT(*) FROM analogs al WHERE al.lot_id = l.id) AS analogs_count,
         (SELECT COUNT(*) FROM documents d WHERE d.lot_id = l.id AND d.is_deleted = 0) AS documents_count,
         EXISTS(SELECT 1 FROM favorites f WHERE f.user_id = l.user_id AND f.lot_id = l.id) AS is_favorite,
         ar.reason AS archive_reason
         FROM lots l
         LEFT JOIN lot_properties p ON p.lot_id = l.id
         LEFT JOIN valuations v ON v.lot_id = l.id
         LEFT JOIN auctions a ON a.lot_id = l.id AND a.is_current = 1
         LEFT JOIN archive ar ON ar.lot_id = l.id
         WHERE {where_clause}
         ORDER BY l.updated_at DESC, l.id DESC"
    );
    let mut lots = crate::query_rows(&conn, &sql, rusqlite::params_from_iter(params_vec))?;
    for lot in lots.iter_mut() {
        let (sp, mv) = (lot["start_price"].as_f64(), lot["market_value"].as_f64());
        lot["potential_gain"] = match (sp, mv) {
            (Some(s), Some(m)) => json!(((m - s) * 100.0).round() / 100.0),
            _ => Value::Null,
        };
    }
    let total = lots.len();
    Ok(json!({ "lots": lots, "total": total }))
}

#[tauri::command]
pub fn lot_create(state: State<App>, title: String) -> CmdResult<Value> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("Укажите название объекта".into());
    }
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    conn.execute(
        "INSERT INTO lots (user_id, title, lot_number, tender_number, organizer, platform,
         source_url, description, property_type, processing_status)
         VALUES (?1, ?2, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'new')",
        params![user_id, title],
    )
    .map_err(err)?;
    let lot_id = conn.last_insert_rowid();

    // Стандартные дочерние записи: характеристики, оценка, примечания,
    // актуальные торги и РОВНО ТРИ дополнительных ссылки (§4.8).
    crate::commands::upsert_child(&conn, "lot_properties", lot_id, vec![])?;
    crate::commands::upsert_child(&conn, "valuations", lot_id, vec![])?;
    crate::commands::upsert_child(&conn, "notes", lot_id, vec![("body", RV::Text(String::new()))])?;
    conn.execute(
        "INSERT INTO auctions (lot_id, stage, status) VALUES (?1, 'primary', 'planned')",
        [lot_id],
    )
    .map_err(err)?;
    for position in 1..=3 {
        conn.execute(
            "INSERT OR IGNORE INTO additional_links (lot_id, position) VALUES (?1, ?2)",
            params![lot_id, position],
        )
        .map_err(err)?;
    }
    lot_full_payload(&conn, lot_id)
}

#[tauri::command]
pub fn lot_get(state: State<App>, id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;
    lot_full_payload(&conn, id)
}

#[tauri::command]
pub fn lot_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;
    crate::commands::patch_update(&conn, "lots", LOTS_FIELDS, &fields, "id", id)?;
    lot_full_payload(&conn, id)
}

#[tauri::command]
pub fn properties_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;

    let mut values: Vec<(&str, RV)> = Vec::new();
    for k in PROPS_FIELDS {
        if let Some(v) = fields.get(*k) {
            values.push((k, crate::json_to_sql(v)));
        }
    }
    if let Some(extra) = fields.get("extra") {
        values.push((
            "extra_json",
            RV::Text(serde_json::to_string(extra).unwrap_or_else(|_| "{}".into())),
        ));
    }
    values.push(("updated_at", RV::Text(now_iso())));
    crate::commands::upsert_child(&conn, "lot_properties", id, values)?;
    conn.execute("UPDATE lots SET updated_at = ?1 WHERE id = ?2", params![now_iso(), id])
        .map_err(err)?;
    let properties = crate::query_row_json(&conn, "SELECT * FROM lot_properties WHERE lot_id = ?", [id])?;
    Ok(json!({ "properties": properties }))
}

#[tauri::command]
pub fn valuation_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;
    let mut values: Vec<(&str, RV)> = Vec::new();
    for k in VALUATION_FIELDS {
        if let Some(v) = fields.get(*k) {
            values.push((k, crate::json_to_sql(v)));
        }
    }
    values.push(("updated_at", RV::Text(now_iso())));
    crate::commands::upsert_child(&conn, "valuations", id, values)?;
    conn.execute("UPDATE lots SET updated_at = ?1 WHERE id = ?2", params![now_iso(), id])
        .map_err(err)?;
    let valuation = crate::query_row_json(&conn, "SELECT * FROM valuations WHERE lot_id = ?", [id])?;
    Ok(json!({ "valuation": valuation }))
}

#[tauri::command]
pub fn valuation_recalc(state: State<App>, id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;

    let stats = crate::query_row_json(
        &conn,
        "SELECT COUNT(*) AS n, AVG(price) AS avg_price, MIN(price) AS min_price,
         MAX(price) AS max_price FROM analogs WHERE lot_id = ?",
        [id],
    )?
    .ok_or("Нет данных")?;
    let props = crate::query_row_json(&conn, "SELECT area, area_unit FROM lot_properties WHERE lot_id = ?", [id])?;
    let valuation = crate::query_row_json(&conn, "SELECT market_value FROM valuations WHERE lot_id = ?", [id])?;

    let mut values: Vec<(&str, RV)> = Vec::new();
    if stats["n"].as_i64().unwrap_or(0) > 0 {
        let avg = (stats["avg_price"].as_f64().unwrap_or(0.0) * 100.0).round() / 100.0;
        values.push(("analog_avg", RV::Real(avg)));
        values.push(("analog_min", crate::json_to_sql(&stats["min_price"])));
        values.push(("analog_max", crate::json_to_sql(&stats["max_price"])));
    }
    let market_value = valuation
        .as_ref()
        .and_then(|v| v["market_value"].as_f64());
    let area = props.as_ref().and_then(|p| p["area"].as_f64());
    let unit = props.as_ref().and_then(|p| p["area_unit"].as_str()).unwrap_or("га");
    if let (Some(mv), Some(a)) = (market_value, area) {
        if a > 0.0 {
            let (per_sotka, per_hectare) = if unit == "сот" {
                (mv / a, mv / a * 100.0)
            } else {
                (mv / (a * 100.0), mv / a)
            };
            values.push(("price_per_sotka", RV::Real((per_sotka * 100.0).round() / 100.0)));
            values.push(("price_per_hectare", RV::Real((per_hectare * 100.0).round() / 100.0)));
        }
    }
    if !values.is_empty() {
        values.push((
            "valued_at",
            RV::Text(chrono::Utc::now().format("%Y-%m-%d").to_string()),
        ));
        values.push(("updated_at", RV::Text(now_iso())));
        crate::commands::upsert_child(&conn, "valuations", id, values)?;
    }
    let valuation = crate::query_row_json(&conn, "SELECT * FROM valuations WHERE lot_id = ?", [id])?;
    Ok(json!({ "valuation": valuation }))
}

#[tauri::command]
pub fn notes_put(state: State<App>, id: i64, body: String) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;
    crate::commands::upsert_child(
        &conn,
        "notes",
        id,
        vec![("body", RV::Text(body)), ("updated_at", RV::Text(now_iso()))],
    )?;
    conn.execute("UPDATE lots SET updated_at = ?1 WHERE id = ?2", params![now_iso(), id])
        .map_err(err)?;
    Ok(json!({ "ok": true, "updated_at": now_iso() }))
}

#[tauri::command]
pub fn auction_create(state: State<App>, lot_id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;

    let stage = fields.get("stage").and_then(|v| v.as_str()).unwrap_or("primary");
    let status = fields.get("status").and_then(|v| v.as_str()).unwrap_or("planned");
    crate::commands::ensure_one_of(stage, AUCTION_STAGES, "этапа торгов")?;
    crate::commands::ensure_one_of(status, AUCTION_STATUSES, "статуса торгов")?;

    conn.execute("UPDATE auctions SET is_current = 0 WHERE lot_id = ?1", [lot_id])
        .map_err(err)?;
    conn.execute(
        "INSERT INTO auctions (lot_id, start_date, deadline_date, auction_date, auction_time,
         start_price, bid_step, deposit, stage, status, platform_url)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
        params![
            lot_id,
            fields.get("start_date").map(crate::json_to_sql),
            fields.get("deadline_date").map(crate::json_to_sql),
            fields.get("auction_date").map(crate::json_to_sql),
            fields.get("auction_time").map(crate::json_to_sql),
            fields.get("start_price").map(crate::json_to_sql),
            fields.get("bid_step").map(crate::json_to_sql),
            fields.get("deposit").map(crate::json_to_sql),
            stage,
            status,
            fields.get("platform_url").map(crate::json_to_sql),
        ],
    )
    .map_err(err)?;
    let auction_id = conn.last_insert_rowid();
    auction_event(&conn, lot_id, Some(auction_id), "created", None, Some(fields.into()), Some("Добавлены новые торги"))?;
    lot_full_payload(&conn, lot_id)
}

#[tauri::command]
pub fn auction_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let auction = crate::query_row_json(
        &conn,
        "SELECT a.* FROM auctions a JOIN lots l ON l.id = a.lot_id WHERE a.id = ? AND l.user_id = ?",
        [id, user_id],
    )?
    .ok_or("Торги не найдены")?;
    let lot_id = auction["lot_id"].as_i64().ok_or("Торги не найдены")?;

    if let Some(stage) = fields.get("stage").and_then(|v| v.as_str()) {
        crate::commands::ensure_one_of(stage, AUCTION_STAGES, "этапа торгов")?;
    }
    if let Some(status) = fields.get("status").and_then(|v| v.as_str()) {
        crate::commands::ensure_one_of(status, AUCTION_STATUSES, "статуса торгов")?;
    }

    let old: Map<String, Value> = fields
        .keys()
        .filter_map(|k| auction.get(k).map(|v| (k.clone(), v.clone())))
        .collect();

    crate::commands::patch_update(&conn, "auctions", AUCTION_FIELDS, &fields, "id", id)?;

    let event = if fields.contains_key("stage") {
        "stage_changed"
    } else if fields.contains_key("status") {
        "status_changed"
    } else {
        "updated"
    };
    auction_event(
        &conn,
        lot_id,
        Some(id),
        event,
        Some(Value::Object(old)),
        Some(Value::Object(fields)),
        None,
    )?;
    conn.execute("UPDATE lots SET updated_at = ?1 WHERE id = ?2", params![now_iso(), lot_id])
        .map_err(err)?;
    let updated = crate::query_row_json(&conn, "SELECT * FROM auctions WHERE id = ?", [id])?;
    Ok(json!({ "auction": updated }))
}

#[tauri::command]
pub fn auction_history(state: State<App>, lot_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    let history = crate::query_rows(
        &conn,
        "SELECT * FROM auction_history WHERE lot_id = ? ORDER BY id DESC",
        [lot_id],
    )?;
    Ok(json!({ "history": history }))
}

#[tauri::command]
pub fn analog_create(state: State<App>, lot_id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;

    let price = fields.get("price").and_then(|v| v.as_f64());
    let area = fields.get("area").and_then(|v| v.as_f64());
    let unit = fields.get("area_unit").and_then(|v| v.as_str());
    let pps = fields
        .get("price_per_sotka")
        .and_then(|v| v.as_f64())
        .or_else(|| calc_price_per_sotka(price, area, unit));

    conn.execute(
        "INSERT INTO analogs (lot_id, title, listing_url, area, area_unit, price, price_per_sotka,
         location, land_category, vri, comment, checked_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        params![
            lot_id,
            fields.get("title").map(crate::json_to_sql),
            fields.get("listing_url").map(crate::json_to_sql),
            area,
            unit.unwrap_or("сот"),
            price,
            pps,
            fields.get("location").map(crate::json_to_sql),
            fields.get("land_category").map(crate::json_to_sql),
            fields.get("vri").map(crate::json_to_sql),
            fields.get("comment").map(crate::json_to_sql),
            fields.get("checked_at").map(crate::json_to_sql),
        ],
    )
    .map_err(err)?;
    let analog = crate::query_row_json(&conn, "SELECT * FROM analogs WHERE id = ?", [conn.last_insert_rowid()])?;
    Ok(json!({ "analog": analog }))
}

#[tauri::command]
pub fn analog_patch(state: State<App>, id: i64, fields: Value) -> CmdResult<Value> {
    let fields = fields_map(fields)?;
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let analog = crate::query_row_json(
        &conn,
        "SELECT a.* FROM analogs a JOIN lots l ON l.id = a.lot_id WHERE a.id = ? AND l.user_id = ?",
        [id, user_id],
    )?
    .ok_or("Аналог не найден")?;

    let mut fields = fields;
    let price_changed = fields.contains_key("price") || fields.contains_key("area") || fields.contains_key("area_unit");
    if price_changed && fields.get("price_per_sotka").and_then(|v| v.as_f64()).is_none() {
        let price = fields
            .get("price")
            .and_then(|v| v.as_f64())
            .or_else(|| analog["price"].as_f64());
        let area = fields
            .get("area")
            .and_then(|v| v.as_f64())
            .or_else(|| analog["area"].as_f64());
        let unit = fields
            .get("area_unit")
            .and_then(|v| v.as_str())
            .or_else(|| analog["area_unit"].as_str());
        if let Some(p) = calc_price_per_sotka(price, area, unit) {
            fields.insert("price_per_sotka".into(), json!(p));
        }
    }

    crate::commands::patch_update(&conn, "analogs", ANALOG_FIELDS, &fields, "id", id)?;
    let updated = crate::query_row_json(&conn, "SELECT * FROM analogs WHERE id = ?", [id])?;
    Ok(json!({ "analog": updated }))
}

#[tauri::command]
pub fn analog_delete(state: State<App>, id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    let found: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM analogs a JOIN lots l ON l.id = a.lot_id
             WHERE a.id = ? AND l.user_id = ?",
            [id, user_id],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found == 0 {
        return Err("Аналог не найден".into());
    }
    conn.execute("DELETE FROM analogs WHERE id = ?1", [id]).map_err(err)?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub fn favorite_set(state: State<App>, lot_id: i64, value: bool) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    if value {
        conn.execute(
            "INSERT OR IGNORE INTO favorites (user_id, lot_id) VALUES (?1, ?2)",
            params![user_id, lot_id],
        )
        .map_err(err)?;
    } else {
        conn.execute(
            "DELETE FROM favorites WHERE user_id = ?1 AND lot_id = ?2",
            params![user_id, lot_id],
        )
        .map_err(err)?;
    }
    Ok(json!({ "ok": true, "is_favorite": value }))
}

#[tauri::command]
pub fn lot_archive(state: State<App>, lot_id: i64, reason: String) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    crate::commands::ensure_one_of(&reason, ARCHIVE_REASONS, "причины архивирования")?;
    conn.execute(
        "UPDATE lots SET status = 'archived', updated_at = ?1 WHERE id = ?2",
        params![now_iso(), lot_id],
    )
    .map_err(err)?;
    conn.execute(
        "INSERT INTO archive (lot_id, reason, archived_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(lot_id) DO UPDATE SET reason = excluded.reason, archived_at = excluded.archived_at",
        params![lot_id, reason, now_iso()],
    )
    .map_err(err)?;
    lot_full_payload(&conn, lot_id)
}

#[tauri::command]
pub fn lot_restore(state: State<App>, lot_id: i64) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, lot_id, user_id)?;
    conn.execute(
        "UPDATE lots SET status = 'active', updated_at = ?1 WHERE id = ?2",
        params![now_iso(), lot_id],
    )
    .map_err(err)?;
    conn.execute("DELETE FROM archive WHERE lot_id = ?1", [lot_id]).map_err(err)?;
    lot_full_payload(&conn, lot_id)
}

#[tauri::command]
pub fn lot_delete(state: State<App>, id: i64, confirm: String) -> CmdResult<Value> {
    let conn = state.conn.lock().map_err(err)?;
    let user_id = active_user_id(&conn)?;
    lot_checked(&conn, id, user_id)?;
    if confirm != "DELETE" {
        return Err("Требуется явное подтверждение удаления".into());
    }
    conn.execute("DELETE FROM lots WHERE id = ?1", [id]).map_err(err)?;
    // Файлы лота удаляются из всех подкаталогов files/ (documents, photos, attachments).
    let files_dir = state.paths.files_dir.clone();
    for sub in ["documents", "photos", "attachments"] {
        let dir = files_dir.join(sub).join(id.to_string());
        if dir.exists() {
            std::fs::remove_dir_all(&dir).map_err(err)?;
        }
    }
    Ok(json!({ "ok": true }))
}
