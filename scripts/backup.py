#!/usr/bin/env python3
"""CLI резервного копирования «Аукцион PRO».

Пример:  python scripts/backup.py            # создать архив в data/backups/
         python scripts/backup.py --list     # список архивов
"""
import sys
import time
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT / "backend"))

from app.services.backup import BACKUP_DIR, create_backup  # noqa: E402


def main() -> None:
    if "--list" in sys.argv:
        for p in sorted(BACKUP_DIR.glob("*.tar.gz"), reverse=True):
            print(f"{p.name}  {p.stat().st_size / 1024:.0f} КБ")
        return
    started = time.time()
    path = create_backup()
    elapsed = time.time() - started
    print(f"Резервная копия создана: {path}")
    print(f"Размер: {path.stat().st_size / 1024:.0f} КБ, время: {elapsed:.2f} с")


if __name__ == "__main__":
    main()
