// Общие типы данных «Аукцион PRO» (структуры из БД, этап 1 — сохранены полностью).

export interface User {
  id: number;
  login: string;
  email: string | null;
  display_name: string;
}

export interface Settings {
  theme: string;
  locale: string;
  notify_before_hours: number;
}

export interface Lot {
  id: number;
  user_id: number;
  title: string;
  lot_number: string | null;
  tender_number: string | null;
  organizer: string | null;
  platform: string | null;
  source_url: string | null;
  description: string | null;
  property_type: string | null;
  processing_status: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface Properties {
  lot_id: number;
  land_category: string | null;
  vri: string | null;
  cadastral_number: string | null;
  area: number | null;
  area_unit: string | null;
  address: string | null;
  region: string | null;
  district: string | null;
  locality: string | null;
  latitude: number | null;
  longitude: number | null;
  cadastral_value: number | null;
  encumbrances: string | null;
  extra_json: string | null;
  updated_at: string;
}

export interface Valuation {
  lot_id: number;
  market_value: number | null;
  price_per_sotka: number | null;
  price_per_hectare: number | null;
  analog_avg: number | null;
  analog_min: number | null;
  analog_max: number | null;
  valued_at: string | null;
  comment: string | null;
  updated_at: string;
}

export interface Auction {
  id: number;
  lot_id: number;
  start_date: string | null;
  deadline_date: string | null;
  auction_date: string | null;
  auction_time: string | null;
  start_price: number | null;
  bid_step: number | null;
  deposit: number | null;
  stage: string;
  status: string;
  platform_url: string | null;
  is_current: number;
  created_at: string;
  updated_at: string;
}

export interface AuctionHistoryItem {
  id: number;
  lot_id: number;
  auction_id: number | null;
  event_type: string;
  old_value: string | null;
  new_value: string | null;
  comment: string | null;
  created_at: string;
}

export interface Analog {
  id: number;
  lot_id: number;
  title: string | null;
  listing_url: string | null;
  area: number | null;
  area_unit: string | null;
  price: number | null;
  price_per_sotka: number | null;
  location: string | null;
  land_category: string | null;
  vri: string | null;
  comment: string | null;
  checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExternalLink {
  id: number;
  lot_id: number;
  service_type: string;
  title: string | null;
  url: string;
  comment: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdditionalLink {
  id: number;
  lot_id: number;
  position: number;
  title: string | null;
  url: string | null;
  comment: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentItem {
  id: number;
  lot_id: number;
  category: string;
  original_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  sha256: string | null;
  uploaded_at: string;
}

export interface Reminder {
  id: number;
  user_id: number;
  lot_id: number | null;
  title: string;
  due_at: string;
  kind: string;
  is_done: number;
  notified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LotRow {
  id: number;
  title: string;
  lot_number: string | null;
  tender_number: string | null;
  organizer: string | null;
  platform: string | null;
  processing_status: string;
  status: string;
  created_at: string;
  updated_at: string;
  region: string | null;
  district: string | null;
  locality: string | null;
  cadastral_number: string | null;
  area: number | null;
  area_unit: string | null;
  land_category: string | null;
  latitude: number | null;
  longitude: number | null;
  market_value: number | null;
  start_price: number | null;
  auction_date: string | null;
  deadline_date: string | null;
  start_date: string | null;
  auction_stage: string | null;
  auction_status: string | null;
  analogs_count: number;
  documents_count: number;
  is_favorite: number;
  archive_reason: string | null;
  potential_gain: number | null;
}

export interface FullLotPayload {
  lot: Lot;
  properties: Partial<Properties>;
  valuation: Partial<Valuation>;
  notes: string;
  auctions: Auction[];
  analogs: Analog[];
  external_links: ExternalLink[];
  additional_links: AdditionalLink[];
  documents: DocumentItem[];
  is_favorite: boolean;
  archive: { lot_id: number; reason: string; archived_at: string } | null;
  potential_gain: number | null;
}

export interface BackupInfo {
  file: string;
  path: string;
  size_bytes: number;
  kind: string;
  created_at: string;
}

export interface SystemInfo {
  ok: boolean;
  app: string;
  version: string;
  stage: string;
  data_dir: string;
  db_path: string;
  files_dir: string;
  backups_dir: string;
  exports_dir: string;
  logs_dir: string;
  db_size_bytes: number;
  lots_count: number;
  last_backup_at: string | null;
}

export type Fields = Record<string, unknown>;
