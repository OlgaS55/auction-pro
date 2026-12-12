# Аукцион PRO

Персональное рабочее пространство специалиста по банкротным торгам (реализация по ТЗ v1.1).

**Текущий статус: этап 2 «Локальная desktop-версия» реализуется на Tauri 2 + React + SQLite; этап 1 «Фундамент» (серверная версия) реализован и протестирован** — карточка лота с тремя дополнительными ссылками, аналогами, документами и автосохранением работает в обеих версиях; «Карта», «Календарь», «Аналитика» зарезервированы в навигации (этапы 4–5).

## Desktop-версия (основная, Tauri 2 + React + SQLite)

Локальное Windows-приложение: без сервера, облака и обязательного интернета.

- Данные: `%APPDATA%\AuctionPRO` — `database/auctionpro.db`, `files/{documents,photos,attachments}`, `backups/{daily,manual}`, `exports/`, `logs/` (ТЗ §3).
- Ежедневные резервные копии при запуске + ручные, проверка целостности, восстановление, перенос на другой ПК — [docs/BACKUP-TRANSFER.md](docs/BACKUP-TRANSFER.md).
- Сборка установщика (NSIS/MSI): [docs/BUILD.md](docs/BUILD.md) (локально или через GitHub Actions — `.github/workflows/build-windows.yml`).
- Архитектура, схемы старой/новой версии, контракт команд: [docs/ARCHITECTURE-DESKTOP.md](docs/ARCHITECTURE-DESKTOP.md); список файлов — [docs/CHANGES.md](docs/CHANGES.md).

```bash
cd desktop
npm install
npm run tauri dev      # разработка
npm run tauri build    # установщик Windows
```

Миграция данных из серверной версии: `python scripts/migrate_stage1_to_desktop.py`.

## Серверная версия (этап 1, сохранена как основа для будущей облачной)

### Быстрый старт

1. Откройте **страницу запуска** `АукционPRO-запуск.html` (лежит в каталоге `download/` рядом с папкой проекта) — она сама проверяет доступность сервера и кнопкой открывает приложение. Её можно открыть как локальный файл прямо в браузере.
2. Если сервер ещё не запущен:

```bash
cd backend
pip install -r requirements.txt
python run.py
# Откройте http://127.0.0.1:8000 и зарегистрируйтесь
```

Само приложение — это HTML-страница, которую отдаёт сервер на `http://127.0.0.1:8000` (корень и внутренние разделы — SPA). Страница запуска обращается только к публичной проверке `/api/system/health`: CORS открыт исключительно для GET-запросов статуса, авторизация с посторонних страниц невозможна.

Конфигурация через переменные окружения (все необязательные):

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `AUCTION_DATA_DIR` | `<проект>/data` | каталог БД, файлов и бэкапов |
| `AUCTION_HOST` / `AUCTION_PORT` | `127.0.0.1` / `8000` | адрес сервера |
| `AUCTION_SECRET_KEY` | автогенерация в `data/secret.key` | ключ сессий |
| `AUCTION_MAX_UPLOAD_MB` | `50` | лимит размера файла |
| `AUCTION_COOKIE_SECURE` | `0` | включить при HTTPS |

## Хранение данных (критическое требование ТЗ §12)

- **База**: SQLite (WAL), один файл `data/app.db`. Все данные переживают перезапуск сервера и браузера.
- **Файлы**: `data/uploads/<lot_id>/`, метаданные и sha256 — в таблице `documents`.
- **Резервные копии**: `data/backups/auction_backup_*.tar.gz` (БД + все файлы).
- **Автосохранение**: каждое поле карточки сохраняется через 700 мс после ввода (PATCH), индикатор в верхней панели.
- localStorage браузера используется только для темы оформления — все данные хранятся на сервере.

```bash
# Резервное копирование и восстановление
python scripts/backup.py            # создать архив
python scripts/backup.py --list     # список архивов
python scripts/restore.py data/backups/auction_backup_YYYYMMDD_HHMMSS.tar.gz  # при остановленном сервере
```

## Проверка (смоук-тест)

```bash
bash scripts/smoke_test.sh
# 41 проверка: авторизация, карточка лота, три независимые ссылки, файлы,
# сохранность после перезапуска сервера, бэкап → восстановление, архив, защита от удаления
```

## Структура

```
backend/    FastAPI: app/routers/{auth,lots,links,documents,reminders,system}.py,
            app/services/backup.py, migrations/001_init.sql
frontend/   SPA без сборки: index.html, assets/{css/app.css, js/{api,app}.js}
scripts/    backup.py, restore.py, smoke_test.sh
data/       app.db, uploads/, backups/ (создаётся при первом запуске)
docs/       ARCHITECTURE.md, DATABASE.md, PLAN.md
```

Подробнее: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DATABASE.md](docs/DATABASE.md) · [docs/PLAN.md](docs/PLAN.md)
