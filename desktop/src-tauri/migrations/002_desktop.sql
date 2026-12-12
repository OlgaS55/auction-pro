-- Миграция 002: desktop-версия.
-- app_meta — служебные пары ключ/значение (активный локальный профиль,
-- дата последнего резервного копирования, прочее состояние приложения).

CREATE TABLE IF NOT EXISTS app_meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);

-- Полезные индексы для локальных выборок (схема этапа 1 сохранена без изменений).
CREATE INDEX IF NOT EXISTS idx_lots_updated_at ON lots(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_lots_processing_status ON lots(processing_status);
CREATE INDEX IF NOT EXISTS idx_auction_history_lot_id ON auction_history(lot_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_documents_lot_active ON documents(lot_id, is_deleted);
