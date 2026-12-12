"""Служебные маршруты: состояние системы и резервное копирование (ТЗ §12, §16)."""
from fastapi import APIRouter, Depends

from ..deps import get_current_user
from ..database import connect, get_db
from ..services.backup import BACKUP_DIR, DB_PATH, UPLOAD_DIR, create_backup

router = APIRouter(prefix="/api/system", tags=["system"])


@router.get("/health")
def health():
    """Публичная проверка живости — используется смоук-тестами и мониторингом."""
    try:
        conn = connect()
        conn.execute("SELECT 1")
        conn.close()
        db_ok = True
    except Exception:
        db_ok = False
    return {"ok": db_ok, "app": "auction-pro", "stage": 1}


@router.post("/backup")
def run_backup(user=Depends(get_current_user)):
    path = create_backup()
    return {"ok": True, "backup": {"file": path.name, "size_bytes": path.stat().st_size}}


@router.get("/backups")
def list_backups(user=Depends(get_current_user)):
    items = sorted(
        ({"file": p.name, "size_bytes": p.stat().st_size} for p in BACKUP_DIR.glob("*.tar.gz")),
        key=lambda x: x["file"], reverse=True,
    )
    return {"backups": items, "db_path": str(DB_PATH), "uploads_dir": str(UPLOAD_DIR)}
