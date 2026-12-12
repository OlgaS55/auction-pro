// Общие утилиты интерфейса (перенесены из app.js этапа 1).
import { api } from "./api";
import { ARCHIVE_LABELS, STATUS_LABELS } from "./constants";

export const num = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export const fmtMoney = (v: number | null | undefined) =>
  v == null
    ? "—"
    : new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(v) + " ₽";

export const fmtArea = (v: number | null | undefined, u?: string | null) =>
  v == null ? "—" : `${v} ${u || "га"}`;

// Ссылки открываются в системном браузере через Rust-команду (в Tauri
// target=_blank по умолчанию открыл бы внутренний webview).
export function openExternal(url: string) {
  api.openExternal(url).catch(() => window.open(url, "_blank"));
}

export function LinkA({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

export function statusChip(lot: {
  status?: string;
  archive_reason?: string | null;
  processing_status?: string | null;
}) {
  if (lot.status === "archived") {
    return (
      <span className="status-chip">
        В архиве: {ARCHIVE_LABELS[lot.archive_reason || ""] || "—"}
      </span>
    );
  }
  const s = lot.processing_status || "new";
  const cls = s === "ready" ? "green" : s === "analyzed" ? "blue" : s === "in_progress" ? "orange" : "";
  return <span className={`status-chip ${cls}`}>{STATUS_LABELS[s] || s}</span>;
}
