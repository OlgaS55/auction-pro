"""Напоминания пользователя (ТЗ §6, §11): события торгов и пользовательские напоминания."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..deps import get_current_user
from ..database import get_db

router = APIRouter(prefix="/api/reminders", tags=["reminders"])

KINDS = {"auction_start", "deadline", "auction_date", "deposit", "custom"}


class ReminderIn(BaseModel):
    title: str = Field(min_length=1, max_length=256)
    due_at: str = Field(min_length=10, max_length=19)  # YYYY-MM-DD[ HH:MM]
    kind: str = "custom"
    lot_id: int | None = None


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


@router.get("")
def list_reminders(user=Depends(get_current_user), db=Depends(get_db)):
    rows = db.execute(
        "SELECT * FROM reminders WHERE user_id = ? ORDER BY due_at, id", (user["id"],)
    ).fetchall()
    return {"reminders": [dict(r) for r in rows]}


@router.post("")
def create_reminder(data: ReminderIn, user=Depends(get_current_user), db=Depends(get_db)):
    if data.kind not in KINDS:
        raise HTTPException(status_code=400, detail="Недопустимый тип напоминания")
    if data.lot_id is not None:
        lot = db.execute(
            "SELECT 1 FROM lots WHERE id = ? AND user_id = ?", (data.lot_id, user["id"])
        ).fetchone()
        if lot is None:
            raise HTTPException(status_code=404, detail="Лот не найден")
    cur = db.execute(
        "INSERT INTO reminders (user_id, lot_id, title, due_at, kind)"
        " VALUES (?, ?, ?, ?, ?)",
        (user["id"], data.lot_id, data.title, data.due_at, data.kind),
    )
    row = db.execute("SELECT * FROM reminders WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"reminder": dict(row)}


@router.patch("/{reminder_id}")
def patch_reminder(reminder_id: int, data: ReminderIn,
                   user=Depends(get_current_user), db=Depends(get_db)):
    row = db.execute(
        "SELECT * FROM reminders WHERE id = ? AND user_id = ?", (reminder_id, user["id"])
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Напоминание не найдено")
    fields = data.model_dump(exclude_unset=True)
    if "kind" in fields and fields["kind"] not in KINDS:
        raise HTTPException(status_code=400, detail="Недопустимый тип напоминания")
    if not fields:
        raise HTTPException(status_code=400, detail="Нет полей для обновления")
    sets = ", ".join(f"{k} = ?" for k in fields)
    db.execute(
        f"UPDATE reminders SET {sets}, updated_at = ? WHERE id = ?",
        list(fields.values()) + [now_iso(), reminder_id],
    )
    return {"reminder": dict(db.execute(
        "SELECT * FROM reminders WHERE id = ?", (reminder_id,)
    ).fetchone())}


@router.delete("/{reminder_id}")
def delete_reminder(reminder_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    row = db.execute(
        "SELECT id FROM reminders WHERE id = ? AND user_id = ?", (reminder_id, user["id"])
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Напоминание не найдено")
    db.execute("DELETE FROM reminders WHERE id = ?", (reminder_id,))
    return {"ok": True}
