# Архитектура desktop-версии «Аукцион PRO»

Статус: **этап 2 — миграция на локальную desktop-архитектуру** (Tauri 2 + React 18 + SQLite).
Серверная версия этапа 1 сохранена в репозитории и остаётся рабочей; обе версии используют
одну и ту же схему БД.

---

## 1. Схема старой архитектуры (этап 1)

![Старая архитектура](images/old-architecture.png)

Состав и выявленные проблемы:

| Компонент | Файлы | Проблема при локальном одном пользователе |
|---|---|---|
| Браузер + vanilla JS SPA | `frontend/assets/js/*` | нужен запущенный сервер, адрес `127.0.0.1:8000` |
| FastAPI + uvicorn | `backend/app/*` | HTTP-сервер, cookie-сессии, CORS — избыточны для 1 пользователя |
| SQLite `data/app.db` | `backend/migrations/001_init.sql` | сама БД локальная — **проблем нет, схема сохраняется** |
| Файлы `data/uploads/<lot>/` | `routers/documents.py` | структура не соответствовала ТЗ §3 |
| Бэкапы `data/backups/` | `services/backup.py` | только ручные, без ежедневных и без проверки целостности |
| Страница запуска | `АукционPRO-запуск.html` | служебный костыль для проверки «поднят ли сервер» |

Вывод анализа: **замены требует транспортный слой (HTTP → Tauri invoke) и хранилище
файлов; СУБД и схема данных переносятся как есть.**

## 2. Схема новой архитектуры (desktop)

![Новая архитектура](images/new-architecture.png)

Ключевые решения:

1. **Tauri 2** — оболочка Windows-приложения (WebView2 системный, не требует установки
   браузера/Python). Установщик NSIS/MSI собирается в GitHub Actions.
2. **React 18 + Vite** — интерфейс. Дизайн (CSS), структура экранов и все функции этапа 1
   перенесены 1:1; vanilla JS заменён компонентами (`desktop/src/`).
3. **Rust-ядро** (`desktop/src-tauri/src/`) — 45 команд `invoke`, заменяющих REST-эндпоинты:
   тот же набор операций, те же правила (частичные PATCH-обновления, «три дополнительных
   ссылки», подтверждение удаления, мягкое удаление документов).
4. **SQLite (rusqlite, bundled)** — та же схема 15 таблиц; миграции 001 (этап 1) + 002
   (`app_meta`, индексы) накатываются автоматически; WAL, foreign_keys, транзакции.
5. **Файлы** — в `%APPDATA%\AuctionPRO\files\{documents,photos,attachments}\<lot_id>\`
   (категория «Фотографии» → `photos/`, документы → `documents/`, прочее → `attachments/`).
6. **Бэкапы** — `backups/daily/` (автоматически при запуске, хранится 30) и `backups/manual/`
   (кнопка, хранится 50); архив tar.gz = снимок БД через sqlite backup API + все файлы;
   проверка целостности (`PRAGMA quick_check` на извлечённой копии); восстановление с
   предохранительной копией текущих данных. Активная БД не размещается в папках облачной
   синхронизации — для облака копируются согласованные архивы.

## 3. Контракт «фронтенд ↔ ядро» (вместо REST)

Полный список команд — `desktop/src/api.ts` (типизированные обёртки) и
`desktop/src-tauri/src/lib.rs` (`generate_handler!`). Группы:

- **Профиль**: `profile_status`, `create_profile`, `login`, `get_me`, `update_settings`, `lock_app`
- **Лоты**: `lots_list`, `lot_create/get/patch/delete`, `properties_patch`, `valuation_patch`,
  `valuation_recalc`, `notes_put`, `auction_create/patch`, `auction_history`,
  `analog_create/patch/delete`, `favorite_set`, `lot_archive`, `lot_restore`
- **Ссылки**: `additional_links_list/patch/add/delete`, `external_links_list/create/patch/delete`
- **Документы**: `document_upload` (нативный диалог → копия в files/, sha256),
  `documents_list`, `document_open` (системное приложение), `document_reveal` (показать в папке),
  `document_delete` (мягкое)
- **Напоминания**: `reminders_list`, `reminder_create/patch/delete`
- **Система**: `system_info`, `backup_create`, `backups_list`, `backup_verify`, `backup_restore`,
  `export_lot_json`, `open_external`, `open_path`

Семантика ответов и сообщений об ошибках совпадает с серверной версией (русские тексты,
те же коды ситуаций), поэтому миграция фронтенда была заменой транспорта без изменения логики.

## 4. План миграции данных

Скрипт: `scripts/migrate_stage1_to_desktop.py` (запускается из старой версии, не меняет источник):

1. Копия БД через sqlite backup API → `database/auctionpro.db`;
2. Перенос файлов `uploads/<lot>/` → `files/{documents|photos|attachments}/<lot>/`
   по категории каждого документа + обновление `documents.stored_path`;
3. `app_meta.active_user_id` = первый пользователь (вход без пароля, если он не задан);
4. Проверка `PRAGMA quick_check` и сводка (лоты, документы).

Скрипт проверен на тестовом наборе (перенос файлов по категориям, обновление путей,
целостность ok). Миграция 002 выполняется приложением при первом запуске.

## 5. Подготовка к будущему развитию (ТЗ §8)

| Будущее изменение | Что уже готово |
|---|---|
| Второй пользователь | таблицы `users`, `user_settings` сохранены; команды профиля принимают логин/пароль |
| Несколько устройств / синхронизация | данные изолированы в `AUCTIONPRO_HOME`; экспорт JSON; бэкапы — носитель состояния |
| Перенос на PostgreSQL | доступ к БД изолирован в `db.rs` + SQL в командах; схема не использует SQLite-специфику, кроме `PRAGMA` |
| Облачная версия | UI не привязан к локальной ФС (файлы через команды), транспорт — единый контракт команд |
