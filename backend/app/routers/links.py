"""Ссылки карточки лота.
- external_links: системные рабочие ресурсы (§4.7: НСПД, Авито, ЦИАН, Росреестр, ЭТП, карты);
- additional_links: ОБЯЗАТЕЛЬНЫЕ три универсальных независимых поля (§4.8),
  хранятся отдельно, связаны с lot_id, поддерживают очистку и позиции сверх трёх.
"""
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..config import LINK_SERVICE_TYPES
from ..deps import get_current_user, get_lot_checked
from ..database import get_db

router = APIRouter(prefix="/api", tags=["links"])


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def normalize_url(url: str | None) -> str | None:
    """Пустая строка → None (очистка). 'www...' → https://www..."""
    if url is None:
        return None
    url = url.strip()
    if not url:
        return None
    if not re.match(r"^https?://", url, re.IGNORECASE):
        url = "https://" + url.lstrip("/")
    if len(url) > 2048:
        raise HTTPException(status_code=400, detail="Слишком длинный URL")
    return url


# ── Дополнительные ссылки (§4.8) ─────────────────────────────────────────

class AdditionalLinkPatch(BaseModel):
    title: str | None = Field(default=None, max_length=256)
    url: str | None = Field(default=None, max_length=2048)
    comment: str | None = Field(default=None, max_length=1024)
    clear: bool | None = False  # очистить все поля ссылки


class AdditionalLinkCreate(BaseModel):
    title: str | None = Field(default=None, max_length=256)
    url: str | None = Field(default=None, max_length=2048)
    comment: str | None = Field(default=None, max_length=1024)


def _get_link_row(db, lot_id: int, position: int):
    return db.execute(
        "SELECT * FROM additional_links WHERE lot_id = ? AND position = ?",
        (lot_id, position),
    ).fetchone()


@router.get("/lots/{lot_id}/additional-links")
def list_additional_links(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    rows = db.execute(
        "SELECT id, lot_id, position, title, url, comment, created_at, updated_at"
        " FROM additional_links WHERE lot_id = ? ORDER BY position", (lot_id,),
    ).fetchall()
    return {"links": [dict(r) for r in rows]}


@router.patch("/lots/{lot_id}/additional-links/{position}")
def patch_additional_link(lot_id: int, position: int, data: AdditionalLinkPatch,
                          user=Depends(get_current_user), db=Depends(get_db)):
    """Частичное обновление одного поля ссылки. Каждая ссылка независима.
    clear=true полностью очищает ссылку. Пустой url = очистка URL."""
    get_lot_checked(db, lot_id, user["id"])
    row = _get_link_row(db, lot_id, position)
    if row is None:
        if position < 1 or position > 3:
            raise HTTPException(status_code=404, detail="Ссылка не найдена")
        # страховка для лотов, созданных до сеяния трёх полей
        db.execute(
            "INSERT OR IGNORE INTO additional_links (lot_id, position) VALUES (?, ?)",
            (lot_id, position),
        )
        row = _get_link_row(db, lot_id, position)

    if data.clear:
        db.execute(
            "UPDATE additional_links SET title = NULL, url = NULL, comment = NULL,"
            " updated_at = ? WHERE id = ?", (now_iso(), row["id"]),
        )
        return {"link": dict(_get_link_row(db, lot_id, position))}

    fields = data.model_dump(exclude_unset=True)
    if "url" in fields:
        fields["url"] = normalize_url(fields["url"])
    fields = {k: v for k, v in fields.items() if k != "clear"}
    if not fields:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    sets = ", ".join(f"{k} = ?" for k in fields)
    db.execute(
        f"UPDATE additional_links SET {sets}, updated_at = ? WHERE id = ?",
        list(fields.values()) + [now_iso(), row["id"]],
    )
    return {"link": dict(_get_link_row(db, lot_id, position))}


@router.post("/lots/{lot_id}/additional-links")
def add_additional_link(lot_id: int, data: AdditionalLinkCreate,
                        user=Depends(get_current_user), db=Depends(get_db)):
    """Добавление ссылки сверх первоначальных трёх (задел на расширение, §4.8)."""
    get_lot_checked(db, lot_id, user["id"])
    max_pos = db.execute(
        "SELECT COALESCE(MAX(position), 0) FROM additional_links WHERE lot_id = ?",
        (lot_id,),
    ).fetchone()[0]
    position = max(3, max_pos) + 1
    db.execute(
        "INSERT INTO additional_links (lot_id, position, title, url, comment)"
        " VALUES (?, ?, ?, ?, ?)",
        (lot_id, position, data.title, normalize_url(data.url), data.comment),
    )
    return {"link": dict(_get_link_row(db, lot_id, position))}


@router.delete("/lots/{lot_id}/additional-links/{position}")
def delete_additional_link(lot_id: int, position: int,
                           user=Depends(get_current_user), db=Depends(get_db)):
    """Удалять можно только дополнительные ссылки сверх трёх основных (позиции 1..3
    очищаются, но не удаляются — структура карточки стабильна)."""
    get_lot_checked(db, lot_id, user["id"])
    if position <= 3:
        raise HTTPException(
            status_code=400,
            detail="Основные поля 1–3 удалить нельзя, используйте очистку (clear)",
        )
    row = _get_link_row(db, lot_id, position)
    if row is None:
        raise HTTPException(status_code=404, detail="Ссылка не найдена")
    db.execute("DELETE FROM additional_links WHERE id = ?", (row["id"],))
    return {"ok": True}


# ── Внешние ресурсы (§4.7) ───────────────────────────────────────────────

class ExternalLinkIn(BaseModel):
    service_type: str = "other"
    title: str | None = Field(default=None, max_length=256)
    url: str = Field(min_length=1, max_length=2048)
    comment: str | None = Field(default=None, max_length=1024)


@router.get("/lots/{lot_id}/external-links")
def list_external_links(lot_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    rows = db.execute(
        "SELECT * FROM external_links WHERE lot_id = ? ORDER BY id", (lot_id,)
    ).fetchall()
    return {"links": [dict(r) for r in rows]}


@router.post("/lots/{lot_id}/external-links")
def create_external_link(lot_id: int, data: ExternalLinkIn,
                         user=Depends(get_current_user), db=Depends(get_db)):
    get_lot_checked(db, lot_id, user["id"])
    if data.service_type not in LINK_SERVICE_TYPES:
        raise HTTPException(status_code=400, detail="Недопустимый тип сервиса")
    url = normalize_url(data.url)
    if not url:
        raise HTTPException(status_code=400, detail="URL обязателен")
    cur = db.execute(
        "INSERT INTO external_links (lot_id, service_type, title, url, comment)"
        " VALUES (?, ?, ?, ?, ?)",
        (lot_id, data.service_type, data.title, url, data.comment),
    )
    return {"link": dict(db.execute(
        "SELECT * FROM external_links WHERE id = ?", (cur.lastrowid,)
    ).fetchone())}


@router.patch("/external-links/{link_id}")
def patch_external_link(link_id: int, data: ExternalLinkIn,
                        user=Depends(get_current_user), db=Depends(get_db)):
    link = db.execute(
        "SELECT e.* FROM external_links e JOIN lots l ON l.id = e.lot_id"
        " WHERE e.id = ? AND l.user_id = ?", (link_id, user["id"]),
    ).fetchone()
    if link is None:
        raise HTTPException(status_code=404, detail="Ссылка не найдена")
    fields = data.model_dump(exclude_unset=True)
    if "service_type" in fields and fields["service_type"] not in LINK_SERVICE_TYPES:
        raise HTTPException(status_code=400, detail="Недопустимый тип сервиса")
    if "url" in fields:
        url = normalize_url(fields["url"])
        if not url:
            raise HTTPException(status_code=400, detail="URL не может быть пустым")
        fields["url"] = url
    if not fields:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    sets = ", ".join(f"{k} = ?" for k in fields)
    db.execute(
        f"UPDATE external_links SET {sets}, updated_at = ? WHERE id = ?",
        list(fields.values()) + [now_iso(), link_id],
    )
    return {"link": dict(db.execute(
        "SELECT * FROM external_links WHERE id = ?", (link_id,)
    ).fetchone())}


@router.delete("/external-links/{link_id}")
def delete_external_link(link_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    link = db.execute(
        "SELECT e.* FROM external_links e JOIN lots l ON l.id = e.lot_id"
        " WHERE e.id = ? AND l.user_id = ?", (link_id, user["id"]),
    ).fetchone()
    if link is None:
        raise HTTPException(status_code=404, detail="Ссылка не найдена")
    db.execute("DELETE FROM external_links WHERE id = ?", (link_id,))
    return {"ok": True}
