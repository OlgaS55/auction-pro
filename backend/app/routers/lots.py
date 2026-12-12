"""Лоты: CRUD карточек, характеристики, оценка, примечания, торги, аналоги,
избранное и архив. Каждый PATCH поддерживает частичное обновление (автосохранение)."""
import json
import shutil
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .. import config
from ..database import get_db
from ..deps import get_current_user, get_lot_checked
from ..config import UPLOAD_DIR

router = APIRouter(prefix="/api", tags=["lots"])

LOTS_FIELDS = {
    "title", "lot_number", "tender_number", "organizer", "platform",
    "source_url", "description", "property_type", "processing_status",
}
PROPS_FIELDS = {
    "land_category", "vri", "cadastral_number", "area", "area_unit", "address",
    "region", "district", "locality", "latitude", "longitude",
    "cadastral_value", "encumbrances",
}
VALUATION_FIELDS = {
    "market_value", "price_per_sotka", "price_per_hectare",
    "analog_avg", "analog_min", "analog_max", "valued_at", "comment",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


# ── Pydantic-модели ──────────────────────────────────────────────────────

class LotIn(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    lot_number: str | None = Field(default=None, max_length=128)
    tender_number: str | None = Field(default=None, max_length=128)
    organizer: str | None = Field(default=None, max_length=256)
    platform: str | None = Field(default=None, max_length=128)
    source_url: str | None = Field(default=None, max_length=1024)
    description: str | None = None
    property_type: str | None = Field(default=None, max_length=64)
    processing_status: str | None = Field(default=None, max_length=32)


class LotPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    lot_number: str | None = Field(default=None, max_length=128)
    tender_number: str | None = Field(default=None, max_length=128)
    organizer: str | None = Field(default=None, max_length=256)
    platform: str | None = Field(default=None, max_length=128)
    source_url: str | None = Field(default=None, max_length=1024)
    description: str | None = None
    property_type: str | None = Field(default=None, max_length=64)
    processing_status: str | None = Field(default=None, max_length=32)


class PropertiesPatch(BaseModel):
    land_category: str | None = Field(default=None, max_length=128)
    vri: str | None = Field(default=None, max_length=256)
    cadastral_number: str | None = Field(default=None, max_length=64)
    area: float | None = None
    area_unit: str | None = Field(default=None, max_length=16)
    address: str | None = Field(default=None, max_length=512)
    region: str | None = Field(default=None, max_length=128)
    district: str | None = Field(default=None, max_length=128)
    locality: str | None = Field(default=None, max_length=128)
    latitude: float | None = None
    longitude: float | None = None
    cadastral_value: float | None = None
    encumbrances: str | None = None
    extra: dict | None = None  # дополнительные характеристики (JSON)


class ValuationPatch(BaseModel):
    market_value: float | None = None
    price_per_sotka: float | None = None
    price_per_hectare: float | None = None
    analog_avg: float | None = None
    analog_min: float | None = None
    analog_max: float | None = None
    valued_at: str | None = Field(default=None, max_length=10)
    comment: str | None = None


class NotesPut(BaseModel):
    body: str = Field(default="", max_length=100_000)


class AuctionIn(BaseModel):
    start_date: str | None = Field(default=None, max_length=10)
    deadline_date: str | None = Field(default=None, max_length=10)
    auction_date: str | None = Field(default=None, max_length=10)
    auction_time: str | None = Field(default=None, max_length=5)
    start_price: float | None = None
    bid_step: float | None = None
    deposit: float | None = None
    stage: str = "primary"
    status: str = "planned"
    platform_url: str | None = Field(default=None, max_length=1024)


class AnalogIn(BaseModel):
    title: str | None = Field(default=None, max_length=256)
    listing_url: str | None = Field(default=None, max_length=1024)
    area: float | None = None
    area_unit: str | None = Field(default="сот", max_length=16)
    price: float | None = None
    price_per_sotka: float | None = None
    location: str | None = Field(default=None, max_length=256)
    land_category: str | None = Field(default=None, max_length=128)
    vri: str | None = Field(default=None, max_length=256)
    comment: str | None = None
    checked_at: str | None = Field(default=None, max_length=10)


class ArchiveIn(BaseModel):
    reason: str = "not_interesting"


# ── Сборка полной карточки ───────────────────────────────────────────────

def _row_dict(row) -> dict:
    return dict(row) if row is not None else None


def lot_full_payload(db, lot_id: int) -> dict:
    lot = db.execute("SELECT * FROM lots WHERE id = ?", (lot_id,)).fetchone()
    if lot is None:
        raise HTTPException(status_code=404, detail="Лот не найден")
    props = db.execute("SELECT * FROM lot_properties WHERE lot_id = ?", (lot_id,)).fetchone()
    valuation = db.execute("SELECT * FROM valuations WHERE lot_id = ?", (lot_id,)).fetchone()
    note = db.execute("SELECT * FROM notes WHERE lot_id = ?", (lot_id,)).fetchone()
    auctions = db.execute(
        "SELECT * FROM auctions WHERE lot_id = ? ORDER BY is_current DESC, id DESC", (lot_id,)
    ).fetchall()
    analogs = db.execute(
        "SELECT * FROM analogs WHERE lot_id = ? ORDER BY id DESC", (lot_id,)
    ).fetchall()
    external = db.execute(
        "SELECT * FROM external_links WHERE lot_id = ? ORDER BY id", (lot_id,)
    ).fetchall()
    additional = db.execute(
        "SELECT id, lot_id, position, title, url, comment, created_at, updated_at"
        " FROM additional_links WHERE lot_id = ? ORDER BY position", (lot_id,)
    ).fetchall()
    documents = db.execute(
        "SELECT id, lot_id, category, original_name, mime_type, size_bytes, sha256,"
        " uploaded_at, is_deleted FROM documents WHERE lot_id = ? AND is_deleted = 0"
        " ORDER BY uploaded_at DESC, id DESC", (lot_id,)
    ).fetchall()
    favorite = db.execute(
        "SELECT 1 FROM favorites WHERE lot_id = ?", (lot_id,)
    ).fetchone()
    archived = db.execute("SELECT * FROM archive WHERE lot_id = ?", (lot_id,)).fetchone()

    start_price = next((a["start_price"] for a in auctions if a["is_current"]), None)
    market_value = valuation["market_value"] if valuation else None
    potential_gain = (
        round(market_value - start_price, 2)
        if start_price is not None and market_value is not None else None
    )

    return {
        "lot": _row_dict(lot),
        "properties": _row_dict(props) or {},
        "valuation": _row_dict(valuation) or {},
        "notes": note["body"] if note else "",
        "auctions": [_row_dict(a) for a in auctions],
        "analogs": [_row_dict(a) for a in analogs],
        "external_links": [_row_dict(l) for l in external],
        "additional_links": [_row_dict(l) for l in additional],
        "documents": [_row_dict(d) for d in documents],
        "is_favorite": bool(favorite),
        "archive": _row_dict(archived),
        "potential_gain": potential_gain,
    }


def _upsert(db, table: str, lot_id: int, fields: dict):
    if table == "lot_properties":
        cols = set(PROPS_FIELDS) | {"extra_json"}
        values = {k: v for k, v in fields.items() if k in cols}
        if "extra" in fields and fields["extra"] is not None:
            values["extra_json"] = json.dumps(fields["extra"], ensure_ascii=False)
        values.pop("extra", None)
        values["lot_id"] = lot_id
        values["updated_at"] = now_iso()
    elif table == "valuations":
        values = {k: v for k, v in fields.items() if k in VALUATION_FIELDS}
        values["lot_id"] = lot_id
        values["updated_at"] = now_iso()
    elif table == "notes":
        values = {"body": fields.get("body", ""), "updated_at": now_iso(), "lot_id": lot_id}
    else:
        raise ValueError(table)

    names = list(values.keys())
    updates = ", ".join(f"{n} = excluded.{n}" for n in names if n != "lot_id")
    placeholders = ", ".join(["?"] * len(names))
    db.execute(
        f"INSERT INTO {table} ({', '.join(names)}) VALUES ({placeholders})"
        f" ON CONFLICT(lot_id) DO UPDATE SET {updates}",
        [values[n] for n in names],
    )


# ── Маршруты ─────────────────────────────────────────────────────────────

@router.get("/lots")
def list_lots(
    status: str = Query(default="active", pattern="^(active|archived|all)$"),
    q: str = Query(default="", max_length=256),
    user=Depends(get_current_user),
    db=Depends(get_db),
):
    where = ["l.user_id = ?"]
    params: list = [user["id"]]
    if status != "all":
        where.append("l.status = ?")
        params.append(status)
    if q.strip():
        like = f"%{q.strip()}%"
        where.append(
            "(l.title LIKE ? OR l.lot_number LIKE ? OR l.tender_number LIKE ?"
            " OR l.organizer LIKE ? OR p.cadastral_number LIKE ? OR p.region LIKE ?"
            " OR p.address LIKE ?)"
        )
        params += [like] * 7
    rows = db.execute(
        "SELECT l.id, l.title, l.lot_number, l.tender_number, l.organizer, l.platform,"
        " l.processing_status, l.status, l.created_at, l.updated_at,"
        " p.region, p.district, p.locality, p.cadastral_number, p.area, p.area_unit,"
        " p.land_category, p.latitude, p.longitude,"
        " v.market_value,"
        " a.start_price, a.auction_date, a.deadline_date, a.stage AS auction_stage,"
        " a.status AS auction_status,"
        " (SELECT COUNT(*) FROM analogs al WHERE al.lot_id = l.id) AS analogs_count,"
        " (SELECT COUNT(*) FROM documents d WHERE d.lot_id = l.id AND d.is_deleted = 0)"
        "   AS documents_count,"
        " EXISTS(SELECT 1 FROM favorites f WHERE f.user_id = l.user_id AND f.lot_id = l.id)"
        "   AS is_favorite,"
        " ar.reason AS archive_reason"
        " FROM lots l"
        " LEFT JOIN lot_properties p ON p.lot_id = l.id"
        " LEFT JOIN valuations v ON v.lot_id = l.id"
        " LEFT JOIN auctions a ON a.lot_id = l.id AND a.is_current = 1"
        " LEFT JOIN archive ar ON ar.lot_id = l.id"
        " WHERE " + " AND ".join(where) +
        " ORDER BY l.updated_at DESC, l.id DESC",
        params,
    ).fetchall()
    lots = []
    for r in rows:
        d = dict(r)
        sp, mv = d.get("start_price"), d.get("market_value")
        d["potential_gain"] = (
            round(mv - sp, 2) if sp is not None and mv is not None else None
        )
        lots.append(d)
    return {"lots": lots, "total": len(lots)}


@router.post("/lots")
def create_lot(data: LotIn, user=Depends(get_current_user), db=Depends(get_db)):
    cur = db.execute(
        "INSERT INTO lots (user_id, title, lot_number, tender_number, organizer,"
        " platform, source_url, description, property_type, processing_status)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            user["id"], data.title.strip(), data.lot_number, data.tender_number,
            data.organizer, data.platform, data.source_url, data.description,
            data.property_type,
            data.processing_status or "new",
        ),
    )
    lot_id = cur.lastrowid
    # Стандартные дочерние записи карточки: характеристики, оценка,
    # примечания, актуальные торги и РОВНО ТРИ дополнительных ссылки (§4.8).
    _upsert(db, "lot_properties", lot_id, {})
    _upsert(db, "valuations", lot_id, {})
    _upsert(db, "notes", lot_id, {"body": ""})
    db.execute(
        "INSERT INTO auctions (lot_id, stage, status) VALUES (?, 'primary', 'planned')",
        (lot_id,),
    )
    for position in (1, 2, 3):
        db.execute(
            "INSERT INTO additional_links (lot_id, position) VALUES (?, ?)",
            (lot_id, position),
        )
    return lot_full_payload(db, lot_id)


@router.get("/lots/{lot_id}")
def get_lot(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    return lot_full_payload(db, lot_id)


@router.patch("/lots/{lot_id}")
def patch_lot(lot_id: int, data: LotPatch, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    fields = data.model_dump(exclude_unset=True)
    fields = {k: v for k, v in fields.items() if k in LOTS_FIELDS}
    if not fields:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    sets = ", ".join(f"{k} = ?" for k in fields)
    params = list(fields.values()) + [now_iso(), lot_id]
    db.execute(f"UPDATE lots SET {sets}, updated_at = ? WHERE id = ?", params)
    return lot_full_payload(db, lot_id)


@router.patch("/lots/{lot_id}/properties")
def patch_properties(lot_id: int, data: PropertiesPatch, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    _upsert(db, "lot_properties", lot_id, data.model_dump(exclude_unset=True))
    db.execute("UPDATE lots SET updated_at = ? WHERE id = ?", (now_iso(), lot_id))
    return {"properties": _row_dict(
        db.execute("SELECT * FROM lot_properties WHERE lot_id = ?", (lot_id,)).fetchone()
    )}


@router.patch("/lots/{lot_id}/valuation")
def patch_valuation(lot_id: int, data: ValuationPatch, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    _upsert(db, "valuations", lot_id, data.model_dump(exclude_unset=True))
    db.execute("UPDATE lots SET updated_at = ? WHERE id = ?", (now_iso(), lot_id))
    return {"valuation": _row_dict(
        db.execute("SELECT * FROM valuations WHERE lot_id = ?", (lot_id,)).fetchone()
    )}


@router.post("/lots/{lot_id}/valuation/recalc")
def recalc_valuation(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    """Пересчёт средней/мин/макс по аналогам и цены за сотку/гектар."""
    get_lot_checked(db, lot_id, user["id"])
    stats = db.execute(
        "SELECT COUNT(*) AS n, AVG(price) AS avg_price, MIN(price) AS min_price,"
        " MAX(price) AS max_price FROM analogs WHERE lot_id = ?", (lot_id,)
    ).fetchone()
    props = db.execute(
        "SELECT area, area_unit FROM lot_properties WHERE lot_id = ?", (lot_id,)
    ).fetchone()
    valuation = db.execute(
        "SELECT market_value FROM valuations WHERE lot_id = ?", (lot_id,)
    ).fetchone()
    fields: dict = {}
    if stats["n"]:
        fields |= {"analog_avg": round(stats["avg_price"], 2),
                   "analog_min": stats["min_price"], "analog_max": stats["max_price"]}
    market_value = valuation["market_value"] if valuation else None
    if market_value and props and props["area"]:
        area = props["area"]
        per_sotka = market_value / area if props["area_unit"] == "сот" else market_value / (area * 100)
        fields |= {"price_per_sotka": round(per_sotka, 2),
                   "price_per_hectare": round(market_value / area, 2) if props["area_unit"] == "га" else round(per_sotka * 100, 2)}
    if fields:
        fields["valued_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        _upsert(db, "valuations", lot_id, fields)
    return {"valuation": _row_dict(
        db.execute("SELECT * FROM valuations WHERE lot_id = ?", (lot_id,)).fetchone()
    )}


@router.put("/lots/{lot_id}/notes")
def put_notes(lot_id: int, data: NotesPut, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    _upsert(db, "notes", lot_id, {"body": data.body})
    db.execute("UPDATE lots SET updated_at = ? WHERE id = ?", (now_iso(), lot_id))
    return {"ok": True, "updated_at": now_iso()}


# ── Торги (несколько аукционов на объект + история) ─────────────────────

def _auction_event(db, lot_id: int, auction_id: int | None, event_type: str,
                   old_value=None, new_value=None, comment: str | None = None):
    db.execute(
        "INSERT INTO auction_history (lot_id, auction_id, event_type, old_value,"
        " new_value, comment) VALUES (?, ?, ?, ?, ?, ?)",
        (lot_id, auction_id, event_type,
         json.dumps(old_value, ensure_ascii=False) if old_value else None,
         json.dumps(new_value, ensure_ascii=False) if new_value else None,
         comment),
    )


@router.post("/lots/{lot_id}/auctions")
def create_auction(lot_id: int, data: AuctionIn, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    if data.stage not in config.AUCTION_STAGES or data.status not in config.AUCTION_STATUSES:
        raise HTTPException(status_code=400, detail="Недопустимый этап или статус торгов")
    db.execute("UPDATE auctions SET is_current = 0 WHERE lot_id = ?", (lot_id,))
    cur = db.execute(
        "INSERT INTO auctions (lot_id, start_date, deadline_date, auction_date,"
        " auction_time, start_price, bid_step, deposit, stage, status, platform_url)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (lot_id, data.start_date, data.deadline_date, data.auction_date,
         data.auction_time, data.start_price, data.bid_step, data.deposit,
         data.stage, data.status, data.platform_url),
    )
    _auction_event(db, lot_id, cur.lastrowid, "created", new_value=data.model_dump(),
                   comment="Добавлены новые торги")
    return lot_full_payload(db, lot_id)


@router.patch("/auctions/{auction_id}")
def patch_auction(auction_id: int, data: AuctionIn, user=Depends(get_current_user), db=Depends(get_db)):
    auction = db.execute(
        "SELECT a.* FROM auctions a JOIN lots l ON l.id = a.lot_id"
        " WHERE a.id = ? AND l.user_id = ?", (auction_id, user["id"]),
    ).fetchone()
    if auction is None:
        raise HTTPException(status_code=404, detail="Торги не найдены")
    fields = data.model_dump(exclude_unset=True)
    if "stage" in fields and fields["stage"] not in config.AUCTION_STAGES:
        raise HTTPException(status_code=400, detail="Недопустимый этап торгов")
    if "status" in fields and fields["status"] not in config.AUCTION_STATUSES:
        raise HTTPException(status_code=400, detail="Недопустимый статус торгов")
    fields = {k: v for k, v in fields.items() if k != "is_current"}
    if not fields:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    old = {k: auction[k] for k in fields}
    sets = ", ".join(f"{k} = ?" for k in fields)
    db.execute(
        f"UPDATE auctions SET {sets}, updated_at = ? WHERE id = ?",
        list(fields.values()) + [now_iso(), auction_id],
    )
    event = "stage_changed" if "stage" in fields else (
        "status_changed" if "status" in fields else "updated"
    )
    _auction_event(db, auction["lot_id"], auction_id, event, old_value=old,
                   new_value=fields)
    db.execute("UPDATE lots SET updated_at = ? WHERE id = ?", (now_iso(), auction["lot_id"]))
    return {"auction": _row_dict(
        db.execute("SELECT * FROM auctions WHERE id = ?", (auction_id,)).fetchone()
    )}


@router.get("/lots/{lot_id}/auctions/history")
def auction_history(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    rows = db.execute(
        "SELECT * FROM auction_history WHERE lot_id = ? ORDER BY id DESC", (lot_id,)
    ).fetchall()
    return {"history": [_row_dict(r) for r in rows]}


# ── Аналоги ──────────────────────────────────────────────────────────────

def _calc_price_per_sotka(price: float | None, area: float | None, unit: str | None):
    if price is None or not area or area <= 0:
        return None
    if unit == "га":
        return round(price / (area * 100), 2)
    return round(price / area, 2)  # по умолчанию сотки


@router.post("/lots/{lot_id}/analogs")
def create_analog(lot_id: int, data: AnalogIn, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    pps = data.price_per_sotka if data.price_per_sotka is not None else \
        _calc_price_per_sotka(data.price, data.area, data.area_unit)
    cur = db.execute(
        "INSERT INTO analogs (lot_id, title, listing_url, area, area_unit, price,"
        " price_per_sotka, location, land_category, vri, comment, checked_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (lot_id, data.title, data.listing_url, data.area, data.area_unit or "сот",
         data.price, pps, data.location, data.land_category, data.vri,
         data.comment, data.checked_at),
    )
    return {"analog": _row_dict(
        db.execute("SELECT * FROM analogs WHERE id = ?", (cur.lastrowid,)).fetchone()
    )}


@router.patch("/analogs/{analog_id}")
def patch_analog(analog_id: int, data: AnalogIn, user=Depends(get_current_user), db=Depends(get_db)):
    analog = db.execute(
        "SELECT a.* FROM analogs a JOIN lots l ON l.id = a.lot_id"
        " WHERE a.id = ? AND l.user_id = ?", (analog_id, user["id"]),
    ).fetchone()
    if analog is None:
        raise HTTPException(status_code=404, detail="Аналог не найден")
    fields = data.model_dump(exclude_unset=True)
    if "price" in fields or "area" in fields or "area_unit" in fields:
        price = fields.get("price", analog["price"])
        area = fields.get("area", analog["area"])
        unit = fields.get("area_unit", analog["area_unit"])
        if fields.get("price_per_sotka") is None and ("price" in fields or "area" in fields):
            fields["price_per_sotka"] = _calc_price_per_sotka(price, area, unit)
    if not fields:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    sets = ", ".join(f"{k} = ?" for k in fields)
    db.execute(
        f"UPDATE analogs SET {sets}, updated_at = ? WHERE id = ?",
        list(fields.values()) + [now_iso(), analog_id],
    )
    return {"analog": _row_dict(
        db.execute("SELECT * FROM analogs WHERE id = ?", (analog_id,)).fetchone()
    )}


@router.delete("/analogs/{analog_id}")
def delete_analog(analog_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    analog = db.execute(
        "SELECT a.* FROM analogs a JOIN lots l ON l.id = a.lot_id"
        " WHERE a.id = ? AND l.user_id = ?", (analog_id, user["id"]),
    ).fetchone()
    if analog is None:
        raise HTTPException(status_code=404, detail="Аналог не найден")
    db.execute("DELETE FROM analogs WHERE id = ?", (analog_id,))
    return {"ok": True}


# ── Избранное и архив (§10) ──────────────────────────────────────────────

@router.post("/lots/{lot_id}/favorite")
def add_favorite(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    db.execute(
        "INSERT OR IGNORE INTO favorites (user_id, lot_id) VALUES (?, ?)",
        (user["id"], lot_id),
    )
    return {"ok": True, "is_favorite": True}


@router.delete("/lots/{lot_id}/favorite")
def remove_favorite(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    db.execute("DELETE FROM favorites WHERE user_id = ? AND lot_id = ?", (user["id"], lot_id))
    return {"ok": True, "is_favorite": False}


@router.post("/lots/{lot_id}/archive")
def archive_lot(lot_id: int, data: ArchiveIn, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    if data.reason not in config.ARCHIVE_REASONS:
        raise HTTPException(status_code=400, detail="Недопустимая причина архивирования")
    db.execute("UPDATE lots SET status = 'archived', updated_at = ? WHERE id = ?",
               (now_iso(), lot_id))
    db.execute(
        "INSERT INTO archive (lot_id, reason, archived_at) VALUES (?, ?, ?)"
        " ON CONFLICT(lot_id) DO UPDATE SET reason = excluded.reason,"
        " archived_at = excluded.archived_at",
        (lot_id, data.reason, now_iso()),
    )
    return lot_full_payload(db, lot_id)


@router.post("/lots/{lot_id}/restore")
def restore_lot(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    db.execute("UPDATE lots SET status = 'active', updated_at = ? WHERE id = ?",
               (now_iso(), lot_id))
    db.execute("DELETE FROM archive WHERE lot_id = ?", (lot_id,))
    return lot_full_payload(db, lot_id)


@router.delete("/lots/{lot_id}")
def delete_lot(lot_id: int, confirm: str = Query(default=""),
               user=Depends(get_current_user), db=Depends(get_db)):
    """Полное удаление только с явным подтверждением (?confirm=DELETE)."""
    get_lot_checked(db, lot_id, user["id"])
    if confirm != "DELETE":
        raise HTTPException(
            status_code=400,
            detail="Требуется подтверждение: добавьте ?confirm=DELETE к запросу",
        )
    db.execute("DELETE FROM lots WHERE id = ?", (lot_id,))
    folder = UPLOAD_DIR / str(lot_id)
    if folder.exists():
        shutil.rmtree(folder, ignore_errors=True)
    return {"ok": True}
