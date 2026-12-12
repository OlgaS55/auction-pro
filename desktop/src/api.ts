// Доступ к Rust-ядру через Tauri invoke. Сигнатуры повторяют REST-контракт
// этапа 1 (patch/put — частичное обновление явным набором полей).
import { invoke } from "@tauri-apps/api/core";
import type {
  AdditionalLink,
  Analog,
  Auction,
  AuctionHistoryItem,
  BackupInfo,
  DocumentItem,
  ExternalLink,
  Fields,
  FullLotPayload,
  LotRow,
  Reminder,
  Settings,
  SystemInfo,
  User,
} from "./types";

export interface Profile {
  user: User;
  settings: Settings;
}

async function call<T>(cmd: string, args?: Fields): Promise<T> {
  return invoke<T>(cmd, args ?? {});
}

const unwrap = <K extends string, T>(key: K) => (data: Record<K, T>) => data[key];

export const api = {
  // ── Профиль (локальный пользователь) ──
  profileStatus: () => call<{ exists: boolean; user: User | null; settings: Settings | null }>("profile_status"),
  createProfile: (login: string, displayName: string | null, password: string | null) =>
    call<{ ok: boolean; user: User; settings: Settings }>("create_profile", {
      login,
      displayName,
      password,
    }),
  login: (login: string, password: string) =>
    call<{ ok: boolean; user: User; settings: Settings }>("login", { login, password }),
  getMe: () => call<{ user: User; settings: Settings }>("get_me"),
  updateSettings: (fields: Fields) =>
    call<{ settings: Settings }>("update_settings", { fields }).then(unwrap("settings")),
  lockApp: () => call<{ ok: boolean }>("lock_app"),

  // ── Лоты ──
  lotsList: (status: string, q = "") =>
    call<{ lots: LotRow[]; total: number }>("lots_list", { status, q }),
  lotCreate: (title: string) => call<FullLotPayload>("lot_create", { title }),
  lotGet: (id: number) => call<FullLotPayload>("lot_get", { id }),
  lotPatch: (id: number, fields: Fields) => call<FullLotPayload>("lot_patch", { id, fields }),
  propertiesPatch: (id: number, fields: Fields) =>
    call<{ properties: Fields }>("properties_patch", { id, fields }),
  valuationPatch: (id: number, fields: Fields) =>
    call<{ valuation: Fields }>("valuation_patch", { id, fields }),
  valuationRecalc: (id: number) => call<{ valuation: Fields }>("valuation_recalc", { id }),
  notesPut: (id: number, body: string) => call<{ ok: boolean; updated_at: string }>("notes_put", { id, body }),
  auctionCreate: (lotId: number, fields: Fields) =>
    call<FullLotPayload>("auction_create", { lotId, fields }),
  auctionPatch: (id: number, fields: Fields) => call<{ auction: Auction }>("auction_patch", { id, fields }),
  auctionHistory: (lotId: number) =>
    call<{ history: AuctionHistoryItem[] }>("auction_history", { lotId }),
  analogCreate: (lotId: number, fields: Fields) =>
    call<{ analog: Analog }>("analog_create", { lotId, fields }),
  analogPatch: (id: number, fields: Fields) => call<{ analog: Analog }>("analog_patch", { id, fields }),
  analogDelete: (id: number) => call<{ ok: boolean }>("analog_delete", { id }),
  favoriteSet: (lotId: number, value: boolean) =>
    call<{ ok: boolean; is_favorite: boolean }>("favorite_set", { lotId, value }),
  lotArchive: (lotId: number, reason: string) => call<FullLotPayload>("lot_archive", { lotId, reason }),
  lotRestore: (lotId: number) => call<FullLotPayload>("lot_restore", { lotId }),
  lotDelete: (id: number, confirm: string) => call<{ ok: boolean }>("lot_delete", { id, confirm }),

  // ── Ссылки ──
  additionalLinksList: (lotId: number) =>
    call<{ links: AdditionalLink[] }>("additional_links_list", { lotId }),
  additionalLinkPatch: (lotId: number, position: number, fields: Fields) =>
    call<{ link: AdditionalLink }>("additional_link_patch", { lotId, position, fields }),
  additionalLinkAdd: (lotId: number, fields: Fields) =>
    call<{ link: AdditionalLink }>("additional_link_add", { lotId, fields }),
  additionalLinkDelete: (lotId: number, position: number) =>
    call<{ ok: boolean }>("additional_link_delete", { lotId, position }),
  externalLinksList: (lotId: number) =>
    call<{ links: ExternalLink[] }>("external_links_list", { lotId }),
  externalLinkCreate: (lotId: number, fields: Fields) =>
    call<{ link: ExternalLink }>("external_link_create", { lotId, fields }),
  externalLinkPatch: (id: number, fields: Fields) =>
    call<{ link: ExternalLink }>("external_link_patch", { id, fields }),
  externalLinkDelete: (id: number) => call<{ ok: boolean }>("external_link_delete", { id }),

  // ── Документы ──
  documentUpload: (lotId: number, category: string, sourcePath: string) =>
    call<{ document: DocumentItem }>("document_upload", { lotId, category, sourcePath }),
  documentsList: (lotId: number) => call<{ documents: DocumentItem[] }>("documents_list", { lotId }),
  documentOpen: (docId: number) => call<{ ok: boolean }>("document_open", { docId }),
  documentReveal: (docId: number) => call<{ ok: boolean }>("document_reveal", { docId }),
  documentDelete: (docId: number) => call<{ ok: boolean }>("document_delete", { docId }),

  // ── Напоминания ──
  remindersList: () => call<{ reminders: Reminder[] }>("reminders_list"),
  reminderCreate: (fields: Fields) => call<{ reminder: Reminder }>("reminder_create", { fields }),
  reminderPatch: (id: number, fields: Fields) => call<{ reminder: Reminder }>("reminder_patch", { id, fields }),
  reminderDelete: (id: number) => call<{ ok: boolean }>("reminder_delete", { id }),

  // ── Система, резервные копии, экспорт ──
  systemInfo: () => call<SystemInfo>("system_info"),
  backupCreate: (kind: string) =>
    call<{ ok: boolean; backup: { file: string; size_bytes: number; kind: string } }>("backup_create", { kind }),
  backupsList: () =>
    call<{ backups: BackupInfo[]; last_backup_at: string | null; db_path: string; files_dir: string }>(
      "backups_list",
    ),
  backupVerify: (file: string) =>
    call<{ ok: boolean; db_check: string; entries: number; detail: string }>("backup_verify", { file }),
  backupRestore: (file: string) =>
    call<{ ok: boolean; restored_db: boolean; restored_files: number; pre_restore: string | null }>(
      "backup_restore",
      { file },
    ),
  exportLotJson: (lotId: number) => call<{ path: string }>("export_lot_json", { lotId }),
  openExternal: (url: string) => call<{ ok: boolean }>("open_external", { url }),
  openPath: (path: string) => call<{ ok: boolean }>("open_path", { path }),
};
