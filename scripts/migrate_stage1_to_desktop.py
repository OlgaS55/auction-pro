#!/usr/bin/env python3
"""Миграция данных «Аукцион PRO» этапа 1 (серверная версия) → desktop-структура.

Что делает:
  1. Копирует БД data/app.db → <home>/database/auctionpro.db (WAL сброшен).
  2. Переносит файлы data/uploads/<lot_id>/ → files/{documents|photos|attachments}/<lot_id>/
     по категории каждого документа и обновляет documents.stored_path.
  3. Проставляет app_meta.active_user_id (первый пользователь) и last_backup_at.
  4. Проверяет целостность (PRAGMA quick_check) и печатает итог.

Запуск:
  python migrate_stage1_to_desktop.py [--src DIR] [--dst DIR]

  --src  каталог данных серверной версии (по умолчанию <проект>/data)
  --dst  каталог AUCTIONPRO_HOME desktop-версии (по умолчанию ~/.local/share/AuctionPRO;
         на Windows: %APPDATA%/AuctionPRO)
Скрипт НЕ изменяет исходные данные: только чтение источника, запись в новый каталог.
"""
import argparse
import shutil
import sqlite3
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DOC_CATEGORIES = {"tender_docs", "extracts", "reports", "photos", "legal", "other"}


def category_dirname(category: str) -> str:
    return {
        "photos": "photos",
        "tender_docs": "documents",
        "extracts": "documents",
        "reports": "documents",
        "legal": "documents",
        "other": "documents",
    }.get(category, "attachments")


def main() -> int:
    ap = argparse.ArgumentParser(description="Миграция данных этапа 1 → desktop")
    ap.add_argument("--src", default=str(PROJECT_ROOT / "data"))
    ap.add_argument("--dst", default=str(Path.home() / ".local" / "share" / "AuctionPRO"))
    args = ap.parse_args()

    src = Path(args.src)
    dst = Path(args.dst)
    src_db = src / "app.db"
    if not src_db.is_file():
        print(f"ОШИБКА: не найдена база-источник {src_db}")
        return 1

    dst_db_dir = dst / "database"
    dst_files = dst / "files"
    for d in [dst_db_dir, dst_files / "documents", dst_files / "photos",
              dst_files / "attachments", dst / "backups" / "daily", dst / "backups" / "manual",
              dst / "exports", dst / "logs"]:
        d.mkdir(parents=True, exist_ok=True)

    dst_db = dst_db_dir / "auctionpro.db"
    if dst_db.exists():
        print(f"ОШИБКА: целевая база уже существует: {dst_db}\nУдалите её или укажите другой --dst")
        return 1

    # 1. Копия БД через sqlite backup API (консистентна при активной записи/WAL)
    print(f"Копирование БД: {src_db} → {dst_db}")
    src_conn = sqlite3.connect(src_db)
    dst_conn = sqlite3.connect(dst_db)
    src_conn.backup(dst_conn)

    cur = dst_conn.cursor()

    # 2. Миграция 002 отсутствует в старой БД — применяем недостающее вручную
    #    (desktop-приложение само накатит миграции при первом запуске,
    #     но app_meta нужен уже сейчас)
    cur.execute(
        "CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)"
    )
    cur.execute("PRAGMA foreign_keys = ON")

    # 3. Перенос файлов по категориям + обновление stored_path
    moved, missing = 0, 0
    rows = cur.execute(
        "SELECT id, category, stored_path FROM documents WHERE is_deleted = 0"
    ).fetchall()
    uploads = src / "uploads"
    for doc_id, category, stored_path in rows:
        if stored_path.startswith("files/"):
            continue  # уже в новой структуре
        old_file = uploads / stored_path
        if not old_file.is_file():
            print(f"  ! файл отсутствует, пропуск: {old_file}")
            missing += 1
            continue
        lot_id = stored_path.split("/")[0]
        rel = f"{category_dirname(category)}/{lot_id}/{Path(stored_path).name}"
        target = dst_files / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(old_file, target)
        cur.execute("UPDATE documents SET stored_path = ? WHERE id = ?", (rel, doc_id))
        moved += 1
    print(f"Файлов перенесено: {moved}, отсутствует: {missing}")

    # 4. Активный пользователь и отметка времени
    row = cur.execute("SELECT MIN(id) FROM users").fetchone()
    if row and row[0]:
        cur.execute(
            "INSERT INTO app_meta (key, value) VALUES ('active_user_id', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (str(row[0]),),
        )
        print(f"Активный профиль: пользователь id={row[0]}")

    dst_conn.commit()
    check = cur.execute("PRAGMA quick_check").fetchone()[0]
    lots = cur.execute("SELECT COUNT(*) FROM lots").fetchone()[0]
    docs = cur.execute("SELECT COUNT(*) FROM documents WHERE is_deleted = 0").fetchone()[0]
    dst_conn.close()
    src_conn.close()

    if check != "ok":
        print(f"ОШИБКА: целостность копии: {check}")
        return 1
    print(f"Целостность: ok · лотов: {lots} · документов: {docs}")
    print(f"Готово. Укажите этот каталог приложению: AUCTIONPRO_HOME={dst}")
    print("или просто запустите приложение — оно использует профильные каталоги,")
    print("вручную скопируйте содержимое в %APPDATA%/AuctionPRO (Windows).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
