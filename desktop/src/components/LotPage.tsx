// Карточка лота — все панели §4.1–§4.10 этапа 1, автосохранение каждого поля.
import { useCallback, useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { ARCHIVE_LABELS, AUCTION_STATUS_LABELS, DOC_CATEGORIES, SERVICE_TYPES, STAGE_LABELS } from "../constants";
import { useSave } from "../save";
import type { AdditionalLink, DocumentItem, FullLotPayload } from "../types";
import { fmtArea, fmtMoney, LinkA, num } from "../ui";
import { statusChip } from "../ui";
import { AutoField, AutoTextarea, useAutoSave } from "./AutoSave";

export default function LotPage({ id }: { id: number }) {
  const [card, setCard] = useState<FullLotPayload | null>(null);
  const [notFound, setNotFound] = useState(false);

  const reload = useCallback(async () => {
    try {
      setCard(await api.lotGet(id));
    } catch {
      setNotFound(true);
    }
  }, [id]);

  useEffect(() => {
    reload();
  }, [reload]);

  if (notFound) {
    location.hash = "#/";
    return null;
  }
  if (!card) return <div className="empty">Загрузка…</div>;

  return <LotPageInner id={id} card={card} reload={reload} />;
}

function LotPageInner({
  id,
  card,
  reload,
}: {
  id: number;
  card: FullLotPayload;
  reload: () => void;
}) {
  const { setState } = useSave();
  const { lot } = card;
  const p = card.properties;
  const v = card.valuation;
  const auction = card.auctions.find((a) => a.is_current) || card.auctions[0];
  const links = [...card.additional_links].sort((a, b) => a.position - b.position);

  const lotPatch = (fields: Record<string, unknown>) => api.lotPatch(id, fields);
  const propsPatch = (fields: Record<string, unknown>) => api.propertiesPatch(id, fields);
  const valPatch = (fields: Record<string, unknown>) => api.valuationPatch(id, fields);
  const auctionPatch = auction
    ? (fields: Record<string, unknown>) => api.auctionPatch(auction.id, fields)
    : null;
  const guarded = (fn: (v: string) => Promise<unknown>) => (value: string) => fn(value);

  // ── Документы ──
  const [docCategory, setDocCategory] = useState("other");
  const pickAndUpload = async () => {
    const file = await openDialog({ multiple: false, title: "Выберите документ или фото" });
    if (!file || typeof file !== "string") return;
    setState("saving");
    try {
      await api.documentUpload(id, docCategory, file);
      setState("ok");
      reload();
    } catch (e) {
      setState("error");
      alert(String(e).replace(/^.*?: /, ""));
    }
  };

  // ── Аналоги (форма добавления) ──
  const [an, setAn] = useState({ title: "", url: "", area: "", price: "", location: "" });
  const addAnalog = async () => {
    if (!an.title.trim() && !an.url.trim()) return alert("Укажите название или ссылку на объявление");
    try {
      await api.analogCreate(id, {
        title: an.title.trim() || null,
        listing_url: an.url.trim() || null,
        area: num(an.area),
        price: num(an.price),
        location: an.location.trim() || null,
        checked_at: new Date().toISOString().slice(0, 10),
      });
      setAn({ title: "", url: "", area: "", price: "", location: "" });
      reload();
    } catch (e) {
      alert(String(e).replace(/^.*?: /, ""));
    }
  };

  // ── Внешние ресурсы (форма добавления) ──
  const [ex, setEx] = useState({ type: "nspd", title: "", url: "" });
  const addExternal = async () => {
    if (!ex.url.trim()) return alert("Укажите URL");
    try {
      await api.externalLinkCreate(id, {
        service_type: ex.type,
        title: ex.title.trim() || null,
        url: ex.url.trim(),
      });
      setEx({ type: "nspd", title: "", url: "" });
      reload();
    } catch (e) {
      alert(String(e).replace(/^.*?: /, ""));
    }
  };

  return (
    <>
      <div className="panel">
        <div className="row-actions">
          <button
            className="btn"
            onClick={async (e) => {
              const isFav = (e.target as HTMLButtonElement).textContent?.includes("★");
              await api.favoriteSet(id, !isFav);
              reload();
            }}
          >
            {card.is_favorite ? "★ В избранном" : "☆ В избранное"}
          </button>
          {lot.status === "active" ? (
            <>
              <ArchiveControls id={id} />
            </>
          ) : (
            <button
              className="btn"
              onClick={async () => {
                await api.lotRestore(id);
                reload();
              }}
            >
              Восстановить из архива
            </button>
          )}
          <button
            className="btn danger"
            onClick={async () => {
              if (
                !confirm(
                  "Удалить лот ПОЛНОСТЬЮ вместе с файлами? Это действие нельзя отменить.\nРекомендуем сначала отправить лот в архив.",
                )
              )
                return;
              try {
                await api.lotDelete(id, "DELETE");
                location.hash = "#/";
              } catch (e) {
                alert(String(e).replace(/^.*?: /, ""));
              }
            }}
          >
            Удалить лот
          </button>
          <button
            className="btn"
            onClick={async () => {
              try {
                const r = await api.exportLotJson(id);
                alert("Карточка экспортирована:\n" + r.path);
              } catch (e) {
                alert(String(e).replace(/^.*?: /, ""));
              }
            }}
            title="Выгрузка карточки в JSON в папку exports"
          >
            Экспорт JSON
          </button>
          {statusChip({ ...lot, archive_reason: card.archive?.reason })}
        </div>
      </div>

      <div className="panel">
        <h2>4.1 Основная информация</h2>
        <div className="form-grid">
          <AutoField label="Название объекта" value={lot.title} save={guarded((t) => lotPatch({ title: t.trim() || "Без названия" }))} />
          <AutoField label="Номер лота" value={lot.lot_number} save={guarded((t) => lotPatch({ lot_number: t.trim() || null }))} />
          <AutoField label="Номер торгов" value={lot.tender_number} save={guarded((t) => lotPatch({ tender_number: t.trim() || null }))} />
          <AutoField label="Организатор торгов" value={lot.organizer} save={guarded((t) => lotPatch({ organizer: t.trim() || null }))} />
          <AutoField label="Электронная торговая площадка" value={lot.platform} save={guarded((t) => lotPatch({ platform: t.trim() || null }))} />
          <AutoField label="Ссылка на первоисточник" value={lot.source_url} save={guarded((t) => lotPatch({ source_url: t.trim() || null }))} />
          <AutoField label="Тип недвижимости" value={lot.property_type} save={guarded((t) => lotPatch({ property_type: t.trim() || null }))} />
          {auctionPatch && (
            <AutoField
              label="Ссылка на торговую площадку"
              value={auction.platform_url}
              save={guarded((t) => auctionPatch({ platform_url: t.trim() || null }))}
            />
          )}
        </div>
      </div>

      <div className="panel">
        <h2>4.2 Характеристики объекта</h2>
        <div className="form-grid">
          <AutoField label="Категория земель" value={p.land_category} save={guarded((t) => propsPatch({ land_category: t.trim() || null }))} />
          <AutoField label="Вид разрешённого использования (ВРИ)" value={p.vri} save={guarded((t) => propsPatch({ vri: t.trim() || null }))} />
          <AutoField label="Кадастровый номер" value={p.cadastral_number} save={guarded((t) => propsPatch({ cadastral_number: t.trim() || null }))} />
          <AutoField label="Площадь" value={p.area} type="number" step="any" save={guarded((t) => propsPatch({ area: num(t) }))} />
          <AutoField label="Единица площади (га / сот)" value={p.area_unit} save={guarded((t) => propsPatch({ area_unit: t.trim() || "га" }))} />
          <AutoField label="Адрес" value={p.address} save={guarded((t) => propsPatch({ address: t.trim() || null }))} />
          <AutoField label="Регион" value={p.region} save={guarded((t) => propsPatch({ region: t.trim() || null }))} />
          <AutoField label="Район" value={p.district} save={guarded((t) => propsPatch({ district: t.trim() || null }))} />
          <AutoField label="Населённый пункт" value={p.locality} save={guarded((t) => propsPatch({ locality: t.trim() || null }))} />
          <AutoField label="Координаты: широта" value={p.latitude} type="number" step="any" save={guarded((t) => propsPatch({ latitude: num(t) }))} />
          <AutoField label="Координаты: долгота" value={p.longitude} type="number" step="any" save={guarded((t) => propsPatch({ longitude: num(t) }))} />
          <AutoField label="Кадастровая стоимость" value={p.cadastral_value} type="number" step="any" save={guarded((t) => propsPatch({ cadastral_value: num(t) }))} />
        </div>
        <div className="field" style={{ marginTop: 8 }}>
          <label>
            Ограничения и обременения
            <AutoTextarea value={p.encumbrances} save={guarded((t) => propsPatch({ encumbrances: t || null }))} />
          </label>
        </div>
        <div className="hint">
          Автоматическое получение данных из внешних источников (НСПД и др.) — этап 6; ручное заполнение уже работает.
        </div>
      </div>

      <div className="panel">
        <h2>4.4 Информация об аукционе</h2>
        {auctionPatch && auction ? (
          <>
            <div className="form-grid">
              <AutoField label="Дата начала торгов" value={auction.start_date} type="date" save={guarded((t) => auctionPatch({ start_date: t || null }))} />
              <AutoField label="Окончание приёма заявок" value={auction.deadline_date} type="date" save={guarded((t) => auctionPatch({ deadline_date: t || null }))} />
              <AutoField label="Дата проведения аукциона" value={auction.auction_date} type="date" save={guarded((t) => auctionPatch({ auction_date: t || null }))} />
              <AutoField label="Время проведения" value={auction.auction_time} type="time" save={guarded((t) => auctionPatch({ auction_time: t || null }))} />
              <AutoField label="Начальная цена" value={auction.start_price} type="number" step="any" save={guarded((t) => auctionPatch({ start_price: num(t) }))} />
              <AutoField label="Шаг аукциона" value={auction.bid_step} type="number" step="any" save={guarded((t) => auctionPatch({ bid_step: num(t) }))} />
              <AutoField label="Размер задатка" value={auction.deposit} type="number" step="any" save={guarded((t) => auctionPatch({ deposit: num(t) }))} />
            </div>
            <div className="row-actions" style={{ marginTop: 10 }}>
              <label className="hint">Этап:</label>
              <select
                style={{ width: "auto" }}
                value={auction.stage}
                onChange={(e) => auctionPatch({ stage: e.target.value }).then(() => reload()).catch(() => setState("error"))}
              >
                {Object.entries(STAGE_LABELS).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </select>
              <label className="hint">Статус:</label>
              <select
                style={{ width: "auto" }}
                value={auction.status}
                onChange={(e) => auctionPatch({ status: e.target.value }).then(() => reload()).catch(() => setState("error"))}
              >
                {Object.entries(AUCTION_STATUS_LABELS).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </select>
              <span className="hint">История торгов сохраняется автоматически; новые торги добавляются ниже.</span>
            </div>
            <AuctionExtra id={id} onReload={reload} />
          </>
        ) : (
          <div className="empty">Торги не найдены</div>
        )}
      </div>

      <div className="panel">
        <h2>4.5 Рыночная оценка</h2>
        <div className="form-grid">
          <AutoField label="Предполагаемая рыночная стоимость" value={v.market_value} type="number" step="any" save={guarded((t) => valPatch({ market_value: num(t) }))} />
          <AutoField label="Цена за сотку" value={v.price_per_sotka} type="number" step="any" save={guarded((t) => valPatch({ price_per_sotka: num(t) }))} />
          <AutoField label="Цена за гектар" value={v.price_per_hectare} type="number" step="any" save={guarded((t) => valPatch({ price_per_hectare: num(t) }))} />
          <AutoField label="Дата оценки" value={v.valued_at} type="date" save={guarded((t) => valPatch({ valued_at: t || null }))} />
        </div>
        <div className="row-actions" style={{ marginTop: 8 }}>
          <button
            className="btn small"
            onClick={async () => {
              setState("saving");
              try {
                await api.valuationRecalc(id);
                setState("ok");
                reload();
              } catch {
                setState("error");
              }
            }}
          >
            Пересчитать по аналогам ({card.analogs.length})
          </button>
          <span className="hint">Средняя/мин/макс аналогов и цена за сотку/гектар пересчитываются автоматически.</span>
        </div>
        {v.analog_avg != null && (
          <div className="hint" style={{ marginTop: 6 }}>
            По аналогам: средняя {fmtMoney(v.analog_avg)} · мин {fmtMoney(v.analog_min)} · макс {fmtMoney(v.analog_max)}
          </div>
        )}
      </div>

      <div className="panel">
        <h2>
          4.8 Дополнительные ссылки <span className="hint">— три независимых универсальных поля</span>
        </h2>
        <div>
          {links.map((l) => (
            <AdditionalLinkRow key={l.position} link={l} lotId={id} onReload={reload} />
          ))}
        </div>
        <div className="hint">
          Каждое поле независимо: можно вставить любую ссылку, очистить, открыть в системном браузере. Ссылки
          сохраняются в карточке лота.
        </div>
      </div>

      <div className="panel">
        <h2>4.9 Примечания</h2>
        <AutoTextarea
          value={card.notes}
          placeholder="Заметки, анализ объекта, юридические замечания, риски, планируемые действия…"
          save={guarded((t) => api.notesPut(id, t))}
        />
        <div className="hint">Сохраняется автоматически.</div>
      </div>

      <div className="panel">
        <h2>4.10 Документы и фотографии</h2>
        <div className="row-actions">
          <select style={{ width: "auto" }} value={docCategory} onChange={(e) => setDocCategory(e.target.value)}>
            {Object.entries(DOC_CATEGORIES).map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
          </select>
          <button className="btn primary" onClick={pickAndUpload}>
            Выбрать файл и загрузить…
          </button>
        </div>
        <div>
          {card.documents.length ? (
            card.documents.map((d) => <DocRow key={d.id} doc={d} onReload={reload} />)
          ) : (
            <div className="empty">Файлы не прикреплены</div>
          )}
        </div>
      </div>

      <div className="panel">
        <h2>4.6 Аналогичные объекты</h2>
        <div className="form-grid">
          <div className="field">
            <label>Название</label>
            <input value={an.title} onChange={(e) => setAn({ ...an, title: e.target.value })} />
          </div>
          <div className="field">
            <label>Ссылка на объявление</label>
            <input placeholder="avito.ru / cian.ru …" value={an.url} onChange={(e) => setAn({ ...an, url: e.target.value })} />
          </div>
          <div className="field">
            <label>Площадь</label>
            <input type="number" step="any" value={an.area} onChange={(e) => setAn({ ...an, area: e.target.value })} />
          </div>
          <div className="field">
            <label>Цена</label>
            <input type="number" step="any" value={an.price} onChange={(e) => setAn({ ...an, price: e.target.value })} />
          </div>
          <div className="field">
            <label>Местоположение</label>
            <input value={an.location} onChange={(e) => setAn({ ...an, location: e.target.value })} />
          </div>
        </div>
        <button className="btn primary" style={{ marginTop: 8 }} onClick={addAnalog}>
          Добавить аналог
        </button>
        <div style={{ marginTop: 10 }}>
          {card.analogs.length ? (
            card.analogs.map((a) => (
              <div className="doc-row" key={a.id}>
                <span className="name">{a.title || "Аналог"}</span>
                {a.listing_url && <LinkA href={a.listing_url}>объявление ↗</LinkA>}
                <span className="hint">
                  {fmtArea(a.area, a.area_unit)} · {fmtMoney(a.price)} · за сотку: {fmtMoney(a.price_per_sotka)}
                </span>
                <span className="hint">{a.location || ""}</span>
                <button
                  className="btn small danger"
                  onClick={async () => {
                    if (!confirm("Удалить аналог?")) return;
                    await api.analogDelete(a.id);
                    reload();
                  }}
                >
                  Удалить
                </button>
              </div>
            ))
          ) : (
            <div className="empty">Аналоги не добавлены</div>
          )}
        </div>
      </div>

      <div className="panel">
        <h2>4.7 Внешние ресурсы</h2>
        <div className="form-grid">
          <div className="field">
            <label>Тип сервиса</label>
            <select value={ex.type} onChange={(e) => setEx({ ...ex, type: e.target.value })}>
              {Object.entries(SERVICE_TYPES).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Название</label>
            <input value={ex.title} onChange={(e) => setEx({ ...ex, title: e.target.value })} />
          </div>
          <div className="field">
            <label>URL</label>
            <input value={ex.url} onChange={(e) => setEx({ ...ex, url: e.target.value })} />
          </div>
        </div>
        <button className="btn primary" style={{ marginTop: 8 }} onClick={addExternal}>
          Добавить ссылку
        </button>
        <div style={{ marginTop: 10 }}>
          {card.external_links.length ? (
            card.external_links.map((l) => (
              <div className="doc-row" key={l.id}>
                <span className="status-chip blue">{SERVICE_TYPES[l.service_type] || l.service_type}</span>
                <span className="name">{l.title || l.url}</span>
                <LinkA href={l.url} className="btn small">
                  Открыть ↗
                </LinkA>
                <button
                  className="btn small danger"
                  onClick={async () => {
                    await api.externalLinkDelete(l.id);
                    reload();
                  }}
                >
                  Удалить
                </button>
              </div>
            ))
          ) : (
            <div className="empty">Ссылки на рабочие ресурсы не добавлены</div>
          )}
        </div>
      </div>
    </>
  );
}

function ArchiveControls({ id }: { id: number }) {
  const [reason, setReason] = useState("not_interesting");
  return (
    <>
      <select style={{ width: "auto" }} value={reason} onChange={(e) => setReason(e.target.value)}>
        {Object.entries(ARCHIVE_LABELS).map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
      <button
        className="btn"
        onClick={async () => {
          await api.lotArchive(id, reason);
          location.hash = "#/lots";
        }}
      >
        В архив
      </button>
    </>
  );
}

function AdditionalLinkRow({
  link,
  lotId,
  onReload,
}: {
  link: AdditionalLink;
  lotId: number;
  onReload: () => void;
}) {
  const saveLink = (fields: Record<string, unknown>) => api.additionalLinkPatch(lotId, link.position, fields);
  const urlSave = useAutoSave((t) => saveLink({ url: t.trim() || null }));
  const titleSave = useAutoSave((t) => saveLink({ title: t.trim() || null }));
  const commentSave = useAutoSave((t) => saveLink({ comment: t.trim() || null }));
  const { setState } = useSave();
  return (
    <div className="link-row">
      <span className="lnum">Ссылка № {link.position}</span>
      <input
        placeholder="https:// — вставьте любую рабочую ссылку"
        defaultValue={link.url ?? ""}
        onChange={(e) => urlSave.onChange(e.target.value)}
      />
      <input
        placeholder="Название / подпись"
        defaultValue={link.title ?? ""}
        onChange={(e) => titleSave.onChange(e.target.value)}
      />
      <input
        placeholder="Комментарий"
        defaultValue={link.comment ?? ""}
        onChange={(e) => commentSave.onChange(e.target.value)}
      />
      {link.url ? (
        <LinkA href={link.url} className="btn small">
          Открыть ↗
        </LinkA>
      ) : (
        <button className="btn small" disabled>
          Открыть ↗
        </button>
      )}
      <button
        className="btn small danger"
        onClick={async () => {
          setState("saving");
          try {
            await saveLink({ clear: true });
            setState("ok");
            onReload();
          } catch {
            setState("error");
          }
        }}
      >
        Очистить
      </button>
    </div>
  );
}

function DocRow({ doc, onReload }: { doc: DocumentItem; onReload: () => void }) {
  return (
    <div className="doc-row">
      <span className="name">{doc.original_name}</span>
      <span className="status-chip">{DOC_CATEGORIES[doc.category] || doc.category}</span>
      <span className="hint">
        {((doc.size_bytes || 0) / 1024).toFixed(0)} КБ · {doc.uploaded_at?.slice(0, 16)}
      </span>
      <button className="btn small" onClick={() => api.documentOpen(doc.id).catch((e) => alert(String(e)))}>
        Открыть
      </button>
      <button className="btn small" onClick={() => api.documentReveal(doc.id).catch((e) => alert(String(e)))}>
        Показать в папке
      </button>
      <button
        className="btn small danger"
        onClick={async () => {
          if (!confirm("Удалить документ из карточки? Файл можно восстановить из резервной копии.")) return;
          await api.documentDelete(doc.id);
          onReload();
        }}
      >
        Удалить
      </button>
    </div>
  );
}

// Новые торги и история (дополнение к интерфейсу этапа 1: бэкенд уже поддерживал).
function AuctionExtra({ id, onReload }: { id: number; onReload: () => void }) {
  const [history, setHistory] = useState<Array<{ id: number; event_type: string; comment: string | null; created_at: string }>>([]);
  const [show, setShow] = useState(false);
  const load = async () => setHistory((await api.auctionHistory(id)).history);

  return (
    <div className="row-actions" style={{ marginTop: 10 }}>
      <button
        className="btn small"
        onClick={async () => {
          if (!confirm("Добавить новые торги (например, повторные)? Актуальными станут новые.")) return;
          await api.auctionCreate(id, { stage: "repeated", status: "planned" });
          onReload();
        }}
      >
        + Новые торги
      </button>
      <button
        className="btn small"
        onClick={() => {
          setShow(!show);
          if (!show) load();
        }}
      >
        История торгов
      </button>
      {show &&
        (history.length ? (
          history.map((h) => (
            <div className="hint" key={h.id} style={{ width: "100%" }}>
              {h.created_at.slice(0, 16)} — {h.event_type} {h.comment ? `· ${h.comment}` : ""}
            </div>
          ))
        ) : (
          <div className="hint" style={{ width: "100%" }}>
            Событий пока нет
          </div>
        ))}
    </div>
  );
}
