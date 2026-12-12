// «Мои лоты»: табличный режим с фильтром активные/архив (этап 1 сохранён).
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { LotRow } from "../types";
import { fmtArea, fmtMoney, statusChip } from "../ui";

export default function LotsTable({ archived }: { archived: boolean }) {
  const [lots, setLots] = useState<LotRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const d = await api.lotsList(archived ? "archived" : "active");
    setLots(d.lots);
    setLoading(false);
  }, [archived]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="row-actions">
        <a
          className="btn"
          href="#/lots"
          onClick={(e) => {
            e.preventDefault();
            location.hash = "#/lots";
          }}
          style={archived ? {} : { opacity: 0.5 }}
        >
          Активные
        </a>
        <a
          className="btn"
          href="#/lots/archived"
          onClick={(e) => {
            e.preventDefault();
            location.hash = "#/lots/archived";
          }}
          style={archived ? { opacity: 0.5 } : {}}
        >
          Архив
        </a>
        <a
          className="btn"
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            location.hash = "#/";
          }}
        >
          Карточки
        </a>
      </div>
      {loading ? (
        <div className="empty">Загрузка…</div>
      ) : lots.length ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Название</th>
                <th>Регион</th>
                <th>Кад. №</th>
                <th>Площадь</th>
                <th>Начальная цена</th>
                <th>Рыночная</th>
                <th>Разница</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr
                  key={l.id}
                  className="clickable"
                  onClick={() => (location.hash = `#/lot/${l.id}`)}
                >
                  <td>{l.title}</td>
                  <td>{l.region || "—"}</td>
                  <td>{l.cadastral_number || "—"}</td>
                  <td>{fmtArea(l.area, l.area_unit)}</td>
                  <td>{fmtMoney(l.start_price)}</td>
                  <td>{fmtMoney(l.market_value)}</td>
                  <td>{l.potential_gain == null ? "—" : fmtMoney(l.potential_gain)}</td>
                  <td>{statusChip(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">Нет лотов в этом разделе</div>
      )}
    </>
  );
}
