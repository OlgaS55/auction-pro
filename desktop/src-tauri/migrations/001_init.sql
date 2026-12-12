-- Миграция 001: базовая схема «Аукцион PRO» (этап 1)
-- Все сущности из ТЗ §15. Даты — ISO-текст (YYYY-MM-DD), деньги — REAL (руб.).

CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    login         TEXT NOT NULL UNIQUE,
    email         TEXT,
    display_name  TEXT,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE user_settings (
    user_id             INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme               TEXT    NOT NULL DEFAULT 'light',
    locale              TEXT    NOT NULL DEFAULT 'ru',
    notify_before_hours INTEGER NOT NULL DEFAULT 24,
    extra_json          TEXT    NOT NULL DEFAULT '{}',
    updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Лоты ──────────────────────────────────────────────────────────────
CREATE TABLE lots (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title             TEXT    NOT NULL,
    lot_number        TEXT,
    tender_number     TEXT,
    organizer         TEXT,
    platform          TEXT,
    source_url        TEXT,
    description       TEXT,
    property_type     TEXT,
    processing_status TEXT    NOT NULL DEFAULT 'new',   -- new|in_progress|analyzed|ready
    status            TEXT    NOT NULL DEFAULT 'active',-- active|archived
    created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_lots_user_status ON lots(user_id, status);

CREATE TABLE lot_properties (
    lot_id           INTEGER PRIMARY KEY REFERENCES lots(id) ON DELETE CASCADE,
    land_category    TEXT,        -- категория земель
    vri              TEXT,        -- вид разрешённого использования
    cadastral_number TEXT,
    area             REAL,
    area_unit        TEXT NOT NULL DEFAULT 'га',
    address          TEXT,
    region           TEXT,
    district         TEXT,
    locality         TEXT,
    latitude         REAL,
    longitude        REAL,
    cadastral_value  REAL,
    encumbrances     TEXT,        -- ограничения и обременения
    extra_json       TEXT NOT NULL DEFAULT '{}',  -- дополнительные характеристики
    updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_props_cadastral ON lot_properties(cadastral_number);

-- ── Аукционы (несколько торгов на один объект + история) ─────────────
CREATE TABLE auctions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id        INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    start_date    TEXT,   -- дата начала торгов
    deadline_date TEXT,   -- окончание приёма заявок
    auction_date  TEXT,   -- дата проведения аукциона
    auction_time  TEXT,   -- время проведения
    start_price   REAL,   -- начальная цена
    bid_step      REAL,   -- шаг аукциона
    deposit       REAL,   -- размер задатка
    stage         TEXT    NOT NULL DEFAULT 'primary', -- primary|repeated|public_offer|completed|cancelled
    status        TEXT    NOT NULL DEFAULT 'planned', -- planned|active|finished|cancelled
    platform_url  TEXT,   -- ссылка на торговую площадку
    is_current    INTEGER NOT NULL DEFAULT 1,         -- актуальные торги объекта
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_auctions_lot ON auctions(lot_id);
CREATE INDEX idx_auctions_dates ON auctions(start_date, deadline_date, auction_date);

CREATE TABLE auction_history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id     INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    auction_id INTEGER REFERENCES auctions(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,       -- created|updated|deleted|stage_changed|status_changed
    old_value  TEXT,
    new_value  TEXT,
    comment    TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_auction_history_lot ON auction_history(lot_id);

-- ── Рыночная оценка ───────────────────────────────────────────────────
CREATE TABLE valuations (
    lot_id           INTEGER PRIMARY KEY REFERENCES lots(id) ON DELETE CASCADE,
    market_value     REAL,       -- предполагаемая рыночная стоимость
    price_per_sotka  REAL,       -- цена за сотку
    price_per_hectare REAL,      -- цена за гектар
    analog_avg       REAL,       -- средняя цена аналогов
    analog_min       REAL,
    analog_max       REAL,
    valued_at        TEXT,       -- дата оценки
    comment          TEXT,
    updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Аналогичные объекты ───────────────────────────────────────────────
CREATE TABLE analogs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id          INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    title           TEXT,
    listing_url     TEXT,        -- ссылка на объявление (Авито/ЦИАН и др.)
    area            REAL,
    area_unit       TEXT NOT NULL DEFAULT 'сот',
    price           REAL,
    price_per_sotka REAL,
    location        TEXT,
    land_category   TEXT,
    vri             TEXT,
    comment         TEXT,
    checked_at      TEXT,        -- дата проверки актуальности
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_analogs_lot ON analogs(lot_id);

-- ── Внешние ресурсы (системные, §4.7) ────────────────────────────────
CREATE TABLE external_links (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id       INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    service_type TEXT NOT NULL DEFAULT 'other', -- nspd|avito|cian|rosreestr|etp|maps|other
    title        TEXT,
    url          TEXT NOT NULL,
    comment      TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_external_links_lot ON external_links(lot_id);

-- ── Дополнительные ссылки (§4.8 — ОБЯЗАТЕЛЬНО) ───────────────────────
-- Ровно 3 первоначальных независимых поля (позиции 1..3) создаются при
-- создании лота. Расширение: позиции 4+ добавляются через API.
CREATE TABLE additional_links (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id     INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    title      TEXT,
    url        TEXT,
    comment    TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(lot_id, position)
);

-- ── Примечания (автосохраняемый текст карточки) ──────────────────────
CREATE TABLE notes (
    lot_id     INTEGER PRIMARY KEY REFERENCES lots(id) ON DELETE CASCADE,
    body       TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Документы и фотографии (файлы на диске, метаданные здесь) ────────
CREATE TABLE documents (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    lot_id        INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    category      TEXT NOT NULL DEFAULT 'other', -- tender_docs|extracts|reports|photos|legal|other
    original_name TEXT NOT NULL,
    stored_path   TEXT NOT NULL,                 -- относительный путь внутри data/uploads/
    mime_type     TEXT,
    size_bytes    INTEGER,
    sha256        TEXT,
    is_deleted    INTEGER NOT NULL DEFAULT 0,    -- мягкое удаление
    uploaded_at   TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at    TEXT
);
CREATE INDEX idx_documents_lot ON documents(lot_id);

-- ── Напоминания и уведомления ────────────────────────────────────────
CREATE TABLE reminders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lot_id      INTEGER REFERENCES lots(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    due_at      TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'custom', -- auction_start|deadline|auction_date|deposit|custom
    is_done     INTEGER NOT NULL DEFAULT 0,
    notified_at TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reminders_user_due ON reminders(user_id, due_at);

CREATE TABLE notifications (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type         TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    is_read      INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read);

-- ── Избранное и архив (§10) ──────────────────────────────────────────
CREATE TABLE favorites (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lot_id     INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, lot_id)
);

CREATE TABLE archive (
    lot_id      INTEGER PRIMARY KEY REFERENCES lots(id) ON DELETE CASCADE,
    reason      TEXT, -- sold|not_interesting|cancelled|finished
    archived_at TEXT NOT NULL DEFAULT (datetime('now'))
);
