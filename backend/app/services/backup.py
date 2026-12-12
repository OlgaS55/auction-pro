"""Резервное копирование и восстановление (ТЗ §12).
Архив .tar.gz содержит копию БД (снятую через sqlite3 backup API, консистентную
при активном WAL) и все загруженные файлы."""
import sqlite3
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from .. import config

BACKUP_DIR = config.BACKUP_DIR
DB_PATH = config.DB_PATH
UPLOAD_DIR = config.UPLOAD_DIR


def create_backup() -> Path:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dest = BACKUP_DIR / f"auction_backup_{ts}.tar.gz"

    # Консистентная копия БД через backup API (безопасно при активной записи)
    tmp_db = Path(tempfile.mkstemp(suffix=".db")[1])
    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(tmp_db)
    src.backup(dst)
    dst.close()
    src.close()

    try:
        with tarfile.open(dest, "w:gz") as tar:
            tar.add(tmp_db, arcname="app.db")
            if UPLOAD_DIR.exists():
                for path in sorted(UPLOAD_DIR.rglob("*")):
                    if path.is_file():
                        tar.add(path, arcname=str(path.relative_to(UPLOAD_DIR.parent)))
    finally:
        tmp_db.unlink(missing_ok=True)
    return dest


def restore_backup(archive_path: Path) -> None:
    """Восстановление БД и файлов из архива. Выполнять ТОЛЬКО при остановленном сервере."""
    if not archive_path.is_file():
        raise FileNotFoundError(f"Архив не найден: {archive_path}")
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    with tarfile.open(archive_path, "r:gz") as tar:
        member = tar.extractfile("app.db")
        if member is None:
            raise ValueError("В архиве нет app.db — архив повреждён?")
        current_db = Path(str(DB_PATH) + ".pre_restore")
        if DB_PATH.exists():
            current_db.write_bytes(DB_PATH.read_bytes())  # копия текущей БД на всякий случай
        DB_PATH.write_bytes(member.read())
        for m in tar.getmembers():
            if m.name == "app.db" or m.name.startswith("uploads/") and m.isfile():
                rel = m.name
                if rel.startswith("uploads/"):
                    target = config.UPLOAD_DIR.parent / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    f = tar.extractfile(m)
                    target.write_bytes(f.read())
    print(f"Восстановлено из {archive_path}")
    print(f"Предыдущая БД сохранена как {current_db}")
