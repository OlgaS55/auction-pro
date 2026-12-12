"""Пароли (PBKDF2-HMAC-SHA256) и токены сессии (HMAC-SHA256, без внешних зависимостей)."""
import base64
import hashlib
import hmac
import json
import secrets
import time

PBKDF2_ITERATIONS = 200_000


def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), PBKDF2_ITERATIONS
    )
    return salt, digest.hex()


def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    _, digest = hash_password(password, salt)
    return hmac.compare_digest(digest, expected_hash)


def _sign(body: str, secret: str) -> str:
    sig = hmac.new(secret.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(sig).decode().rstrip("=")


def make_token(user_id: int, secret: str, ttl_days: int) -> str:
    payload = {"uid": user_id, "exp": int(time.time()) + ttl_days * 86400}
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"{body}.{_sign(body, secret)}"


def parse_token(token: str, secret: str) -> int | None:
    """Возвращает user_id или None, если токен неверен/просрочен."""
    try:
        body, sig = token.split(".", 1)
        if not hmac.compare_digest(_sign(body, secret), sig):
            return None
        pad = "=" * (-len(body) % 4)
        payload = json.loads(base64.urlsafe_b64decode(body + pad))
        if payload.get("exp", 0) < int(time.time()):
            return None
        return int(payload["uid"])
    except Exception:
        return None
