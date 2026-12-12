"""Зависимости FastAPI: текущий пользователь по cookie-токену."""
from fastapi import Depends, HTTPException, Request

from . import config, security
from .database import get_db


def get_current_user(request: Request, db=Depends(get_db)):
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Не авторизован")
    user_id = security.parse_token(token, config.SECRET_KEY)
    if user_id is None:
        raise HTTPException(status_code=401, detail="Сессия недействительна")
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Пользователь не найден")
    return user


def get_lot_checked(db, lot_id: int, user_id: int):
    """Лот текущего пользователя либо 404 (не раскрываем существование чужих лотов)."""
    lot = db.execute(
        "SELECT * FROM lots WHERE id = ? AND user_id = ?", (lot_id, user_id)
    ).fetchone()
    if lot is None:
        raise HTTPException(status_code=404, detail="Лот не найден")
    return lot
