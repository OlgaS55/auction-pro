#!/usr/bin/env python3
"""Восстановление «Аукцион PRO» из резервной копии.

ВАЖНО: остановите сервер перед восстановлением.

Пример:  python scripts/restore.py data/backups/auction_backup_20260101_120000.tar.gz
         python scripts/restore.py --list
"""
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT / "backend"))

from app.services.backup import BACKUP_DIR, restore_backup  # noqa: E402


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--list" in sys.argv or not args:
        for p in sorted(BACKUP_DIR.glob("*.tar.gz"), reverse=True):
            print(p.name)
        if not args:
            print("\nУкажите файл архива: python scripts/restore.py <путь к архиву>")
        return
    archive = Path(args[0])
    answer = input(
        f"Восстановить из {archive.name}? Текущая БД будет заменена (yes/no): "
    )
    if answer.strip().lower() != "yes":
        print("Отменено")
        return
    restore_backup(archive)


if __name__ == "__main__":
    main()
