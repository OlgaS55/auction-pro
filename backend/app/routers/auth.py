"""Авторизация: регистрация, вход, выход, текущий пользователь."""
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, EmailStr, Field

from .. import config, security
from ..database import get_db
from ..deps import get_current_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterIn(BaseModel):
    login: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=8, max_length=128)
    email: EmailStr | None = None
    display_name: str | None = Field(default=None, max_length=128)


class LoginIn(BaseModel):
    login: str
    password: str


def _set_session_cookie(response: Response, user_id: int) -> None:
    token = security.make_token(user_id, config.SECRET_KEY, config.TOKEN_TTL_DAYS)
    response.set_cookie(
        config.COOKIE_NAME,
        token,
        max_age=config.TOKEN_TTL_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=config.COOKIE_SECURE,
        path="/",
    )


def _user_payload(row) -> dict:
    return {
        "id": row["id"],
        "login": row["login"],
        "email": row["email"],
        "display_name": row["display_name"] or row["login"],
    }


@router.post("/register")
def register(data: RegisterIn, response: Response, db=Depends(get_db)):
    login = data.login.strip().lower()
    if db.execute("SELECT 1 FROM users WHERE login = ?", (login,)).fetchone():
        raise HTTPException(status_code=409, detail="Логин уже занят")
    salt, password_hash = security.hash_password(data.password)
    cur = db.execute(
        "INSERT INTO users (login, email, display_name, password_hash, password_salt)"
        " VALUES (?, ?, ?, ?, ?)",
        (login, data.email, data.display_name, password_hash, salt),
    )
    user_id = cur.lastrowid
    db.execute("INSERT INTO user_settings (user_id) VALUES (?)", (user_id,))
    _set_session_cookie(response, user_id)
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return {"ok": True, "user": _user_payload(user)}


@router.post("/login")
def login(data: LoginIn, response: Response, db=Depends(get_db)):
    login = data.login.strip().lower()
    user = db.execute("SELECT * FROM users WHERE login = ?", (login,)).fetchone()
    if user is None or not security.verify_password(
        data.password, user["password_salt"], user["password_hash"]
    ):
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")
    _set_session_cookie(response, user["id"])
    return {"ok": True, "user": _user_payload(user)}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(config.COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me")
def get_me(
    user=Depends(get_current_user),
    db=Depends(get_db),
):
    settings = db.execute(
        "SELECT * FROM user_settings WHERE user_id = ?", (user["id"],)
    ).fetchone()
    return {
        "user": _user_payload(user),
        "settings": {
            "theme": settings["theme"] if settings else "light",
            "locale": settings["locale"] if settings else "ru",
            "notify_before_hours": settings["notify_before_hours"] if settings else 24,
        },
    }
