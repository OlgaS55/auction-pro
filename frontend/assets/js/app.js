// «Аукцион PRO» — SPA (этап 1: фундамент + карточка лота с автосохранением).
import { api } from './api.js';

const appEl = document.getElementById('app');
const state = { user: null, settings: null };

// ── Утилиты ─────────────────────────────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const fmtMoney = (v) => v == null ? '—'
  : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(v) + ' ₽';
const fmtArea = (v, u) => v == null ? '—' : `${v} ${u || 'га'}`;

const STATUS_LABELS = {
  new: 'Новый', in_progress: 'В работе', analyzed: 'Проанализирован', ready: 'Готов к торгам',
};
const STAGE_LABELS = {
  primary: 'Первичные торги', repeated: 'Повторные торги',
  public_offer: 'Публичное предложение', completed: 'Завершённые торги',
  cancelled: 'Отменённые торги',
};
const AUCTION_STATUS_LABELS = {
  planned: 'Запланированы', active: 'Идут', finished: 'Завершены', cancelled: 'Отменены',
};
const ARCHIVE_LABELS = {
  sold: 'Продан', not_interesting: 'Не интересует',
  cancelled: 'Торги отменены', finished: 'Торги завершены',
};
const DOC_CATEGORIES = {
  tender_docs: 'Документы торгов', extracts: 'Выписки', reports: 'Отчёты',
  photos: 'Фотографии', legal: 'Юридические документы', other: 'Прочее',
};

function statusChip(lot) {
  if (lot.status === 'archived') {
    return `<span class="status-chip">В архиве: ${esc(ARCHIVE_LABELS[lot.archive_reason] || '—')}</span>`;
  }
  const s = lot.processing_status || 'new';
  const cls = s === 'ready' ? 'green' : s === 'analyzed' ? 'blue' : s === 'in_progress' ? 'orange' : '';
  return `<span class="status-chip ${cls}">${esc(STATUS_LABELS[s] || s)}</span>`;
}

// Глобальный индикатор автосохранения
function setSaveIndicator(state_, msg) {
  const el = document.getElementById('save-indicator');
  if (!el) return;
  el.className = state_ === 'ok' ? 'saved' : state_ === 'error' ? 'error' : '';
  el.textContent = msg || { saving: 'Сохранение…', ok: 'Все изменения сохранены', error: 'Ошибка сохранения!' }[state_] || '';
}

// Привязка поля к автосохранению (debounce 700 мс, ТЗ: «Изменения должны автоматически сохраняться»)
function bindAutosave(el, saveFn, delay = 700) {
  if (!el) return;
  const status = el.closest('.field')?.querySelector('.fstatus');
  let timer = null;
  el.addEventListener('input', () => {
    if (status) { status.textContent = 'сохранение…'; status.className = 'fstatus busy'; }
    setSaveIndicator('saving');
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await saveFn(el.value);
        if (status) { status.textContent = 'сохранено ✓'; status.className = 'fstatus'; }
        setSaveIndicator('ok');
      } catch (e) {
        if (status) { status.textContent = 'ошибка!'; status.className = 'fstatus err'; }
        setSaveIndicator('error');
        console.error(e);
      }
    }, delay);
  });
}

// ── Роутер ──────────────────────────────────────────────────────────────
window.addEventListener('hashchange', render);

async function boot() {
  try {
    const d = await api.get('/auth/me');
    state.user = d.user;
    state.settings = d.settings;
    if (state.settings?.theme === 'dark') document.documentElement.dataset.theme = 'dark';
  } catch { state.user = null; }
  render();
}

function render() {
  const hash = location.hash || '#/';
  if (!state.user) return renderAuth();
  const m = hash.match(/^#\/lot\/(\d+)/);
  if (m) return renderLotPage(Number(m[1]));
  if (hash.startsWith('#/lots')) return renderLotsPage();
  renderDashboard();
}

// ── Экран входа / регистрации ───────────────────────────────────────────
function renderAuth(mode = 'login') {
  appEl.innerHTML = `
  <div class="auth-wrap"><div class="auth-card">
    <h1>Аукцион <span>PRO</span></h1>
    <div class="hint">Рабочее пространство специалиста по банкротным торгам</div>
    <div class="tabs">
      <button data-m="login" class="${mode === 'login' ? 'active' : ''}">Вход</button>
      <button data-m="register" class="${mode === 'register' ? 'active' : ''}">Регистрация</button>
    </div>
    <form id="auth-form">
      <div class="field"><label>Логин</label><input name="login" autocomplete="username" required></div>
      <div class="field"><label>Пароль</label><input name="password" type="password" autocomplete="current-password" required minlength="${mode === 'register' ? 8 : 1}"></div>
      ${mode === 'register' ? '<div class="field"><label>Имя (необязательно)</label><input name="display_name"></div>' : ''}
      <div class="auth-error" id="auth-error"></div>
      <button class="btn primary" style="width:100%" type="submit">${mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
    </form>
  </div></div>`;
  appEl.querySelectorAll('.tabs button').forEach((b) =>
    b.addEventListener('click', () => renderAuth(b.dataset.m)));
  appEl.querySelector('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const err = appEl.querySelector('#auth-error');
    err.textContent = '';
    try {
      if (mode === 'login') {
        await api.post('/auth/login', { login: f.get('login'), password: f.get('password') });
      } else {
        await api.post('/auth/register', {
          login: f.get('login'), password: f.get('password'), display_name: f.get('display_name') || null,
        });
      }
      const d = await api.get('/auth/me');
      state.user = d.user;
      state.settings = d.settings;
      location.hash = '#/';
      render();
    } catch (ex) { err.textContent = ex.message; }
  });
}

// ── Оболочка (боковая панель + верхняя панель) ──────────────────────────
const NAV = [
  ['dashboard', 'Рабочий стол', ''],
  ['lots', 'Мои лоты', ''],
  ['map', 'Карта объектов', 'этап 5'],
  ['calendar', 'Календарь аукционов', 'этап 5'],
  ['analytics', 'Аналитика и сравнение', 'этап 4'],
  ['favorites', 'Избранное', 'этап 3'],
  ['archive', 'Архив', 'этап 3'],
  ['settings', 'Настройки', 'этап 7'],
];

function shell(active, title, contentHtml) {
  appEl.innerHTML = `
  <div class="layout">
    <aside class="sidebar">
      <div class="logo">Аукцион <span>PRO</span></div>
      ${NAV.map(([key, label, badge]) => {
        const disabled = badge ? ' disabled' : '';
        const hash = ['dashboard', 'lots'].includes(key)
          ? `href="#/${key === 'dashboard' ? '' : key}"` : 'href="javascript:void(0)"';
        return `<a class="nav-item ${active === key ? 'active' : ''}${disabled}" ${badge ? '' : hash}>
          ${label}${badge ? `<span class="badge">${badge}</span>` : ''}</a>`;
      }).join('')}
    </aside>
    <div class="main">
      <div class="topbar">
        <div class="title">${esc(title)}</div>
        <div class="spacer"></div>
        <span id="save-indicator"></span>
        <button class="btn small" id="theme-btn" title="Светлая/тёмная тема">◐</button>
        <span class="hint">${esc(state.user.display_name)}</span>
        <button class="btn small" id="logout-btn">Выйти</button>
      </div>
      <div class="content">${contentHtml}</div>
    </div>
  </div>`;
  appEl.querySelector('#logout-btn').addEventListener('click', async () => {
    await api.post('/auth/logout');
    state.user = null;
    location.hash = '#/';
    render();
  });
  appEl.querySelector('#theme-btn').addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme === 'dark' ? '' : 'dark';
    root.dataset.theme = dark;
    localStorage.setItem('theme', dark); // временно; постоянная настройка — в БД (этап 7)
  });
  document.querySelectorAll('.nav-item[href^="#"]').forEach((a) =>
    a.addEventListener('click', (e) => { e.preventDefault(); location.hash = a.getAttribute('href') || '#/'; }));
}

// ── Рабочий стол ────────────────────────────────────────────────────────
async function renderDashboard() {
  shell('dashboard', 'Рабочий стол', '<div class="empty">Загрузка…</div>');
  const { lots } = await api.get('/lots?status=active');
  const nearest = lots
    .map((l) => l.auction_date || l.deadline_date || l.start_date)
    .filter(Boolean).sort().slice(0, 5);
  shell('dashboard', 'Рабочий стол', `
    <div class="stats-row">
      <div class="stat"><div class="num">${lots.length}</div><div class="lbl">Активных лотов</div></div>
      <div class="stat"><div class="num">${lots.filter((l) => l.is_favorite).length}</div><div class="lbl">В избранном</div></div>
      <div class="stat"><div class="num">${lots.filter((l) => l.analogs_count > 0).length}</div><div class="lbl">С аналогами</div></div>
      <div class="stat"><div class="num">${lots.filter((l) => l.documents_count > 0).length}</div><div class="lbl">С документами</div></div>
    </div>
    <div class="panel">
      <div class="row-actions">
        <input id="dash-search" placeholder="Поиск: название, кадастровый номер, лот, регион, организатор…" style="max-width:420px">
        <button class="btn primary" id="add-lot-btn">+ Добавить лот</button>
        <a class="btn" href="#/lots">Таблица</a>
      </div>
      <div id="add-lot-form" style="display:none;margin-top:10px">
        <div class="row-actions">
          <input id="new-lot-title" placeholder="Название объекта, например: Земельный участок 12,3 га, Московская область" style="max-width:480px">
          <button class="btn primary" id="create-lot-btn">Создать карточку</button>
        </div>
      </div>
      ${lots.length ? `<div class="cards-grid" style="margin-top:14px">${lots.map(lotCard).join('')}</div>`
        : '<div class="empty">Пока нет лотов. Нажмите «+ Добавить лот», чтобы создать первую карточку.</div>'}
    </div>
    <div class="panel"><h2>Ближайшие даты торгов</h2>
      ${nearest.length ? nearest.map((d) => `<div class="meta">${esc(d)}</div>`).join('') : '<div class="hint">Даты торгов появятся при заполнении карточек.</div>'}
    </div>`);

  const search = document.getElementById('dash-search');
  let t = null;
  search.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => reloadDashboard(search.value), 400);
  });
  document.getElementById('add-lot-btn').addEventListener('click', () => {
    const f = document.getElementById('add-lot-form');
    f.style.display = f.style.display === 'none' ? 'block' : 'none';
    document.getElementById('new-lot-title').focus();
  });
  document.getElementById('create-lot-btn').addEventListener('click', async () => {
    const title = document.getElementById('new-lot-title').value.trim();
    if (!title) return;
    const created = await api.post('/lots', { title });
    location.hash = `#/lot/${created.lot.id}`;
  });
  document.querySelectorAll('.lot-card').forEach((c) =>
    c.addEventListener('click', () => { location.hash = `#/lot/${c.dataset.id}`; }));

  async function reloadDashboard(q) {
    const { lots: found } = await api.get('/lots?status=active&q=' + encodeURIComponent(q));
    const grid = document.querySelector('.cards-grid');
    const wrap = grid?.parentElement;
    if (!wrap) return;
    grid.remove();
    wrap.insertAdjacentHTML('beforeend', found.length
      ? `<div class="cards-grid" style="margin-top:14px">${found.map(lotCard).join('')}</div>`
      : '<div class="empty">Ничего не найдено</div>');
    wrap.querySelectorAll('.lot-card').forEach((c) =>
      c.addEventListener('click', () => { location.hash = `#/lot/${c.dataset.id}`; }));
  }
}

function lotCard(l) {
  const gain = l.potential_gain;
  return `<div class="lot-card" data-id="${l.id}">
    <h3>${esc(l.title)}</h3>
    <div class="meta">
      <span>${esc(l.region || '—')}</span>
      <span>${esc(l.land_category || 'категория не указана')}</span>
      <span>${fmtArea(l.area, l.area_unit)}</span>
    </div>
    <div class="meta"><span>Кад. №: ${esc(l.cadastral_number || '—')}</span><span>Лот: ${esc(l.lot_number || '—')}</span></div>
    <div class="price-row">
      <div><div class="hint">Начальная цена</div><div class="price">${fmtMoney(l.start_price)}</div></div>
      <div><div class="hint">Рыночная</div><div class="price">${fmtMoney(l.market_value)}</div></div>
    </div>
    <div class="meta"><span>Торги: ${esc(l.auction_date || l.deadline_date || 'дата не указана')}</span>
      <span>${esc(STAGE_LABELS[l.auction_stage] || '—')}</span></div>
    <div class="price-row">${statusChip(l)}
      <span class="gain ${gain != null && gain < 0 ? 'neg' : ''}">${gain == null ? '' : 'Разница: ' + fmtMoney(gain)}</span>
    </div>
  </div>`;
}

// ── Мои лоты: табличный режим ───────────────────────────────────────────
async function renderLotsPage(showArchived = false) {
  shell('lots', 'Мои лоты', '<div class="empty">Загрузка…</div>');
  const { lots } = await api.get(`/lots?status=${showArchived ? 'archived' : 'active'}`);
  shell('lots', 'Мои лоты', `
    <div class="row-actions">
      <button class="btn" id="flt-active" ${showArchived ? '' : 'disabled'}>Активные</button>
      <button class="btn" id="flt-archived" ${showArchived ? 'disabled' : ''}>Архив</button>
      <a class="btn" href="#/">Карточки</a>
    </div>
    ${lots.length ? `<div class="tbl-wrap"><table>
      <thead><tr><th>Название</th><th>Регион</th><th>Кад. №</th><th>Площадь</th><th>Начальная цена</th><th>Рыночная</th><th>Разница</th><th>Статус</th></tr></thead>
      <tbody>${lots.map((l) => `<tr class="clickable" data-id="${l.id}">
        <td>${esc(l.title)}</td><td>${esc(l.region || '—')}</td><td>${esc(l.cadastral_number || '—')}</td>
        <td>${fmtArea(l.area, l.area_unit)}</td><td>${fmtMoney(l.start_price)}</td><td>${fmtMoney(l.market_value)}</td>
        <td>${l.potential_gain == null ? '—' : fmtMoney(l.potential_gain)}</td><td>${statusChip(l)}</td>
      </tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">Нет лотов в этом разделе</div>'}`);
  document.getElementById('flt-active').addEventListener('click', () => renderLotsPage(false));
  document.getElementById('flt-archived').addEventListener('click', () => renderLotsPage(true));
  document.querySelectorAll('tr.clickable').forEach((r) =>
    r.addEventListener('click', () => { location.hash = `#/lot/${r.dataset.id}`; }));
}

// ── Карточка лота ───────────────────────────────────────────────────────
function field(label, id, value, type = 'text', extra = '') {
  return `<div class="field"><label>${label}<span class="fstatus"></span></label>
    <input id="${id}" type="${type}" value="${esc(value ?? '')}" ${extra}></div>`;
}

async function renderLotPage(id) {
  shell('dashboard', 'Карточка лота', '<div class="empty">Загрузка…</div>');
  let card;
  try { card = await api.get(`/lots/${id}`); }
  catch { location.hash = '#/'; return; }
  const { lot, properties: p, valuation: v, notes } = card;
  const auction = card.auctions.find((a) => a.is_current) || card.auctions[0];
  const links = [...card.additional_links].sort((a, b) => a.position - b.position);

  shell('dashboard', 'Карточка лота', `
  <div class="panel">
    <div class="row-actions">
      <button class="btn" id="fav-btn">${card.is_favorite ? '★ В избранном' : '☆ В избранное'}</button>
      ${lot.status === 'active'
        ? `<select id="archive-reason" style="width:auto">${Object.entries(ARCHIVE_LABELS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
           <button class="btn" id="archive-btn">В архив</button>`
        : '<button class="btn" id="restore-btn">Восстановить из архива</button>'}
      <button class="btn danger" id="delete-btn">Удалить лот</button>
      ${statusChip({ ...lot, archive_reason: card.archive?.reason })}
    </div>
  </div>

  <div class="panel"><h2>4.1 Основная информация</h2>
    <div class="form-grid">
      ${field('Название объекта', 'f-title', lot.title)}
      ${field('Номер лота', 'f-lot-number', lot.lot_number)}
      ${field('Номер торгов', 'f-tender-number', lot.tender_number)}
      ${field('Организатор торгов', 'f-organizer', lot.organizer)}
      ${field('Электронная торговая площадка', 'f-platform', lot.platform)}
      ${field('Ссылка на первоисточник', 'f-source-url', lot.source_url)}
      ${field('Тип недвижимости', 'f-property-type', lot.property_type)}
      ${field('Ссылка на торговую площадку', 'f-platform-url', auction?.platform_url)}
    </div>
  </div>

  <div class="panel"><h2>4.2 Характеристики объекта</h2>
    <div class="form-grid">
      ${field('Категория земель', 'p-land-category', p.land_category)}
      ${field('Вид разрешённого использования (ВРИ)', 'p-vri', p.vri)}
      ${field('Кадастровый номер', 'p-cadastral-number', p.cadastral_number)}
      ${field('Площадь', 'p-area', p.area, 'number', 'step="any" min="0"')}
      ${field('Единица площади (га / сот)', 'p-area-unit', p.area_unit)}
      ${field('Адрес', 'p-address', p.address)}
      ${field('Регион', 'p-region', p.region)}
      ${field('Район', 'p-district', p.district)}
      ${field('Населённый пункт', 'p-locality', p.locality)}
      ${field('Координаты: широта', 'p-latitude', p.latitude, 'number', 'step="any"')}
      ${field('Координаты: долгота', 'p-longitude', p.longitude, 'number', 'step="any"')}
      ${field('Кадастровая стоимость', 'p-cadastral-value', p.cadastral_value, 'number', 'step="any"')}
    </div>
    <div class="field" style="margin-top:8px"><label>Ограничения и обременения<span class="fstatus"></span></label>
      <textarea id="p-encumbrances">${esc(p.encumbrances ?? '')}</textarea></div>
    <div class="hint">Автоматическое получение данных из внешних источников (НСПД и др.) — этап 6; ручное заполнение уже работает.</div>
  </div>

  <div class="panel"><h2>4.4 Информация об аукционе</h2>
    <div class="form-grid">
      ${field('Дата начала торгов', 'a-start-date', auction?.start_date, 'date')}
      ${field('Окончание приёма заявок', 'a-deadline-date', auction?.deadline_date, 'date')}
      ${field('Дата проведения аукциона', 'a-auction-date', auction?.auction_date, 'date')}
      ${field('Время проведения', 'a-auction-time', auction?.auction_time, 'time')}
      ${field('Начальная цена', 'a-start-price', auction?.start_price, 'number', 'step="any"')}
      ${field('Шаг аукциона', 'a-bid-step', auction?.bid_step, 'number', 'step="any"')}
      ${field('Размер задатка', 'a-deposit', auction?.deposit, 'number', 'step="any"')}
    </div>
    <div class="row-actions" style="margin-top:10px">
      <label class="hint">Этап:</label>
      <select id="a-stage" style="width:auto">${Object.entries(STAGE_LABELS).map(([k, t]) =>
        `<option value="${k}" ${auction?.stage === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <label class="hint">Статус:</label>
      <select id="a-status" style="width:auto">${Object.entries(AUCTION_STATUS_LABELS).map(([k, t]) =>
        `<option value="${k}" ${auction?.status === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <span class="hint">История торгов сохраняется автоматически; новые торги добавляются через API (этап 2 дополнит интерфейс).</span>
    </div>
  </div>

  <div class="panel"><h2>4.5 Рыночная оценка</h2>
    <div class="form-grid">
      ${field('Предполагаемая рыночная стоимость', 'v-market-value', v.market_value, 'number', 'step="any"')}
      ${field('Цена за сотку', 'v-price-per-sotka', v.price_per_sotka, 'number', 'step="any"')}
      ${field('Цена за гектар', 'v-price-per-hectare', v.price_per_hectare, 'number', 'step="any"')}
      ${field('Дата оценки', 'v-valued-at', v.valued_at, 'date')}
    </div>
    <div class="row-actions" style="margin-top:8px">
      <button class="btn small" id="recalc-btn">Пересчитать по аналогам (${card.analogs.length})</button>
      <span class="hint">Средняя/мин/макс аналогов и цена за сотку/гектар пересчитываются автоматически.</span>
    </div>
  </div>

  <div class="panel"><h2>4.8 Дополнительные ссылки <span class="hint">— три независимых универсальных поля</span></h2>
    <div id="additional-links">${links.map(linkRow).join('')}</div>
    <div class="hint">Каждое поле независимо: можно вставить любую ссылку, очистить, открыть в новой вкладке. Ссылки сохраняются в карточке лота.</div>
  </div>

  <div class="panel"><h2>4.9 Примечания</h2>
    <textarea id="notes-body" placeholder="Заметки, анализ объекта, юридические замечания, риски, планируемые действия…">${esc(notes)}</textarea>
    <div class="hint">Сохраняется автоматически.</div>
  </div>

  <div class="panel"><h2>4.10 Документы и фотографии</h2>
    <div class="row-actions">
      <select id="doc-category" style="width:auto">${Object.entries(DOC_CATEGORIES).map(([k, t]) =>
        `<option value="${k}">${t}</option>`).join('')}</select>
      <input type="file" id="doc-file" style="max-width:260px">
      <button class="btn primary" id="doc-upload-btn">Загрузить</button>
    </div>
    <div id="doc-list">${card.documents.length ? card.documents.map((d) => `
      <div class="doc-row" data-id="${d.id}">
        <span class="name">${esc(d.original_name)}</span>
        <span class="status-chip">${esc(DOC_CATEGORIES[d.category] || d.category)}</span>
        <span class="hint">${(d.size_bytes / 1024).toFixed(0)} КБ · ${esc(d.uploaded_at?.slice(0, 16))}</span>
        <a class="btn small" href="/api/documents/${d.id}/download">Скачать</a>
        <button class="btn small danger" data-del-doc="${d.id}">Удалить</button>
      </div>`).join('') : '<div class="empty">Файлы не прикреплены</div>'}
    </div>
  </div>

  <div class="panel"><h2>4.6 Аналогичные объекты</h2>
    <div class="form-grid">
      <div class="field"><label>Название</label><input id="an-title"></div>
      <div class="field"><label>Ссылка на объявление</label><input id="an-url" placeholder="avito.ru / cian.ru …"></div>
      <div class="field"><label>Площадь</label><input id="an-area" type="number" step="any"></div>
      <div class="field"><label>Цена</label><input id="an-price" type="number" step="any"></div>
      <div class="field"><label>Местоположение</label><input id="an-location"></div>
    </div>
    <button class="btn primary" id="an-add-btn" style="margin-top:8px">Добавить аналог</button>
    <div id="an-list" style="margin-top:10px">${card.analogs.length ? card.analogs.map((a) => `
      <div class="doc-row" data-id="${a.id}">
        <span class="name">${esc(a.title || 'Аналог')}</span>
        ${a.listing_url ? `<a href="${esc(a.listing_url)}" target="_blank" rel="noopener">объявление ↗</a>` : ''}
        <span class="hint">${fmtArea(a.area, a.area_unit)} · ${fmtMoney(a.price)} · за сотку: ${fmtMoney(a.price_per_sotka)}</span>
        <span class="hint">${esc(a.location || '')}</span>
        <button class="btn small danger" data-del-analog="${a.id}">Удалить</button>
      </div>`).join('') : '<div class="empty">Аналоги не добавлены</div>'}
    </div>
  </div>

  <div class="panel"><h2>4.7 Внешние ресурсы</h2>
    <div class="form-grid">
      <div class="field"><label>Тип сервиса</label>
        <select id="ex-type">
          <option value="nspd">НСПД</option><option value="avito">Авито</option>
          <option value="cian">ЦИАН</option><option value="rosreestr">Росреестр</option>
          <option value="etp">Электронная торговая площадка</option>
          <option value="maps">Картографический сервис</option><option value="other">Другое</option>
        </select></div>
      <div class="field"><label>Название</label><input id="ex-title"></div>
      <div class="field"><label>URL</label><input id="ex-url"></div>
    </div>
    <button class="btn primary" id="ex-add-btn" style="margin-top:8px">Добавить ссылку</button>
    <div id="ex-list" style="margin-top:10px">${card.external_links.length ? card.external_links.map((l) => `
      <div class="doc-row" data-id="${l.id}">
        <span class="status-chip blue">${esc(l.service_type)}</span>
        <span class="name">${esc(l.title || l.url)}</span>
        <a class="btn small" href="${esc(l.url)}" target="_blank" rel="noopener">Открыть ↗</a>
        <button class="btn small danger" data-del-ex="${l.id}">Удалить</button>
      </div>`).join('') : '<div class="empty">Ссылки на рабочие ресурсы не добавлены</div>'}
    </div>
  </div>`);

  bindLotPage(id, card, auction);
}

function linkRow(l) {
  const pos = l.position;
  return `<div class="link-row" data-pos="${pos}">
    <span class="lnum">Ссылка № ${pos}</span>
    <input class="al-url" placeholder="https:// — вставьте любую рабочую ссылку" value="${esc(l.url ?? '')}">
    <input class="al-title" placeholder="Название / подпись" value="${esc(l.title ?? '')}">
    <input class="al-comment" placeholder="Комментарий" value="${esc(l.comment ?? '')}">
    ${l.url ? `<a class="btn small" href="${esc(l.url)}" target="_blank" rel="noopener">Открыть ↗</a>`
            : '<button class="btn small" disabled>Открыть ↗</button>'}
    <button class="btn small danger al-clear">Очистить</button>
  </div>`;
}

function bindLotPage(id, card, auction) {
  const lotPatch = (fields) => api.patch(`/lots/${id}`, fields);
  const propsPatch = (fields) => api.patch(`/lots/${id}/properties`, fields);
  const valPatch = (fields) => api.patch(`/lots/${id}/valuation`, fields);
  const auctionPatch = auction ? (fields) => api.patch(`/auctions/${auction.id}`, fields) : null;

  // Основная информация
  bindAutosave(document.getElementById('f-title'), (v) => lotPatch({ title: v.trim() || 'Без названия' }));
  bindAutosave(document.getElementById('f-lot-number'), (v) => lotPatch({ lot_number: v.trim() || null }));
  bindAutosave(document.getElementById('f-tender-number'), (v) => lotPatch({ tender_number: v.trim() || null }));
  bindAutosave(document.getElementById('f-organizer'), (v) => lotPatch({ organizer: v.trim() || null }));
  bindAutosave(document.getElementById('f-platform'), (v) => lotPatch({ platform: v.trim() || null }));
  bindAutosave(document.getElementById('f-source-url'), (v) => lotPatch({ source_url: v.trim() || null }));
  bindAutosave(document.getElementById('f-property-type'), (v) => lotPatch({ property_type: v.trim() || null }));
  if (auctionPatch) bindAutosave(document.getElementById('f-platform-url'), (v) => auctionPatch({ platform_url: v.trim() || null }));

  // Характеристики
  bindAutosave(document.getElementById('p-land-category'), (v) => propsPatch({ land_category: v.trim() || null }));
  bindAutosave(document.getElementById('p-vri'), (v) => propsPatch({ vri: v.trim() || null }));
  bindAutosave(document.getElementById('p-cadastral-number'), (v) => propsPatch({ cadastral_number: v.trim() || null }));
  bindAutosave(document.getElementById('p-area'), (v) => propsPatch({ area: num(v) }));
  bindAutosave(document.getElementById('p-area-unit'), (v) => propsPatch({ area_unit: v.trim() || 'га' }));
  bindAutosave(document.getElementById('p-address'), (v) => propsPatch({ address: v.trim() || null }));
  bindAutosave(document.getElementById('p-region'), (v) => propsPatch({ region: v.trim() || null }));
  bindAutosave(document.getElementById('p-district'), (v) => propsPatch({ district: v.trim() || null }));
  bindAutosave(document.getElementById('p-locality'), (v) => propsPatch({ locality: v.trim() || null }));
  bindAutosave(document.getElementById('p-latitude'), (v) => propsPatch({ latitude: num(v) }));
  bindAutosave(document.getElementById('p-longitude'), (v) => propsPatch({ longitude: num(v) }));
  bindAutosave(document.getElementById('p-cadastral-value'), (v) => propsPatch({ cadastral_value: num(v) }));
  bindAutosave(document.getElementById('p-encumbrances'), (v) => propsPatch({ encumbrances: v || null }));

  // Аукцион
  if (auctionPatch) {
    bindAutosave(document.getElementById('a-start-date'), (v) => auctionPatch({ start_date: v || null }));
    bindAutosave(document.getElementById('a-deadline-date'), (v) => auctionPatch({ deadline_date: v || null }));
    bindAutosave(document.getElementById('a-auction-date'), (v) => auctionPatch({ auction_date: v || null }));
    bindAutosave(document.getElementById('a-auction-time'), (v) => auctionPatch({ auction_time: v || null }));
    bindAutosave(document.getElementById('a-start-price'), (v) => auctionPatch({ start_price: num(v) }));
    bindAutosave(document.getElementById('a-bid-step'), (v) => auctionPatch({ bid_step: num(v) }));
    bindAutosave(document.getElementById('a-deposit'), (v) => auctionPatch({ deposit: num(v) }));
    ['a-stage', 'a-status'].forEach((elId, i) => {
      const el = document.getElementById(elId);
      if (el) el.addEventListener('change', async () => {
        setSaveIndicator('saving');
        try {
          await auctionPatch(i === 0 ? { stage: el.value } : { status: el.value });
          setSaveIndicator('ok');
        } catch { setSaveIndicator('error'); }
      });
    });
  }

  // Оценка
  bindAutosave(document.getElementById('v-market-value'), (v) => valPatch({ market_value: num(v) }));
  bindAutosave(document.getElementById('v-price-per-sotka'), (v) => valPatch({ price_per_sotka: num(v) }));
  bindAutosave(document.getElementById('v-price-per-hectare'), (v) => valPatch({ price_per_hectare: num(v) }));
  bindAutosave(document.getElementById('v-valued-at'), (v) => valPatch({ valued_at: v || null }));

  // Примечания
  bindAutosave(document.getElementById('notes-body'), (v) => api.put(`/lots/${id}/notes`, { body: v }));

  // Дополнительные ссылки — каждое поле независимо (§4.8)
  document.querySelectorAll('.link-row').forEach((row) => {
    const pos = Number(row.dataset.pos);
    const saveLink = (fields) => api.patch(`/lots/${id}/additional-links/${pos}`, fields);
    bindAutosave(row.querySelector('.al-url'), (v) => saveLink({ url: v.trim() || null }));
    bindAutosave(row.querySelector('.al-title'), (v) => saveLink({ title: v.trim() || null }));
    bindAutosave(row.querySelector('.al-comment'), (v) => saveLink({ comment: v.trim() || null }));
    row.querySelector('.al-clear').addEventListener('click', async () => {
      setSaveIndicator('saving');
      try {
        await saveLink({ clear: true });
        setSaveIndicator('ok');
        renderLotPage(id); // перерисовать: кнопка «Открыть» станет неактивной
      } catch { setSaveIndicator('error'); }
    });
  });

  // Документы
  document.getElementById('doc-upload-btn').addEventListener('click', async () => {
    const fileInput = document.getElementById('doc-file');
    if (!fileInput.files.length) return alert('Выберите файл');
    const fd = new FormData();
    fd.append('file', fileInput.files[0]);
    fd.append('category', document.getElementById('doc-category').value);
    setSaveIndicator('saving');
    try {
      await api.upload(`/lots/${id}/documents`, fd);
      setSaveIndicator('ok');
      renderLotPage(id);
    } catch (e) { setSaveIndicator('error'); alert(e.message); }
  });
  document.querySelectorAll('[data-del-doc]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Удалить документ из карточки? Файл можно восстановить из резервной копии.')) return;
    await api.del(`/documents/${b.dataset.delDoc}`);
    renderLotPage(id);
  }));

  // Аналоги
  document.getElementById('an-add-btn').addEventListener('click', async () => {
    const g = (el) => document.getElementById(el).value.trim();
    if (!g('an-title') && !g('an-url')) return alert('Укажите название или ссылку на объявление');
    try {
      await api.post(`/lots/${id}/analogs`, {
        title: g('an-title') || null, listing_url: g('an-url') || null,
        area: num(g('an-area')), price: num(g('an-price')), location: g('an-location') || null,
        checked_at: new Date().toISOString().slice(0, 10),
      });
      renderLotPage(id);
    } catch (e) { alert(e.message); }
  });
  document.querySelectorAll('[data-del-analog]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Удалить аналог?')) return;
    await api.del(`/analogs/${b.dataset.delAnalog}`);
    renderLotPage(id);
  }));

  // Внешние ресурсы
  document.getElementById('ex-add-btn').addEventListener('click', async () => {
    const url = document.getElementById('ex-url').value.trim();
    if (!url) return alert('Укажите URL');
    try {
      await api.post(`/lots/${id}/external-links`, {
        service_type: document.getElementById('ex-type').value,
        title: document.getElementById('ex-title').value.trim() || null,
        url,
      });
      renderLotPage(id);
    } catch (e) { alert(e.message); }
  });
  document.querySelectorAll('[data-del-ex]').forEach((b) => b.addEventListener('click', async () => {
    await api.del(`/external-links/${b.dataset.delEx}`);
    renderLotPage(id);
  }));

  // Пересчёт оценки
  document.getElementById('recalc-btn').addEventListener('click', async () => {
    setSaveIndicator('saving');
    try {
      await api.post(`/lots/${id}/valuation/recalc`);
      setSaveIndicator('ok');
      renderLotPage(id);
    } catch { setSaveIndicator('error'); }
  });

  // Избранное / архив / восстановление / удаление
  document.getElementById('fav-btn').addEventListener('click', async (e) => {
    const isFav = e.target.textContent.includes('★');
    await api.del('/lots/' + id + '/favorite').catch(() => {}) ;
    if (!isFav) await api.post(`/lots/${id}/favorite`);
    renderLotPage(id);
  });
  const archiveBtn = document.getElementById('archive-btn');
  if (archiveBtn) archiveBtn.addEventListener('click', async () => {
    await api.post(`/lots/${id}/archive`, { reason: document.getElementById('archive-reason').value });
    location.hash = '#/lots';
  });
  const restoreBtn = document.getElementById('restore-btn');
  if (restoreBtn) restoreBtn.addEventListener('click', async () => {
    await api.post(`/lots/${id}/restore`);
    renderLotPage(id);
  });
  document.getElementById('delete-btn').addEventListener('click', async () => {
    if (!confirm('Удалить лот ПОЛНОСТЬЮ вместе с файлами? Это действие нельзя отменить.\nРекомендуем сначала отправить лот в архив.')) return;
    try {
      await api.del(`/lots/${id}?confirm=DELETE`);
      location.hash = '#/';
    } catch (e) { alert(e.message); }
  });
}

boot();
