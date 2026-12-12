"""Конфигурация «Аукцион PRO». Все параметры переопределяются переменными окружения."""
import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent      # backend/
PROJECT_ROOT = BASE_DIR.parent                          # корень проекта

DATA_DIR = Path(os.getenv("AUCTION_DATA_DIR", str(PROJECT_ROOT / "data")))
UPLOAD_DIR = DATA_DIR / "uploads"
BACKUP_DIR = DATA_DIR / "backups"
DB_PATH = DATA_DIR / "app.db"
FRONTEND_DIR = PROJECT_ROOT / "frontend"

HOST = os.getenv("AUCTION_HOST", "127.0.0.1")
PORT = int(os.getenv("AUCTION_PORT", "8000"))

# Секретный ключ: из окружения либо автоматически сгенерированный и сохранённый
# в data/secret.key (чтобы сессии переживали перезапуск сервера).
SECRET_KEY = os.getenv("AUCTION_SECRET_KEY", "")
if not SECRET_KEY:
    key_file = DATA_DIR / "secret.key"
    if key_file.exists():
        SECRET_KEY = key_file.read_text(encoding="utf-8").strip()
    else:
        SECRET_KEY = secrets.token_urlsafe(48)
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        key_file.write_text(SECRET_KEY, encoding="utf-8")

TOKEN_TTL_DAYS = int(os.getenv("AUCTION_TOKEN_TTL_DAYS", "30"))
COOKIE_NAME = "auction_session"
COOKIE_SECURE = os.getenv("AUCTION_COOKIE_SECURE", "0") == "1"
MAX_UPLOAD_MB = int(os.getenv("AUCTION_MAX_UPLOAD_MB", "50"))

# Разрешённые форматы вложений (ТЗ §4.10: PDF, DOCX, XLSX, JPG, PNG и др.)
ALLOWED_UPLOAD_EXT = {
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "heic",
    "txt", "csv", "rtf", "zip", "rar", "7z", "msg", "eml",
}

LOT_CATEGORIES = {"tender_docs", "extracts", "reports", "photos", "legal", "other"}
AUCTION_STAGES = {"primary", "repeated", "public_offer", "completed", "cancelled"}
AUCTION_STATUSES = {"planned", "active", "finished", "cancelled"}
ARCHIVE_REASONS = {"sold", "not_interesting", "cancelled", "finished"}
LINK_SERVICE_TYPES = {"nspd", "avito", "cian", "rosreestr", "etp", "maps", "other"}
