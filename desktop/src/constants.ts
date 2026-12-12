// Справочники и подписи интерфейса (перенесены из app.js этапа 1 без изменений).
export const STATUS_LABELS: Record<string, string> = {
  new: "Новый",
  in_progress: "В работе",
  analyzed: "Проанализирован",
  ready: "Готов к торгам",
};

export const STAGE_LABELS: Record<string, string> = {
  primary: "Первичные торги",
  repeated: "Повторные торги",
  public_offer: "Публичное предложение",
  completed: "Завершённые торги",
  cancelled: "Отменённые торги",
};

export const AUCTION_STATUS_LABELS: Record<string, string> = {
  planned: "Запланированы",
  active: "Идут",
  finished: "Завершены",
  cancelled: "Отменены",
};

export const ARCHIVE_LABELS: Record<string, string> = {
  sold: "Продан",
  not_interesting: "Не интересует",
  cancelled: "Торги отменены",
  finished: "Торги завершены",
};

export const DOC_CATEGORIES: Record<string, string> = {
  tender_docs: "Документы торгов",
  extracts: "Выписки",
  reports: "Отчёты",
  photos: "Фотографии",
  legal: "Юридические документы",
  other: "Прочее",
};

export const SERVICE_TYPES: Record<string, string> = {
  nspd: "НСПД",
  avito: "Авито",
  cian: "ЦИАН",
  rosreestr: "Росреестр",
  etp: "Электронная торговая площадка",
  maps: "Картографический сервис",
  other: "Другое",
};

// Раздел навигации (зарезервированные этапы 3–7 сохранены как в ТЗ)
export interface NavItem {
  key: string;
  label: string;
  badge?: string;
  hash?: string;
}

export const NAV: NavItem[] = [
  { key: "dashboard", label: "Рабочий стол", hash: "#/" },
  { key: "lots", label: "Мои лоты", hash: "#/lots" },
  { key: "map", label: "Карта объектов", badge: "этап 5" },
  { key: "calendar", label: "Календарь аукционов", badge: "этап 5" },
  { key: "analytics", label: "Аналитика и сравнение", badge: "этап 4" },
  { key: "favorites", label: "Избранное", badge: "этап 3" },
  { key: "archive", label: "Архив", badge: "этап 3" },
  { key: "data", label: "Данные и копии", hash: "#/data" },
  { key: "settings", label: "Настройки", badge: "этап 7" },
];
