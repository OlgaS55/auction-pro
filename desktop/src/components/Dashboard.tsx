// Рабочий стол: статистика, поиск, создание лота, карточки (этап 1 сохранён).
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { STAGE_LABELS } from "../constants";
import type { LotRow } from "../types";
import { fmtArea, fmtMoney, statusChip } from "../ui";

function LotCard({ lot, onOpen }: { lot: LotRow; onOpen: () => void }) {
  const gain = lot.potential_gain;
  return (
    <div className="lot-card" onClick={onOpen}>
      <h3>{lot.title}</h3>
      <div className="meta">
        <span>{lot.region || "—"}</span>
        <span>{lot.land_category || "категория не указана"}</span>
        <span>{fmtArea(lot.area, lot.area_unit)}</span>
      </div>
      <div className="meta">
        <span>Кад. №: {lot.cadastral_number || "—"}</span>
        <span>Лот: {lot.lot_number || "—"}</span>
      </div>
      <div className="price-row">
        <div>
          <div className="hint">Начальная цена</div>
          <div className="price">{fmtMoney(lot.start_price)}</div>
        </div>
        <div>
          <div className="hint">Рыночная</div>
          <div className="price">{fmtMoney(lot.market_value)}</div>
        </div>
      </div>
      <div className="meta">
        <span>Торги: {lot.auction_date || lot.deadline_date || "дата не указана"}</span>
        <span>{STAGE_LABELS[lot.auction_stage || ""] || "—"}</span>
      </div>
      <div className="price-row">
        {statusChip(lot)}
        <span className={`gain ${gain != null && gain < 0 ? "neg" : ""}`}>
          {gain == null ? "" : "Разница: " + fmtMoney(gain)}
        </span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [lots, setLots] = useState<LotRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async (query: string) => {
    const d = await api.lotsList("active", query);
    setLots(d.lots);
    setLoading(false);
  }, []);

  useEffect(() => {
    load("");
  }, [load]);

  useEffect(() => {
    const t = window.setTimeout(() => load(q), 400);
    return () => window.clearTimeout(t);
  }, [q, load]);

  const createLot = async () => {
    const title = newTitle.trim();
    if (!title) return;
    const created = await api.lotCreate(title);
    location.hash = `#/lot/${created.lot.id}`;
  };

  const nearest = lots
    .map((l) => l.auction_date || l.deadline_date || l.start_date)
    .filter(Boolean)
    .sort()
    .slice(0, 5) as string[];

  return (
    <>
      <div className="stats-row">
        <div className="stat">
          <div className="num">{loading ? "…" : lots.length}</div>
          <div className="lbl">Активных лотов</div>
        </div>
        <div className="stat">
          <div className="num">{loading ? "…" : lots.filter((l) => l.is_favorite).length}</div>
          <div className="lbl">В избранном</div>
        </div>
        <div className="stat">
          <div className="num">{loading ? "…" : lots.filter((l) => l.analogs_count > 0).length}</div>
          <div className="lbl">С аналогами</div>
        </div>
        <div className="stat">
          <div className="num">{loading ? "…" : lots.filter((l) => l.documents_count > 0).length}</div>
          <div className="lbl">С документами</div>
        </div>
      </div>

      <div className="panel">
        <div className="row-actions">
          <input
            placeholder="Поиск: название, кадастровый номер, лот, регион, организатор…"
            style={{ maxWidth: 420 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="btn primary" onClick={() => setShowForm(!showForm)}>
            + Добавить лот
          </button>
          <a
            className="btn"
            href="#/lots"
            onClick={(e) => {
              e.preventDefault();
              location.hash = "#/lots";
            }}
          >
            Таблица
          </a>
        </div>
        {showForm && (
          <div style={{ marginTop: 10 }}>
            <div className="row-actions">
              <input
                placeholder="Название объекта, например: Земельный участок 12,3 га, Московская область"
                style={{ maxWidth: 480 }}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && createLot()}
              />
              <button className="btn primary" onClick={createLot}>
                Создать карточку
              </button>
            </div>
          </div>
        )}
        {loading ? (
          <div className="empty">Загрузка…</div>
        ) : lots.length ? (
          <div className="cards-grid" style={{ marginTop: 14 }}>
            {lots.map((l) => (
              <LotCard key={l.id} lot={l} onOpen={() => (location.hash = `#/lot/${l.id}`)} />
            ))}
          </div>
        ) : (
          <div className="empty">Пока нет лотов. Нажмите «+ Добавить лот», чтобы создать первую карточку.</div>
        )}
      </div>

      <div className="panel">
        <h2>Ближайшие даты торгов</h2>
        {nearest.length ? (
          nearest.map((d, i) => (
            <div className="meta" key={i}>
              {d}
            </div>
          ))
        ) : (
          <div className="hint">Даты торгов появятся при заполнении карточек.</div>
        )}
      </div>
    </>
  );
}
