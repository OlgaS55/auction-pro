# Изменённые и новые файлы (этап 2 — desktop-миграция)

Принцип: существующая серверная версия **не удалялась и не изменялась по функциональности**.
Все новые файлы сосредоточены в `desktop/`, `docs/`, `.github/`, `scripts/`.

## Новые — desktop-приложение (`desktop/`)

### Rust-ядро (`desktop/src-tauri/`)
| Файл | Назначение |
|---|---|
| `Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json` | манифест Tauri 2, окно 1280×820, иконки, разрешения (dialog) |
| `src/main.rs`, `src/lib.rs` | точка входа; состояние (Mutex<Connection> + пути); регистрация 45 команд; фоновый ежедневный бэкап |
| `src/paths.rs` | каталоги `%APPDATA%/AuctionPRO` по ТЗ §3 (`database/`, `files/…`, `backups/daily|manual`, `exports/`, `logs/`) |
| `src/db.rs` | SQLite: WAL, foreign_keys, накат миграций, quick_check |
| `src/logger.rs` | файловый журнал `logs/app.log` |
| `src/backup.rs` | копии tar.gz (снимок БД backup API + files/), ежедневные/ручные, ротация 30/50, проверка целостности, восстановление с предохранительной копией |
| `src/commands/mod.rs` | хелперы PATCH-семантики, upsert дочерних записей, нормализация URL |
| `src/commands/auth.rs` | локальный профиль (схема users/user_settings сохранена), пароль опционален |
| `src/commands/lots.rs` | лоты/характеристики/оценка/примечания/торги+история/аналоги/избранное/архив/удаление с подтверждением |
| `src/commands/links.rs` | 3 дополнительных ссылки (§4.8) + внешние ресурсы (§4.7) |
| `src/commands/documents.rs` | загрузка из нативного диалога (sha256, лимит 50 МБ, whitelist форматов), открытие системным приложением, «показать в папке», мягкое удаление |
| `src/commands/reminders.rs` | напоминания (§6, §11) |
| `src/commands/system.rs` | сведения о хранилище, бэкапы, экспорт JSON, открытие ссылок в системном браузере |
| `migrations/001_init.sql` | копия схемы этапа 1 (без изменений — совместимость данных) |
| `migrations/002_desktop.sql` | `app_meta` + индексы |
| `icons/*` | сгенерированные иконки (32/128/256 + ICO) |

### React-интерфейс (`desktop/src/`)
| Файл | Назначение |
|---|---|
| `api.ts` | типизированные invoke-обёртки (контракт команд) |
| `types.ts`, `constants.ts` | типы строк БД; подписи/справочники этапа 1 |
| `App.tsx`, `main.tsx` | профиль → оболочка → hash-роутер; тема |
| `save.tsx` | глобальный индикатор автосохранения |
| `components/Shell.tsx` | боковая панель + верхняя панель (как в этапе 1, + пункт «Данные и копии») |
| `components/AuthScreen.tsx` | создание профиля / вход |
| `components/Dashboard.tsx`, `LotsTable.tsx` | рабочий стол, табличный режим |
| `components/LotPage.tsx` | карточка лота: все панели §4.1–4.10, автосохранение, документы/аналоги/ссылки, экспорт JSON, новые торги и история |
| `components/DataPage.tsx` | бэкапы: создание, список, проверка, восстановление, дата последней копии, перенос |
| `components/AutoSave.tsx` | debounce-автосохранение 700 мс |
| `styles/app.css` | **копия CSS этапа 1 без изменений** |

### Конфигурация
`package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`

## Прочее новое

| Файл | Назначение |
|---|---|
| `scripts/migrate_stage1_to_desktop.py` | миграция данных этапа 1 → desktop (проверен) |
| `.github/workflows/build-windows.yml` | сборка установщиков Windows в CI, публикация в Release |
| `docs/ARCHITECTURE-DESKTOP.md` | схемы старой/новой архитектуры, контракт команд, план миграции |
| `docs/BUILD.md` | запуск в разработке, сборка установщика, CI |
| `docs/BACKUP-TRANSFER.md` | бэкапы, облачная синхронизация, перенос на другой ПК |
| `docs/images/old-architecture.png`, `docs/images/new-architecture.png` | диаграммы архитектур |
| `docs/CHANGES.md` | этот файл |

## Изменённые

| Файл | Изменение |
|---|---|
| `README.md` | добавлены разделы desktop-версии и статусы этапа 2 |

## Не изменялись (специально)

`backend/**`, `frontend/**` — серверная версия этапа 1 остаётся рабочей и совместимой
(та же схема БД), это «путь отката» и база для будущей облачной версии.
