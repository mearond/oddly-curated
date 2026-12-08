'use strict';
/* Oddly Curated — orders, inventory & sales tracker.
   Plain JavaScript, no build step. All data is stored on the device (IndexedDB). */

const APP_VERSION = '1.0.0';

/* =========================================================
   Utilities
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const int = v => Math.max(0, Math.round(num(v)));
const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function money(n, withCur = true) {
  const v = Math.round(num(n) * 100) / 100;
  const s = v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return withCur ? `${s} ${S.settings.currency}` : s;
}
const pad2 = n => String(n).padStart(2, '0');
function dateStr(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function todayStr() { return dateStr(new Date()); }
function addDays(str, n) { const d = parseDate(str); d.setDate(d.getDate() + n); return dateStr(d); }
function parseDate(str) { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d); }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function niceDate(str, withDay = true) {
  if (!str) return '';
  const t = todayStr();
  if (str === t) return 'Today';
  if (str === addDays(t, 1)) return 'Tomorrow';
  if (str === addDays(t, -1)) return 'Yesterday';
  const d = parseDate(str);
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${withDay ? DAYS[d.getDay()] + ' ' : ''}${d.getDate()} ${MONTHS[d.getMonth()]}${y}`;
}
function niceTime(t) {
  if (!t) return '';
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${pad2(m)} ${ap}`;
}
function initials(name) { return (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'; }
function cleanHandle(h) { return String(h || '').trim().replace(/^@/, '').replace(/^https?:\/\/\S+\//, ''); }
function telHref(phone) { return 'tel:' + String(phone || '').replace(/[^\d+]/g, ''); }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- theme (per device) ---------- */
function themePref() { try { return localStorage.getItem('oc-theme') || 'system'; } catch (e) { return 'system'; } }
function applyTheme() {
  const pref = themePref();
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const meta = document.getElementById('theme-color');
  if (meta) meta.setAttribute('content', dark ? '#061219' : '#EEF5F7');
}
function setTheme(pref) {
  try { localStorage.setItem('oc-theme', pref); } catch (e) { /* ignore */ }
  applyTheme();
}
if (window.matchMedia) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => { if (themePref() === 'system') applyTheme(); };
  if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
}

async function copyText(text, msg = 'Copied ✓') {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e2) { /* ignore */ }
    ta.remove();
  }
  toast(msg);
}

async function shareOrDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  try {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: filename });
      return true;
    }
  } catch (e) {
    if (e.name === 'AbortError') return false;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

function csv(rows) {
  return rows.map(r => r.map(v => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');
}

const ICON = {
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="m21 3-11 10"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/></svg>',
  truck: '<svg viewBox="0 0 24 24"><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>',
  phoneApp: '<svg viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  sun: '<svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg class="moon" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24"><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.5 2.5 2.3 4 5 4"/></svg>',
};

/* =========================================================
   Data & storage
   ========================================================= */
const DEFAULT_ZONES = [
  ['Summit Fiyel bet', 0], ['4 Kilo Ambassador Mall', 0],
  ['Mexico Debrework', 100], ['Hayat Adebabay', 100], ['22 Golagul', 100], ['Kazanchis', 100], ['6 Kilo Main Campus', 100],
  ['Bole Brass', 200], ['Goro Mosque', 200], ['Megenagna Zefmesh', 200],
].map(([name, fee], i) => ({ id: 'z' + (i + 1), name, fee }));

function buildDeliveryMessage(zones, currency = 'ETB') {
  const groups = {};
  zones.forEach(z => { (groups[z.fee] = groups[z.fee] || []).push(z.name); });
  const fees = Object.keys(groups).map(Number).sort((a, b) => a - b);
  let out = '🚚 DELIVERY INFO 🛍️\n';
  fees.forEach(f => {
    out += '\n' + (f === 0 ? 'FREE DELIVERY 📦✨' : `${money0(f)} ${currency} DELIVERY 💸`) + '\n';
    groups[f].forEach(n => { out += `• ${n}\n`; });
  });
  out += '\n📍 Other locations?\nYou can arrange a Yango delivery to your location at your own risk. 🛵\n\n' +
    'For Yango deliveries, payment for your order must be made in advance before we hand your package to the driver. ' +
    'The Yango delivery fee is paid directly to the driver upon delivery. 🤍\n\nThank you for shopping with us! 🫶✨';
  return out;
}
function money0(n) { return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); }

function defaultState() {
  return {
    version: 1,
    settings: {
      businessName: 'Oddly Curated',
      currency: 'ETB',
      defaultLowStock: 2,
      zones: DEFAULT_ZONES.map(z => ({ ...z })),
      paymentMethods: ['Cash', 'Telebirr', 'CBE', 'Other bank'],
      channels: ['TikTok', 'Telegram', 'In person', 'Call'],
      categories: ['Makeup', 'Jewelry', 'Journals', 'Accessories', 'Home', 'Other'],
      expenseCategories: ['Packaging', 'Transport', 'Ads', 'Supplies', 'Other'],
      deliveryMessage: buildDeliveryMessage(DEFAULT_ZONES),
      nextOrderNo: 1,
      lastBackup: null,
      createdAt: new Date().toISOString(),
    },
    products: [],   // {id,name,category,cost,price,stock,lowStock,photo,notes,source,archived,createdAt}
    customers: [],  // {id,name,phone,tiktok,telegram,location,notes,createdAt}
    orders: [],     // see saveOrder()
    restocks: [],   // {id,productId,qty,unitCost,date,note,type:'restock'|'adjust'}
    expenses: [],   // {id,date,category,amount,note}
  };
}

const kv = (() => {
  const DB = 'oddly-curated', STORE = 'kv';
  let dbp = null;
  function open() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  return {
    get: key => tx('readonly', s => s.get(key)),
    set: (key, val) => tx('readwrite', s => s.put(val, key)),
  };
})();

let S = null;

function migrate(d) {
  const def = defaultState();
  d = d && typeof d === 'object' ? d : def;
  d.settings = Object.assign({}, def.settings, d.settings || {});
  if (!d.settings.createdAt) d.settings.createdAt = new Date().toISOString();
  for (const k of ['products', 'customers', 'orders', 'restocks', 'expenses']) if (!Array.isArray(d[k])) d[k] = [];
  return d;
}

async function loadState() {
  let data = null;
  try { data = await kv.get('state'); } catch (e) { /* IndexedDB unavailable */ }
  if (!data) {
    try { const ls = localStorage.getItem('oc-state'); if (ls) data = JSON.parse(ls); } catch (e) { /* ignore */ }
  }
  S = migrate(data);
  S.__fresh = !data;
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignore */ }
}

let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 120); }
async function persist() {
  clearTimeout(saveTimer);
  try { Sync.track(); } catch (e) { console.warn(e); }
  try {
    await kv.set('state', S);
  } catch (e) {
    try { localStorage.setItem('oc-state', JSON.stringify(S)); } catch (e2) { toast('⚠️ Could not save. Please export a backup.'); }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persist(); });

/* ---------- lookups ---------- */
const prod = id => S.products.find(p => p.id === id);
const cust = id => S.customers.find(c => c.id === id);
const order = id => S.orders.find(o => o.id === id);
const zone = id => S.settings.zones.find(z => z.id === id);
const orderNo = o => '#' + String(o.number).padStart(3, '0');
const lowLimit = p => (p.lowStock ?? '') === '' || p.lowStock == null ? S.settings.defaultLowStock : num(p.lowStock);
const isLow = p => p.stock > 0 && p.stock <= lowLimit(p);

function calc(o) {
  const subtotal = sum(o.items, i => i.price * i.qty);
  const cost = sum(o.items, i => i.cost * i.qty);
  const discount = Math.min(num(o.discount), subtotal);
  const fee = o.deliveryType === 'yango' ? 0 : num(o.deliveryFee);
  const total = subtotal - discount + fee;
  const profit = subtotal - discount - cost + fee;
  const units = sum(o.items, i => i.qty);
  return { subtotal, cost, discount, fee, total, profit, units };
}
function orderDay(o) { return o.deliveryDate || (o.createdAt || '').slice(0, 10); }
function isDone(o) { return o.status === 'delivered' && o.paid; }
function deliveryLabel(o) {
  if (o.deliveryType === 'pickup') return 'Pickup / in person';
  if (o.deliveryType === 'yango') return 'Yango' + (o.location ? ` – ${o.location}` : '');
  return o.location || 'No location';
}
function itemsText(o, max = 3) {
  const parts = o.items.map(i => i.qty > 1 ? `${i.name} ×${i.qty}` : i.name);
  return parts.length > max ? parts.slice(0, max).join(', ') + ` +${parts.length - max} more` : parts.join(', ');
}
function applyStock(items, sign) {
  items.forEach(i => { const p = prod(i.productId); if (p) p.stock = num(p.stock) + sign * i.qty; });
}
function productSales(pid) {
  let units = 0, revenue = 0, profit = 0;
  S.orders.filter(o => o.status === 'delivered').forEach(o => {
    const c = calc(o);
    const ratio = c.subtotal ? (c.subtotal - c.discount) / c.subtotal : 1;
    o.items.filter(i => i.productId === pid).forEach(i => {
      units += i.qty;
      revenue += i.price * i.qty * ratio;
      profit += (i.price * ratio - i.cost) * i.qty;
    });
  });
  return { units, revenue, profit };
}
function customerStats(cid) {
  const os = S.orders.filter(o => o.customerId === cid);
  const done = os.filter(o => o.status === 'delivered');
  return { count: os.filter(o => o.status !== 'cancelled').length, spent: sum(done, o => calc(o).total), last: os.map(orderDay).sort().pop() };
}

/* =========================================================
   Sheet (bottom drawer) & confirm
   ========================================================= */
let sheetClose = null;
function openSheet(html, mount) {
  closeSheet(true);
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  const bd = $('.backdrop', root), sh = $('.sheet', root);
  requestAnimationFrame(() => { bd.classList.add('open'); sh.classList.add('open'); });
  bd.addEventListener('click', () => closeSheet());
  sheetClose = null;
  if (mount) mount(sh);
  return sh;
}
function closeSheet(instant) {
  const root = $('#sheet-root');
  const sh = $('.sheet', root), bd = $('.backdrop', root);
  if (!sh) return;
  if (sheetClose) { const f = sheetClose; sheetClose = null; f(); }
  if (instant) { root.innerHTML = ''; return; }
  sh.classList.remove('open'); bd.classList.remove('open');
  setTimeout(() => { if ($('.sheet', root) === sh) root.innerHTML = ''; }, 220);
}
function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    openSheet(`<h3>${esc(title)}</h3>${text ? `<p class="muted">${esc(text)}</p>` : ''}
      <div class="btn-row"><button class="btn" data-x="no">Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" data-x="yes">${esc(okLabel)}</button></div>`,
    sh => {
      sheetClose = () => finish(false);
      $('[data-x=no]', sh).onclick = () => { finish(false); closeSheet(); };
      $('[data-x=yes]', sh).onclick = () => { finish(true); sheetClose = null; closeSheet(); };
    });
  });
}

/* =========================================================
   Rendering helpers
   ========================================================= */
function thumb(p, cls = '') {
  if (p && p.photo) return `<img class="thumb ${cls}" src="${p.photo}" alt="">`;
  return `<div class="thumb ${cls}">${esc(initials(p ? p.name : '?')).slice(0, 2)}</div>`;
}
function stockBadge(p) {
  if (p.stock <= 0) return `<span class="stock out">${p.stock < 0 ? p.stock : 'Out'}</span>`;
  if (isLow(p)) return `<span class="stock low">${p.stock} left</span>`;
  return `<span class="stock">${p.stock} in stock</span>`;
}
function statusPill(o) {
  if (o.status === 'cancelled') return '<span class="pill danger">Cancelled</span>';
  if (o.status === 'delivered' && o.paid) return '<span class="pill ok">Done</span>';
  if (o.status === 'delivered') return '<span class="pill warn">Delivered · unpaid</span>';
  if (o.deliveryType === 'yango' && !o.paid) return '<span class="pill warn">Yango · needs prepay</span>';
  if (o.paid) return '<span class="pill accent">Paid · to deliver</span>';
  if (orderDay(o) < todayStr()) return '<span class="pill danger">Overdue</span>';
  return '<span class="pill">To deliver</span>';
}
function orderCard(o) {
  const c = calc(o);
  const when = [niceDate(orderDay(o)), niceTime(o.deliveryTime)].filter(Boolean).join(', ');
  const cls = o.status === 'cancelled' ? 'cancelled' : isDone(o) ? 'done' : '';
  const chk = o.status === 'cancelled' ? '' :
    `<button class="check ${isDone(o) ? 'on' : (o.status === 'delivered' || o.paid) ? 'half' : ''}" data-action="toggle-done" data-id="${o.id}" aria-label="Mark done">${ICON.check}</button>`;
  return `<div class="item order-card ${cls}">
    ${chk}
    <a class="grow" href="#/order/${o.id}" style="text-decoration:none;color:inherit">
      <div class="row"><div class="title grow ellipsis">${esc(o.customerName || 'No name')}</div><div class="amt">${money(c.total)}</div></div>
      <div class="sub ellipsis">${esc(itemsText(o))}</div>
      <div class="row" style="margin-top:4px"><div class="sub grow ellipsis">📍 ${esc(deliveryLabel(o))}${when ? ' · ' + esc(when) : ''}</div>${statusPill(o)}</div>
    </a>
  </div>`;
}
function emptyState(emoji, title, text, btn) {
  return `<div class="empty"><div class="em">${emoji}</div><b>${esc(title)}</b><div>${esc(text)}</div>${btn ? `<div style="margin-top:16px">${btn}</div>` : ''}</div>`;
}

/* =========================================================
   Router
   ========================================================= */
let currentRoute = '';
const views = {};

function route() {
  const hash = location.hash.replace(/^#\/?/, '') || 'home';
  const [name, id] = hash.split('/');
  const view = views[name] || views.home;
  closeSheet(true);
  pendingRender = false;
  const sameRoute = currentRoute === hash;
  currentRoute = hash;
  const v = view(id ? decodeURIComponent(id) : undefined);
  if (!v) return;
  const top = $('#topbar');
  top.className = v.back ? 'sub' : '';
  top.innerHTML = `${v.back ? `<a class="icon-btn" href="${v.back}" aria-label="Back">${ICON.back}</a>` : ''}<h1>${esc(v.title)}</h1>${v.action || ''}`;
  $('#view').innerHTML = v.html;
  document.body.classList.toggle('no-tabs', !!v.noTabs);
  $$('#tabbar [data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === (v.tab || name)));
  if (!sameRoute) window.scrollTo(0, 0);
  if (v.mount) v.mount();
  document.title = v.title === S.settings.businessName ? v.title : `${v.title} · ${S.settings.businessName}`;
}
let pendingRender = false;
function safeRerender() {
  const busy = $('#sheet-root .sheet') || /^(new-order|edit-order|product-new|product-edit|settings|account|cloud-setup)/.test(currentRoute);
  if (busy) { pendingRender = true; return; }
  rerender();
}
function rerender() { const y = window.scrollY; const r = currentRoute; currentRoute = r; route(); window.scrollTo(0, y); }
function go(hash, replace) { if (replace) location.replace(hash); else location.hash = hash; }

/* ---- global click actions ---- */
const actions = {};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(el.dataset, el, e); }
});

/* =========================================================
   HOME
   ========================================================= */
views.home = () => {
  const t = todayStr();
  const monthStart = t.slice(0, 8) + '01';
  const live = S.orders.filter(o => o.status !== 'cancelled');
  const delivered = S.orders.filter(o => o.status === 'delivered');
  const today = delivered.filter(o => orderDay(o) === t);
  const month = delivered.filter(o => orderDay(o) >= monthStart && orderDay(o) <= t.slice(0, 8) + '31');
  const tc = { total: sum(today, o => calc(o).total), profit: sum(today, o => calc(o).profit), cost: sum(today, o => calc(o).cost) };
  const mc = { total: sum(month, o => calc(o).total), profit: sum(month, o => calc(o).profit), cost: sum(month, o => calc(o).cost) };
  const mExp = sum(S.expenses.filter(x => x.date >= monthStart && x.date <= t.slice(0, 8) + '31'), x => num(x.amount));
  const pending = live.filter(o => !isDone(o)).sort(byDelivery);
  const unpaid = live.filter(o => o.status === 'delivered' && !o.paid);
  const low = S.products.filter(p => !p.archived && (p.stock <= 0 || isLow(p))).sort((a, b) => a.stock - b.stock);
  const hour = new Date().getHours();
  const hi = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const d = new Date();
  const needBackup = !Sync.user() && S.orders.length + S.products.length > 0 &&
    (Date.now() - new Date(S.settings.lastBackup || S.settings.createdAt).getTime()) > 7 * 864e5;

  let html = `<div class="greet row"><span class="grow">${hi} ✨ · ${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}</span>${syncChip()}</div>`;
  if (Sync.configured() && !Sync.user() && Sync.status().key === 'signed-out') {
    html += `<a class="card row" href="#/account" style="text-decoration:none"><div style="font-size:26px">☁️</div><div class="grow"><b>Sign in to your cloud</b><div class="small muted">So your shop is backed up and synced on all your devices.</div></div>${ICON.chev}</a>`;
  }

  if (!S.products.length && !S.orders.length) {
    html += `<div class="card">
      <div class="serif" style="font-size:22px;font-weight:700;margin-bottom:6px">Welcome to your shop 🛍️</div>
      <div class="muted" style="margin-bottom:14px">Start by adding the items you sell. Then every order you record takes them out of stock automatically.</div>
      <a class="btn primary block" href="#/product-new">Add your first product</a>
      <a class="btn block" style="margin-top:8px" href="#/install">How to put this app on your iPhone</a>
    </div>`;
  }

  html += `<div class="hero">
    <div class="label">Today's sales</div>
    <div class="big">${money(tc.total)}</div>
    <div class="split">
      <div><b>${today.length}</b><span>orders done</span></div>
      <div><b>${money(tc.cost, false)}</b><span>→ savings</span></div>
      <div><b>${money(tc.profit, false)}</b><span>→ spending</span></div>
    </div>
  </div>`;

  html += `<div class="stats">
    <a class="stat" href="#/orders"><div class="v">${pending.length}</div><div class="k">Orders to deliver</div></a>
    <a class="stat ${low.length ? 'alert' : ''}" href="#/products/low"><div class="v">${low.length}</div><div class="k">Low / out of stock</div></a>
  </div>`;

  if (needBackup) {
    html += `<a class="note" style="display:block;text-decoration:none" href="#/settings">💾 It's been a while since your last backup. Tap to save one.</a>`;
  }

  html += `<div class="section-title"><h2>Up next</h2><a href="#/orders">See all</a></div>`;
  html += pending.length ? `<div class="list">${pending.slice(0, 6).map(orderCard).join('')}</div>`
    : `<div class="card empty-mini">Nothing to deliver. Time to post on TikTok? 🎥</div>`;

  if (unpaid.length) {
    html += `<div class="note">💸 ${unpaid.length} delivered order${unpaid.length > 1 ? 's are' : ' is'} still unpaid (${money(sum(unpaid, o => calc(o).total))}).</div>`;
  }

  html += `<div class="section-title"><h2>This month</h2><a href="#/reports">Reports</a></div>
  <div class="stats">
    <div class="stat"><div class="v">${money(mc.total)}</div><div class="k">Sales · ${month.length} order${month.length === 1 ? '' : 's'}</div></div>
    <div class="stat"><div class="v">${money(mc.profit - mExp)}</div><div class="k">Profit after expenses</div></div>
    <div class="stat savings"><div class="v">${money(mc.cost)}</div><div class="k">Back to savings (product cost)</div></div>
    <div class="stat spending"><div class="v">${money(mc.profit)}</div><div class="k">To spending (profit + delivery)</div></div>
  </div>`;

  if (low.length) {
    html += `<div class="section-title"><h2>Restock soon</h2><a href="#/products/low">All</a></div>
    <div class="list">${low.slice(0, 5).map(p => `<a class="item" href="#/product/${p.id}">${thumb(p, 'sm')}<div class="grow"><div class="title ellipsis">${esc(p.name)}</div><div class="sub">${esc(p.category || '')}</div></div>${stockBadge(p)}</a>`).join('')}</div>`;
  }

  html += `<div class="btn-row" style="margin-top:16px">
    <button class="btn" data-action="copy-delivery">${ICON.truck} Copy delivery info</button>
    <a class="btn" href="#/product-new">${ICON.plus} Add product</a>
  </div>`;

  return { title: S.settings.businessName, html, action: `<button class="icon-btn theme-btn" data-action="toggle-theme" aria-label="Switch light or dark mode">${ICON.moon}${ICON.sun}</button>` };
};
actions['toggle-theme'] = () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  setTheme(dark ? 'light' : 'dark');
  toast(dark ? '☀️ Light mode' : '🌙 Dark mode');
};

function byDelivery(a, b) {
  const da = orderDay(a) + (a.deliveryTime || '99:99'), db = orderDay(b) + (b.deliveryTime || '99:99');
  return da < db ? -1 : da > db ? 1 : a.number - b.number;
}

actions['copy-delivery'] = () => copyText(S.settings.deliveryMessage, 'Delivery info copied — paste it in the chat');

/* ---- mark done ---- */
actions['toggle-done'] = async d => {
  const o = order(d.id);
  if (!o) return;
  if (isDone(o)) {
    if (await confirmBox(`Reopen order ${orderNo(o)}?`, 'It will go back to "to deliver" and unpaid.', 'Reopen')) {
      o.status = 'pending'; o.paid = false; o.completedAt = null; o.paidAt = null;
      save(); rerender();
    }
    return;
  }
  markDoneSheet(o);
};

function markDoneSheet(o) {
  const c = calc(o);
  let method = o.paymentMethod || S.settings.paymentMethods[0];
  openSheet(`<h3>Delivered & paid?</h3>
    <div class="card summary">
      <div class="line"><span>${esc(o.customerName)} · ${orderNo(o)}</span><b>${money(c.total)}</b></div>
      <div class="split-box"><div class="sv"><b>${money(c.cost)}</b><span>→ savings</span></div><div class="sp"><b>${money(c.profit)}</b><span>→ spending</span></div></div>
    </div>
    <div class="label">Paid with</div>
    <div class="chips" id="pm">${S.settings.paymentMethods.map(m => `<button class="chip ${m === method ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('')}</div>
    <div style="height:14px"></div>
    <button class="btn primary block" id="ok">${ICON.check} Mark as done</button>
    ${o.status !== 'delivered' ? '<button class="btn block" style="margin-top:8px" id="onlydel">Delivered, not paid yet</button>' : ''}
    ${!o.paid ? '<button class="btn block" style="margin-top:8px" id="onlypaid">Paid, not delivered yet</button>' : ''}`,
  sh => {
    $$('#pm .chip', sh).forEach(b => b.onclick = () => { method = b.dataset.m; $$('#pm .chip', sh).forEach(x => x.classList.toggle('on', x === b)); });
    const now = () => new Date().toISOString();
    $('#ok', sh).onclick = () => {
      o.status = 'delivered'; o.paid = true; o.paymentMethod = method;
      o.completedAt = o.completedAt || now(); o.paidAt = o.paidAt || now();
      save(); closeSheet(); toast(`${orderNo(o)} done ✓ ${money(c.cost)} to savings, ${money(c.profit)} to spending`); rerender();
    };
    const od = $('#onlydel', sh);
    if (od) od.onclick = () => { o.status = 'delivered'; o.completedAt = now(); save(); closeSheet(); toast('Marked delivered — waiting for payment'); rerender(); };
    const op = $('#onlypaid', sh);
    if (op) op.onclick = () => { o.paid = true; o.paymentMethod = method; o.paidAt = now(); save(); closeSheet(); toast('Marked paid ✓'); rerender(); };
  });
}

/* =========================================================
   ORDERS LIST
   ========================================================= */
let ordersFilter = 'open';
let ordersQuery = '';
views.orders = () => {
  const counts = {
    open: S.orders.filter(o => o.status !== 'cancelled' && !isDone(o)).length,
    done: S.orders.filter(isDone).length,
    cancelled: S.orders.filter(o => o.status === 'cancelled').length,
  };
  const html = `
    <div class="segment" id="ofilter">
      ${[['open', 'To do'], ['done', 'Done'], ['cancelled', 'Cancelled'], ['all', 'All']].map(([k, l]) =>
        `<button data-f="${k}" class="${ordersFilter === k ? 'on' : ''}">${l}${counts[k] != null ? `<span class="n">${counts[k]}</span>` : ''}</button>`).join('')}
    </div>
    <div class="search">${ICON.search}<input class="input" id="oq" type="search" placeholder="Search name, phone, item, #no." value="${esc(ordersQuery)}"></div>
    <div id="olist"></div>`;
  return {
    title: 'Orders', html,
    action: `<a class="top-action" href="#/new-order">+ New</a>`,
    mount() {
      $$('#ofilter button').forEach(b => b.onclick = () => {
        ordersFilter = b.dataset.f;
        $$('#ofilter button').forEach(x => x.classList.toggle('on', x === b));
        renderOrderList();
      });
      $('#oq').addEventListener('input', e => { ordersQuery = e.target.value; renderOrderList(); });
      renderOrderList();
    },
  };
};

function renderOrderList() {
  const q = ordersQuery.trim().toLowerCase();
  let list = S.orders.filter(o =>
    ordersFilter === 'all' ? true :
    ordersFilter === 'open' ? o.status !== 'cancelled' && !isDone(o) :
    ordersFilter === 'done' ? isDone(o) : o.status === 'cancelled');
  if (q) {
    list = list.filter(o => [o.customerName, o.phone, orderNo(o), o.location, o.notes, ...o.items.map(i => i.name)]
      .join(' ').toLowerCase().includes(q));
  }
  const el = $('#olist');
  if (!list.length) {
    el.innerHTML = q ? emptyState('🔍', 'No matches', 'Try another name, phone or item.')
      : ordersFilter === 'open' ? emptyState('🎀', 'All caught up', 'New orders you record will show here.', '<a class="btn primary" href="#/new-order">+ New order</a>')
        : emptyState('🗂️', 'Nothing here yet', '');
    return;
  }
  const t = todayStr();
  let groups = [];
  if (ordersFilter === 'open') {
    list.sort(byDelivery);
    const g = { overdue: [], today: [], tomorrow: [], later: [] };
    list.forEach(o => {
      const d = orderDay(o);
      if (d < t) g.overdue.push(o); else if (d === t) g.today.push(o); else if (d === addDays(t, 1)) g.tomorrow.push(o); else g.later.push(o);
    });
    groups = [['overdue', 'Overdue', g.overdue], ['', 'Today', g.today], ['', 'Tomorrow', g.tomorrow], ['', 'Later', g.later]].filter(x => x[2].length);
  } else {
    list.sort((a, b) => byDelivery(b, a));
    const map = new Map();
    list.forEach(o => { const d = orderDay(o); if (!map.has(d)) map.set(d, []); map.get(d).push(o); });
    groups = [...map].map(([d, os]) => ['', niceDate(d), os]);
  }
  el.innerHTML = groups.map(([cls, label, os]) => {
    const tot = sum(os.filter(o => o.status !== 'cancelled'), o => calc(o).total);
    return `<div class="group-label ${cls}"><span>${esc(label)}</span><span>${os.length} · ${money(tot)}</span></div><div class="list">${os.map(orderCard).join('')}</div>`;
  }).join('');
}

/* =========================================================
   ORDER DETAIL
   ========================================================= */
views.order = id => {
  const o = order(id);
  if (!o) { go('#/orders', true); return null; }
  const c = calc(o);
  const cu = cust(o.customerId);
  const tg = cleanHandle(cu?.telegram), tk = cleanHandle(cu?.tiktok);
  const when = [niceDate(orderDay(o)), niceTime(o.deliveryTime)].filter(Boolean).join(' · ');

  let html = `<div class="detail-head">
      <div class="muted small">${orderNo(o)} · ${esc(o.channel || '')}</div>
      <div class="big">${money(c.total)}</div>
      ${statusPill(o)}
    </div>`;

  if (o.status !== 'cancelled' && !isDone(o)) {
    html += `<button class="btn primary block" style="margin-bottom:12px" data-action="toggle-done" data-id="${o.id}">${ICON.check} Mark delivered & paid</button>`;
  }
  if (o.deliveryType === 'yango' && !o.paid && o.status !== 'cancelled') {
    html += `<div class="note">🛵 Yango order: get payment <b>before</b> handing the package to the driver. The driver collects their own fee.</div>`;
  }

  html += `<div class="actions-grid">
      ${o.phone ? `<a href="${telHref(o.phone)}">${ICON.phone}Call</a>` : `<button disabled style="opacity:.4">${ICON.phone}Call</button>`}
      ${tg ? `<a href="https://t.me/${encodeURIComponent(tg)}" target="_blank" rel="noopener">${ICON.send}Telegram</a>` : tk ? `<a href="https://www.tiktok.com/@${encodeURIComponent(tk)}" target="_blank" rel="noopener">${ICON.tiktok}TikTok</a>` : `<button data-action="copy-delivery">${ICON.truck}Delivery</button>`}
      <button data-action="copy-confirm" data-id="${o.id}">${ICON.copy}Message</button>
      <a href="#/edit-order/${o.id}">${ICON.edit}Edit</a>
    </div>`;

  html += `<div class="section-title"><h2>Customer</h2></div>
    <div class="list">
      ${cu ? `<a class="item" href="#/customer/${cu.id}">` : '<div class="item">'}
        <div class="thumb sm">${esc(initials(o.customerName))}</div>
        <div class="grow"><div class="title">${esc(o.customerName)}</div><div class="sub">${esc(o.phone || 'No phone')}${tg ? ' · @' + esc(tg) : tk ? ' · @' + esc(tk) : ''}</div></div>
      ${cu ? ICON.chev + '</a>' : '</div>'}
    </div>`;

  html += `<div class="section-title"><h2>Items (${c.units})</h2></div>
    <div class="list">${o.items.map(i => {
      const p = prod(i.productId);
      return `<a class="item" href="${p ? '#/product/' + p.id : '#/orders'}">${thumb(p || { name: i.name }, 'sm')}<div class="grow"><div class="title ellipsis">${esc(i.name)}</div><div class="sub">${i.qty} × ${money(i.price)}</div></div><b class="nowrap">${money(i.qty * i.price)}</b></a>`;
    }).join('')}</div>`;

  html += `<div class="card summary">
      <div class="line"><span class="muted">Subtotal</span><span>${money(c.subtotal)}</span></div>
      ${c.discount ? `<div class="line"><span class="muted">Discount</span><span>− ${money(c.discount)}</span></div>` : ''}
      <div class="line"><span class="muted">Delivery${o.deliveryType === 'yango' ? ' (driver collects)' : ''}</span><span>${o.deliveryType === 'yango' ? '—' : c.fee ? money(c.fee) : 'Free'}</span></div>
      <div class="line total"><span>Total</span><span>${money(c.total)}</span></div>
      <div class="split-box">
        <div class="sv"><b>${money(c.cost)}</b><span>Product cost → savings</span></div>
        <div class="sp"><b>${money(c.profit)}</b><span>Profit${c.fee ? ' + delivery' : ''} → spending</span></div>
      </div>
    </div>`;

  html += `<div class="card">
      <div class="kv"><span class="k">Delivery</span><span class="v">${esc(deliveryLabel(o))}</span></div>
      <div class="kv"><span class="k">When</span><span class="v">${esc(when || '—')}</span></div>
      <div class="kv"><span class="k">Payment</span><span class="v">${o.paid ? 'Paid · ' + esc(o.paymentMethod || '') : 'Not paid yet'}</span></div>
      <div class="kv"><span class="k">Ordered via</span><span class="v">${esc(o.channel || '—')}</span></div>
      <div class="kv"><span class="k">Recorded</span><span class="v">${esc(new Date(o.createdAt).toLocaleString())}</span></div>
      ${o.notes ? `<div class="kv"><span class="k">Notes</span><span class="v" style="white-space:pre-wrap">${esc(o.notes)}</span></div>` : ''}
    </div>`;

  html += `<div class="btn-row">
      ${o.status === 'cancelled'
        ? `<button class="btn" data-action="restore-order" data-id="${o.id}">Restore order</button>`
        : `<button class="btn danger" data-action="cancel-order" data-id="${o.id}">Cancel order</button>`}
      <button class="btn danger" data-action="delete-order" data-id="${o.id}">${ICON.trash} Delete</button>
    </div>
    ${isDone(o) ? `<button class="btn block" style="margin-top:8px" data-action="toggle-done" data-id="${o.id}">Reopen order</button>` : ''}`;

  return { title: `Order ${orderNo(o)}`, back: '#/orders', tab: 'orders', html };
};

function confirmationMessage(o) {
  const c = calc(o);
  const lines = [`Hi ${o.customerName.split(' ')[0]}! 🛍️ Thank you for ordering from ${S.settings.businessName} ✨`, '', '🧾 Your order:'];
  o.items.forEach(i => lines.push(`• ${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''} — ${money(i.price * i.qty)}`));
  if (c.discount) lines.push(`• Discount — −${money(c.discount)}`);
  if (o.deliveryType === 'yango') {
    lines.push('', `📍 Delivery: Yango${o.location ? ' to ' + o.location : ''}`, '⚠️ Please pay for your order in advance. The Yango fee is paid to the driver on delivery.');
  } else if (o.deliveryType === 'pickup') {
    lines.push('', '📍 Pickup / in person');
  } else {
    lines.push('', `📍 Delivery: ${o.location}${c.fee ? ` (${money(c.fee)})` : ' (free)'}`);
  }
  const when = [niceDate(orderDay(o)), niceTime(o.deliveryTime)].filter(Boolean).join(' at ');
  if (when) lines.push(`🗓️ ${when}`);
  lines.push('', `💰 Total: ${money(c.total)}`, '', 'See you soon! 🫶');
  return lines.join('\n');
}
actions['copy-confirm'] = d => { const o = order(d.id); if (o) copyText(confirmationMessage(o), 'Order message copied — paste it to your customer'); };

actions['cancel-order'] = async d => {
  const o = order(d.id);
  if (!o || !(await confirmBox(`Cancel ${orderNo(o)}?`, 'The items go back into stock. You can restore it later.', 'Cancel order', true))) return;
  applyStock(o.items, +1);
  o.status = 'cancelled'; o.paid = false;
  save(); toast('Order cancelled · stock returned'); rerender();
};
actions['restore-order'] = d => {
  const o = order(d.id);
  if (!o) return;
  applyStock(o.items, -1);
  o.status = 'pending';
  save(); toast('Order restored'); rerender();
};
actions['delete-order'] = async d => {
  const o = order(d.id);
  if (!o || !(await confirmBox(`Delete ${orderNo(o)} forever?`, o.status !== 'cancelled' ? 'The items go back into stock. This cannot be undone.' : 'This cannot be undone.', 'Delete', true))) return;
  if (o.status !== 'cancelled') applyStock(o.items, +1);
  S.orders = S.orders.filter(x => x !== o);
  save(); toast('Order deleted'); go('#/orders', true);
};

/* =========================================================
   ORDER FORM (new / edit)
   ========================================================= */
let draft = null;

function newDraft(customerId) {
  const c = customerId ? cust(customerId) : null;
  return {
    id: null, customerId: c ? c.id : null, customerName: c ? c.name : '', phone: c ? c.phone : '',
    handle: c ? (c.telegram || c.tiktok || '') : '',
    channel: S.settings.channels[0], items: [], discount: '', deliveryType: '', zoneId: null, location: c?.location || '',
    deliveryFee: 0, deliveryDate: todayStr(), deliveryTime: '', notes: '', paid: false,
    paymentMethod: S.settings.paymentMethods[0], _orig: {},
  };
}
function draftFromOrder(o) {
  const cu = cust(o.customerId);
  const orig = {};
  if (o.status !== 'cancelled') o.items.forEach(i => { orig[i.productId] = (orig[i.productId] || 0) + i.qty; });
  return {
    ...JSON.parse(JSON.stringify(o)),
    handle: o.channel === 'TikTok' ? (cu?.tiktok || '') : (cu?.telegram || cu?.tiktok || ''),
    discount: o.discount || '', _orig: orig,
  };
}
function available(pid) {
  const p = prod(pid);
  if (!p) return 0;
  const inDraft = sum(draft.items.filter(i => i.productId === pid), i => i.qty);
  return num(p.stock) + (draft._orig[pid] || 0) - inDraft;
}

views['new-order'] = cid => orderForm(null, cid);
views['edit-order'] = id => orderForm(id);

function orderForm(id, cid) {
  if (id) {
    const o = order(id);
    if (!o) { go('#/orders', true); return null; }
    if (!draft || draft.id !== id) draft = draftFromOrder(o);
  } else if (!draft || draft.id || cid) {
    draft = newDraft(cid);
  }
  const dz = draft;
  const zonesByFee = {};
  S.settings.zones.forEach(z => { (zonesByFee[z.fee] = zonesByFee[z.fee] || []).push(z); });
  const fees = Object.keys(zonesByFee).map(Number).sort((a, b) => a - b);
  const sel = key => {
    if (key === 'pickup' || key === 'yango' || key === 'other') return dz.deliveryType === key;
    return dz.deliveryType === 'zone' && dz.zoneId === key;
  };

  const html = `
    <div class="section-title" style="margin-top:6px"><h2>Customer</h2></div>
    <div class="field" style="position:relative">
      <input class="input" id="f-name" data-f="customerName" placeholder="Customer name" autocomplete="off" value="${esc(dz.customerName)}">
    </div>
    <div class="list suggest" id="f-suggest" hidden></div>
    <div class="two">
      <div class="field"><input class="input" id="f-phone" data-f="phone" type="tel" inputmode="tel" placeholder="Phone number" autocomplete="off" value="${esc(dz.phone)}"></div>
      <div class="field"><input class="input" data-f="handle" placeholder="@username" autocomplete="off" autocapitalize="off" value="${esc(dz.handle)}"></div>
    </div>
    <div class="label">Ordered via</div>
    <div class="chips" data-group="channel">${S.settings.channels.map(ch => `<button class="chip ${dz.channel === ch ? 'on' : ''}" data-action="f-chip" data-key="channel" data-val="${esc(ch)}">${esc(ch)}</button>`).join('')}</div>

    <div class="section-title"><h2>Items</h2><button class="link" data-action="f-pick">+ Add item</button></div>
    <div class="list" id="f-items"></div>

    <div class="section-title"><h2>Delivery</h2><button class="link" data-action="copy-delivery">Copy delivery info</button></div>
    <div class="chips" data-group="delivery">
      ${fees.map(f => `<div class="chip-group-label">${f === 0 ? 'Free delivery' : money(f) + ' delivery'}</div>` +
        zonesByFee[f].map(z => `<button class="chip ${sel(z.id) ? 'on' : ''}" data-action="f-delivery" data-val="${z.id}">${esc(z.name)}</button>`).join('')).join('')}
      <div class="chip-group-label">Other</div>
      <button class="chip ${sel('yango') ? 'on' : ''}" data-action="f-delivery" data-val="yango">🛵 Yango</button>
      <button class="chip ${sel('pickup') ? 'on' : ''}" data-action="f-delivery" data-val="pickup">🤝 Pickup / in person</button>
      <button class="chip ${sel('other') ? 'on' : ''}" data-action="f-delivery" data-val="other">📍 Custom place</button>
    </div>
    <div id="f-dextra" style="margin-top:12px"></div>
    <div class="two" style="margin-top:12px">
      <div class="field"><label>Date</label><input class="input" type="date" data-f="deliveryDate" value="${esc(dz.deliveryDate)}"></div>
      <div class="field"><label>Time</label><input class="input" type="time" data-f="deliveryTime" value="${esc(dz.deliveryTime)}"></div>
    </div>

    <div class="section-title"><h2>Payment</h2></div>
    <div class="card">
      <label class="toggle"><span><b>Already paid</b><br><span class="small muted">e.g. paid in advance by Telebirr</span></span>
        <span class="switch"><input type="checkbox" id="f-paid" ${dz.paid ? 'checked' : ''}><span></span></span></label>
      <div id="f-paywrap" ${dz.paid ? '' : 'hidden'} style="margin-top:10px">
        <div class="chips" data-group="paymentMethod">${S.settings.paymentMethods.map(m => `<button class="chip ${dz.paymentMethod === m ? 'on' : ''}" data-action="f-chip" data-key="paymentMethod" data-val="${esc(m)}">${esc(m)}</button>`).join('')}</div>
      </div>
    </div>
    <div class="field"><label>Discount (optional)</label>
      <div class="input-group"><input class="input" data-f="discount" inputmode="decimal" placeholder="0" value="${esc(dz.discount)}"><span class="suffix">${esc(S.settings.currency)}</span></div>
    </div>
    <div class="field"><label>Notes (optional)</label><textarea class="input" data-f="notes" placeholder="Gift wrap, colour, landmark…">${esc(dz.notes)}</textarea></div>

    <div class="card summary" id="f-summary"></div>

    <div class="sticky-save">
      <div class="tot" id="f-tot"></div>
      <button class="btn primary" data-action="f-save" style="min-width:140px">${id ? 'Save changes' : 'Save order'}</button>
    </div>`;

  return {
    title: id ? `Edit ${orderNo(order(id))}` : 'New order',
    back: id ? `#/order/${id}` : '#/orders', tab: 'orders', html, noTabs: true,
    action: `<button class="icon-btn" data-action="f-discard" aria-label="Discard">${ICON.x}</button>`,
    mount() {
      $$('[data-f]').forEach(inp => inp.addEventListener('input', () => {
        draft[inp.dataset.f] = inp.value;
        if (inp.dataset.f === 'customerName' || inp.dataset.f === 'phone') {
          if (draft.customerId) {
            const c = cust(draft.customerId);
            if (c && inp.dataset.f === 'customerName' && c.name !== inp.value) draft.customerId = null;
          }
          renderSuggest(inp.value);
        }
        if (['discount', 'deliveryFee'].includes(inp.dataset.f)) renderSummary();
      }));
      $('#f-name').addEventListener('blur', () => setTimeout(() => { const s = $('#f-suggest'); if (s) s.hidden = true; }, 200));
      $('#f-phone').addEventListener('blur', () => setTimeout(() => { const s = $('#f-suggest'); if (s) s.hidden = true; }, 200));
      $('#f-paid').addEventListener('change', e => { draft.paid = e.target.checked; $('#f-paywrap').hidden = !draft.paid; renderSummary(); });
      renderItems(); renderDeliveryExtra(); renderSummary();
    },
  };
}

function renderSuggest(q) {
  const box = $('#f-suggest');
  q = (q || '').trim().toLowerCase();
  if (q.length < 2) { box.hidden = true; return; }
  const digits = q.replace(/\D/g, '');
  const m = S.customers.filter(c => c.name.toLowerCase().includes(q) || (digits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(digits))).slice(0, 4);
  if (!m.length) { box.hidden = true; return; }
  box.innerHTML = m.map(c => `<button class="item" data-action="f-cust" data-id="${c.id}"><div class="thumb sm">${esc(initials(c.name))}</div><div class="grow"><div class="title">${esc(c.name)}</div><div class="sub">${esc(c.phone || '')} · ${customerStats(c.id).count} orders</div></div></button>`).join('');
  box.hidden = false;
}
actions['f-cust'] = d => {
  const c = cust(d.id);
  if (!c) return;
  Object.assign(draft, { customerId: c.id, customerName: c.name, phone: c.phone || '', handle: c.telegram || c.tiktok || '' });
  $('#f-name').value = c.name; $('#f-phone').value = c.phone || ''; $('[data-f=handle]').value = draft.handle;
  if (c.location && !draft.deliveryType) {
    const z = S.settings.zones.find(z => z.name === c.location);
    if (z) { setDelivery(z.id); }
  }
  $('#f-suggest').hidden = true;
};

actions['f-chip'] = (d, el) => {
  draft[d.key] = d.val;
  $$(`[data-group="${d.key}"] .chip`).forEach(c => c.classList.toggle('on', c === el));
};

function setDelivery(val) {
  if (val === 'pickup' || val === 'yango' || val === 'other') {
    const wasZone = draft.deliveryType === 'zone';
    draft.deliveryType = val; draft.zoneId = null;
    if (val !== 'other') draft.deliveryFee = 0;
    if (wasZone) draft.location = '';
  } else {
    const z = zone(val);
    draft.deliveryType = 'zone'; draft.zoneId = z.id; draft.location = z.name; draft.deliveryFee = z.fee;
  }
  $$('[data-group="delivery"] .chip').forEach(c => c.classList.toggle('on', c.dataset.val === val));
  renderDeliveryExtra(); renderSummary();
}
actions['f-delivery'] = d => setDelivery(d.val);

function renderDeliveryExtra() {
  const el = $('#f-dextra');
  if (!el || !draft) return;
  const t = draft.deliveryType;
  if (t === 'yango') {
    el.innerHTML = `<div class="field"><input class="input" data-fx="location" placeholder="Customer's area (optional)" value="${esc(draft.location)}"></div>
      <div class="note">🛵 Customer must pay for the order <b>before</b> you hand it to the driver. The driver collects the Yango fee directly, so it isn't added to the total.</div>`;
  } else if (t === 'other') {
    el.innerHTML = `<div class="two"><div class="field"><label>Place</label><input class="input" data-fx="location" placeholder="e.g. Sarbet" value="${esc(draft.location)}"></div>
      <div class="field"><label>Delivery fee</label><div class="input-group"><input class="input" data-fx="deliveryFee" inputmode="decimal" placeholder="0" value="${esc(draft.deliveryFee || '')}"><span class="suffix">${esc(S.settings.currency)}</span></div></div></div>`;
  } else {
    el.innerHTML = '';
  }
  $$('[data-fx]', el).forEach(inp => inp.addEventListener('input', () => {
    draft[inp.dataset.fx] = inp.dataset.fx === 'deliveryFee' ? num(inp.value) : inp.value;
    renderSummary();
  }));
}

function renderItems() {
  const el = $('#f-items');
  if (!el || !draft) return;
  if (!draft.items.length) {
    el.innerHTML = `<button class="item" data-action="f-pick"><div class="thumb sm">+</div><div class="grow"><div class="title" style="color:var(--accent)">Add items from your products</div><div class="sub">Stock updates automatically</div></div></button>`;
  } else {
    el.innerHTML = draft.items.map((it, idx) => {
      const p = prod(it.productId);
      const left = available(it.productId);
      return `<div class="item">${thumb(p || { name: it.name }, 'sm')}
        <div class="grow"><div class="title ellipsis">${esc(it.name)}</div><div class="sub">${money(it.price)} each · ${left} more available</div></div>
        <div class="stepper"><button data-action="f-qty" data-idx="${idx}" data-d="-1" aria-label="Less">−</button><span>${it.qty}</span><button data-action="f-qty" data-idx="${idx}" data-d="1" aria-label="More">+</button></div>
      </div>`;
    }).join('') + `<button class="item" data-action="f-pick"><div class="grow" style="color:var(--accent);font-weight:600;text-align:center">+ Add another item</div></button>`;
  }
  renderSummary();
}
actions['f-qty'] = d => {
  const it = draft.items[+d.idx];
  if (!it) return;
  if (+d.d > 0 && available(it.productId) <= 0) { toast('No more in stock — restock first'); return; }
  it.qty += +d.d;
  if (it.qty <= 0) draft.items.splice(+d.idx, 1);
  renderItems();
};

actions['f-pick'] = () => {
  const list = () => {
    const q = ($('#pk-q')?.value || '').trim().toLowerCase();
    const ps = S.products.filter(p => !p.archived && (!q || (p.name + ' ' + (p.category || '')).toLowerCase().includes(q)))
      .sort((a, b) => (b.stock > 0) - (a.stock > 0) || a.name.localeCompare(b.name));
    if (!S.products.length) return `<div class="empty-mini">You haven't added any products yet.<br><a class="btn primary" style="margin-top:10px" href="#/product-new">Add a product</a></div>`;
    if (!ps.length) return `<div class="empty-mini">No products match.</div>`;
    return ps.map(p => {
      const inCart = sum(draft.items.filter(i => i.productId === p.id), i => i.qty);
      const left = available(p.id);
      return `<button class="item" data-pid="${p.id}" ${left <= 0 ? 'style="opacity:.5"' : ''}>${thumb(p, 'sm')}
        <div class="grow"><div class="title ellipsis">${esc(p.name)}</div><div class="sub">${money(p.price)} · ${left > 0 ? left + ' available' : 'out of stock'}</div></div>
        ${inCart ? `<span class="pill ok">✓ ${inCart}</span>` : '<span class="pill accent">Add</span>'}</button>`;
    }).join('');
  };
  openSheet(`<div class="sheet-head"><h3>Add items</h3><button class="btn" id="pk-done">Done</button></div>
    <div class="search">${ICON.search}<input class="input" id="pk-q" type="search" placeholder="Search products"></div>
    <div class="list" id="pk-list">${list()}</div>`, sh => {
    $('#pk-q', sh).addEventListener('input', () => { $('#pk-list', sh).innerHTML = list(); });
    $('#pk-done', sh).onclick = () => closeSheet();
    $('#pk-list', sh).addEventListener('click', e => {
      const b = e.target.closest('[data-pid]');
      if (!b) return;
      const p = prod(b.dataset.pid);
      if (available(p.id) <= 0) { toast(`${p.name} is out of stock`); return; }
      const ex = draft.items.find(i => i.productId === p.id);
      if (ex) ex.qty++; else draft.items.push({ productId: p.id, name: p.name, qty: 1, cost: num(p.cost), price: num(p.price) });
      $('#pk-list', sh).innerHTML = list();
      renderItems();
    });
    sheetClose = () => renderItems();
  });
};

function renderSummary() {
  const el = $('#f-summary');
  if (!el || !draft) return;
  const c = calc(draft);
  const feeTxt = draft.deliveryType === 'yango' ? 'Driver collects' : !draft.deliveryType ? '—' : c.fee ? money(c.fee) : 'Free';
  el.innerHTML = `
    <div class="line"><span class="muted">Items (${c.units})</span><span>${money(c.subtotal)}</span></div>
    ${c.discount ? `<div class="line"><span class="muted">Discount</span><span>− ${money(c.discount)}</span></div>` : ''}
    <div class="line"><span class="muted">Delivery</span><span>${feeTxt}</span></div>
    <div class="line total"><span>Total</span><span>${money(c.total)}</span></div>
    <div class="split-box">
      <div class="sv"><b>${money(c.cost)}</b><span>Product cost → savings</span></div>
      <div class="sp"><b>${money(c.profit)}</b><span>Profit${c.fee ? ' + delivery' : ''} → spending</span></div>
    </div>`;
  $('#f-tot').innerHTML = `<b>${money(c.total)}</b><span>${c.units} item${c.units === 1 ? '' : 's'} · profit ${money(c.profit)}</span>`;
}

actions['f-discard'] = async () => {
  const id = draft && draft.id;
  const dirty = draft && (draft.items.length || draft.customerName);
  if (!id && dirty && !(await confirmBox('Discard this order?', 'What you typed will be lost.', 'Discard', true))) return;
  draft = null;
  go(id ? `#/order/${id}` : '#/orders');
};

actions['f-save'] = () => {
  const d = draft;
  d.customerName = (d.customerName || '').trim();
  if (!d.customerName) { toast('Add the customer\'s name'); $('#f-name').focus(); return; }
  if (!d.items.length) { toast('Add at least one item'); return; }
  if (!d.deliveryType) { toast('Choose a delivery option'); return; }
  if (d.deliveryType === 'other' && !String(d.location || '').trim()) { toast('Type the delivery place'); return; }

  // customer: link existing or create
  const phoneDigits = String(d.phone || '').replace(/\D/g, '');
  let c = d.customerId ? cust(d.customerId) : null;
  if (!c && phoneDigits.length >= 6) c = S.customers.find(x => String(x.phone || '').replace(/\D/g, '') === phoneDigits);
  if (!c) c = S.customers.find(x => x.name.toLowerCase() === d.customerName.toLowerCase() && (!x.phone || !d.phone));
  if (!c) {
    c = { id: uid(), name: d.customerName, phone: d.phone || '', tiktok: '', telegram: '', location: '', notes: '', createdAt: new Date().toISOString() };
    S.customers.push(c);
  }
  if (d.phone) c.phone = d.phone;
  const h = cleanHandle(d.handle);
  if (h) { if (d.channel === 'TikTok') c.tiktok = h; else c.telegram = h; }
  if (d.deliveryType === 'zone' || d.deliveryType === 'other') c.location = d.location;

  const fields = {
    customerId: c.id, customerName: d.customerName, phone: d.phone || '', channel: d.channel,
    items: d.items.map(i => ({ ...i })), discount: num(d.discount),
    deliveryType: d.deliveryType, zoneId: d.zoneId, location: (d.location || '').trim(),
    deliveryFee: d.deliveryType === 'yango' || d.deliveryType === 'pickup' ? 0 : num(d.deliveryFee),
    deliveryDate: d.deliveryDate || todayStr(), deliveryTime: d.deliveryTime || '', notes: (d.notes || '').trim(),
  };

  let o;
  if (d.id) {
    o = order(d.id);
    if (o.status !== 'cancelled') applyStock(o.items, +1);
    Object.assign(o, fields);
    if (o.status !== 'cancelled') applyStock(o.items, -1);
    if (d.paid && !o.paid) { o.paid = true; o.paidAt = new Date().toISOString(); }
    if (!d.paid) { o.paid = false; o.paidAt = null; }
    o.paymentMethod = d.paymentMethod;
    o.updatedAt = new Date().toISOString();
  } else {
    o = { id: uid(), number: Math.max(0, ...S.orders.map(x => x.number || 0)) + 1, status: 'pending', createdAt: new Date().toISOString(), ...fields,
      paid: !!d.paid, paymentMethod: d.paymentMethod, paidAt: d.paid ? new Date().toISOString() : null, completedAt: null };
    S.orders.push(o);
    applyStock(o.items, -1);
  }
  draft = null;
  save();
  toast(d.id ? 'Order updated ✓' : `Order ${orderNo(o)} saved ✓`);
  go(`#/order/${o.id}`, true);
};

/* =========================================================
   PRODUCTS
   ========================================================= */
let prodQuery = '', prodCat = 'All', prodFilter = 'all';
views.products = filter => {
  if (filter === 'low') prodFilter = 'low';
  const active = S.products.filter(p => !p.archived);
  const units = sum(active, p => Math.max(0, p.stock));
  const valCost = sum(active, p => Math.max(0, p.stock) * num(p.cost));
  const valSell = sum(active, p => Math.max(0, p.stock) * num(p.price));
  const cats = ['All', ...new Set(active.map(p => p.category).filter(Boolean))];
  const html = `
    ${active.length ? `<div class="stats">
      <div class="stat"><div class="v">${units}</div><div class="k">Items in stock · ${active.length} products</div></div>
      <div class="stat"><div class="v">${money(valSell)}</div><div class="k">Stock worth (cost ${money(valCost)})</div></div>
    </div>` : ''}
    <div class="search">${ICON.search}<input class="input" id="pq" type="search" placeholder="Search products" value="${esc(prodQuery)}"></div>
    <div class="segment" id="pfilter">${[['all', 'All'], ['low', 'Low & out'], ['archived', 'Archived']].map(([k, l]) => `<button data-f="${k}" class="${prodFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${cats.length > 2 ? `<div class="chips scroll" id="pcats">${cats.map(c => `<button class="chip ${prodCat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    <div id="plist"></div>`;
  return {
    title: 'Products', html, tab: 'products',
    action: `<a class="top-action" href="#/product-new">+ Add</a>`,
    mount() {
      $('#pq').addEventListener('input', e => { prodQuery = e.target.value; renderProdList(); });
      $$('#pfilter button').forEach(b => b.onclick = () => { prodFilter = b.dataset.f; $$('#pfilter button').forEach(x => x.classList.toggle('on', x === b)); renderProdList(); });
      $$('#pcats .chip').forEach(b => b.onclick = () => { prodCat = b.dataset.c; $$('#pcats .chip').forEach(x => x.classList.toggle('on', x === b)); renderProdList(); });
      renderProdList();
    },
  };
};
function renderProdList() {
  const q = prodQuery.trim().toLowerCase();
  let ps = S.products.filter(p => prodFilter === 'archived' ? p.archived : !p.archived);
  if (prodFilter === 'low') ps = ps.filter(p => p.stock <= 0 || isLow(p));
  if (prodCat !== 'All') ps = ps.filter(p => p.category === prodCat);
  if (q) ps = ps.filter(p => [p.name, p.category, p.notes, p.source].join(' ').toLowerCase().includes(q));
  ps.sort((a, b) => prodFilter === 'low' ? a.stock - b.stock : a.name.localeCompare(b.name));
  const el = $('#plist');
  if (!S.products.length) {
    el.innerHTML = emptyState('💄', 'No products yet', 'Add what you sell — makeup, jewelry, journals, anything odd & lovely.', '<a class="btn primary" href="#/product-new">+ Add product</a>');
    return;
  }
  if (!ps.length) { el.innerHTML = emptyState(prodFilter === 'low' ? '🎉' : '🔍', prodFilter === 'low' ? 'Everything is well stocked' : 'Nothing found', ''); return; }
  el.innerHTML = `<div class="list">${ps.map(p => `<a class="item" href="#/product/${p.id}">${thumb(p)}
    <div class="grow"><div class="title ellipsis">${esc(p.name)}</div><div class="sub">${money(p.price)} · ${esc(p.category || 'No category')}</div></div>
    ${stockBadge(p)}</a>`).join('')}</div>`;
}

views.product = id => {
  const p = prod(id);
  if (!p) { go('#/products', true); return null; }
  const st = productSales(p.id);
  const margin = num(p.price) - num(p.cost);
  const marginPct = num(p.price) ? Math.round(margin / num(p.price) * 100) : 0;
  const pending = S.orders.filter(o => o.status !== 'cancelled' && !isDone(o) && o.items.some(i => i.productId === p.id));
  const recentOrders = S.orders.filter(o => o.items.some(i => i.productId === p.id)).sort((a, b) => byDelivery(b, a)).slice(0, 8);
  const history = S.restocks.filter(r => r.productId === p.id).sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).slice(0, 8);

  const html = `
    ${p.photo ? `<img class="thumb lg" src="${p.photo}" alt="" style="margin-bottom:12px">` : ''}
    <div class="card">
      <div class="row"><div class="grow"><div class="serif" style="font-size:22px;font-weight:700">${esc(p.name)}</div><div class="muted small">${esc(p.category || 'No category')}${p.archived ? ' · Archived' : ''}</div></div>${stockBadge(p)}</div>
      <hr>
      <div class="kv"><span class="k">Selling price</span><span class="v">${money(p.price)}</span></div>
      <div class="kv"><span class="k">Product cost</span><span class="v">${money(p.cost)}</span></div>
      <div class="kv"><span class="k">Profit per item</span><span class="v" style="color:var(--ok)">${money(margin)} (${marginPct}%)</span></div>
      <div class="kv"><span class="k">In stock</span><span class="v">${p.stock}${pending.length ? ` <span class="muted small">(${sum(pending, o => sum(o.items.filter(i => i.productId === p.id), i => i.qty))} reserved in open orders)</span>` : ''}</span></div>
      <div class="kv"><span class="k">Low-stock alert at</span><span class="v">${lowLimit(p)}</span></div>
      ${p.source ? `<div class="kv"><span class="k">Bought from</span><span class="v">${esc(p.source)}</span></div>` : ''}
      ${p.notes ? `<div class="kv"><span class="k">Notes</span><span class="v" style="white-space:pre-wrap">${esc(p.notes)}</span></div>` : ''}
    </div>
    <div class="btn-row three" style="margin-bottom:12px">
      <button class="btn primary" data-action="restock" data-id="${p.id}">${ICON.plus} Restock</button>
      <button class="btn" data-action="adjust" data-id="${p.id}">Count</button>
      <a class="btn" href="#/product-edit/${p.id}">${ICON.edit} Edit</a>
    </div>
    <div class="stats">
      <div class="stat"><div class="v">${st.units}</div><div class="k">Sold (delivered)</div></div>
      <div class="stat"><div class="v">${money(st.profit)}</div><div class="k">Profit made · sales ${money(st.revenue)}</div></div>
    </div>
    ${recentOrders.length ? `<div class="section-title"><h2>Orders with this item</h2></div><div class="list">${recentOrders.map(orderCard).join('')}</div>` : ''}
    ${history.length ? `<div class="section-title"><h2>Stock history</h2></div><div class="list">${history.map(r => `<div class="item"><div class="grow"><div class="title">${r.type === 'adjust' ? `Counted → ${r.newStock}` : `+${r.qty} restocked`}</div><div class="sub">${niceDate(r.date)}${r.type !== 'adjust' ? ` · ${money(r.unitCost)} each` : ''}${r.note ? ' · ' + esc(r.note) : ''}</div></div>${r.type !== 'adjust' ? `<b>${money(r.qty * r.unitCost)}</b>` : `<span class="muted small">${r.qty >= 0 ? '+' : ''}${r.qty}</span>`}</div>`).join('')}</div>` : ''}
    <div class="btn-row" style="margin-top:16px">
      <button class="btn" data-action="dup-product" data-id="${p.id}">${ICON.copy} Duplicate</button>
      ${p.archived ? `<button class="btn" data-action="archive-product" data-id="${p.id}">Unarchive</button>` : `<button class="btn" data-action="archive-product" data-id="${p.id}">Archive</button>`}
    </div>
    <button class="btn danger block" style="margin-top:8px" data-action="delete-product" data-id="${p.id}">${ICON.trash} Delete product</button>`;
  return { title: p.name, back: '#/products', tab: 'products', html };
};

actions['restock'] = d => {
  const p = prod(d.id);
  openSheet(`<h3>Restock ${esc(p.name)}</h3>
    <div class="two">
      <div class="field"><label>How many?</label><input class="input" id="r-qty" inputmode="numeric" placeholder="0"></div>
      <div class="field"><label>Cost each</label><div class="input-group"><input class="input" id="r-cost" inputmode="decimal" value="${esc(p.cost)}"><span class="suffix">${esc(S.settings.currency)}</span></div></div>
    </div>
    <div class="field"><label>Date</label><input class="input" type="date" id="r-date" value="${todayStr()}"></div>
    <div class="field"><label>Note (optional)</label><input class="input" id="r-note" placeholder="Where you bought it"></div>
    <div class="note info" id="r-tot">Now ${p.stock} in stock.</div>
    <label class="toggle" style="margin:6px 0 14px"><span class="small">Update product cost to this price</span><span class="switch"><input type="checkbox" id="r-upd" checked><span></span></span></label>
    <button class="btn primary block" id="r-ok">Add to stock</button>`, sh => {
    const upd = () => { const q = int($('#r-qty', sh).value); $('#r-tot', sh).textContent = `Stock ${p.stock} → ${p.stock + q} · you spent ${money(q * num($('#r-cost', sh).value))}`; };
    $('#r-qty', sh).addEventListener('input', upd); $('#r-cost', sh).addEventListener('input', upd);
    setTimeout(() => $('#r-qty', sh).focus(), 250);
    $('#r-ok', sh).onclick = () => {
      const qty = int($('#r-qty', sh).value);
      if (!qty) { toast('Enter how many you got'); return; }
      const unitCost = num($('#r-cost', sh).value);
      S.restocks.push({ id: uid(), productId: p.id, qty, unitCost, date: $('#r-date', sh).value || todayStr(), note: $('#r-note', sh).value.trim(), type: 'restock' });
      p.stock = num(p.stock) + qty;
      if ($('#r-upd', sh).checked) p.cost = unitCost;
      save(); closeSheet(); toast(`+${qty} added · now ${p.stock} in stock`); rerender();
    };
  });
};
actions['adjust'] = d => {
  const p = prod(d.id);
  openSheet(`<h3>Count stock</h3><p class="muted small" style="margin-top:-6px">Physically counted ${esc(p.name)}? Set the real number here (for breakages, gifts, mistakes).</p>
    <div class="field"><label>Actual number in stock</label><input class="input" id="a-n" inputmode="numeric" value="${p.stock}"></div>
    <div class="field"><label>Reason (optional)</label><input class="input" id="a-note" placeholder="e.g. one broke, gave as gift"></div>
    <button class="btn primary block" id="a-ok">Save count</button>`, sh => {
    $('#a-ok', sh).onclick = () => {
      const n = Math.round(num($('#a-n', sh).value));
      const diff = n - p.stock;
      if (diff) S.restocks.push({ id: uid(), productId: p.id, qty: diff, unitCost: 0, date: todayStr(), note: $('#a-note', sh).value.trim(), type: 'adjust', newStock: n });
      p.stock = n;
      save(); closeSheet(); toast(`Stock set to ${n}`); rerender();
    };
  });
};
actions['archive-product'] = d => { const p = prod(d.id); p.archived = !p.archived; save(); toast(p.archived ? 'Archived — hidden from new orders' : 'Back in your products'); rerender(); };
actions['dup-product'] = d => {
  const p = prod(d.id);
  const n = { ...p, id: uid(), name: p.name + ' (copy)', stock: 0, archived: false, createdAt: new Date().toISOString() };
  S.products.push(n); save(); toast('Duplicated — edit the copy'); go(`#/product-edit/${n.id}`);
};
actions['delete-product'] = async d => {
  const p = prod(d.id);
  const used = S.orders.some(o => o.items.some(i => i.productId === p.id));
  if (used) {
    if (await confirmBox('This product is in past orders', 'Archive it instead? It stays in your reports but disappears from new orders.', 'Archive')) {
      p.archived = true; save(); rerender();
    }
    return;
  }
  if (!(await confirmBox(`Delete ${p.name}?`, 'This cannot be undone.', 'Delete', true))) return;
  S.products = S.products.filter(x => x !== p);
  S.restocks = S.restocks.filter(r => r.productId !== p.id);
  save(); toast('Product deleted'); go('#/products', true);
};

/* ---- product form ---- */
views['product-new'] = () => productForm(null);
views['product-edit'] = id => productForm(id);

function productForm(id) {
  const p = id ? prod(id) : null;
  if (id && !p) { go('#/products', true); return null; }
  const f = p ? { ...p } : { name: '', category: '', cost: '', price: '', stock: '', lowStock: '', photo: '', notes: '', source: '' };
  const cats = [...new Set([...S.settings.categories, ...S.products.map(x => x.category).filter(Boolean)])];
  let photo = f.photo || '';
  const html = `
    <div class="photo-pick">
      <label for="pp-file" id="pp-thumb">${photo ? `<img class="thumb" src="${photo}" alt="">` : `<div class="thumb">📷</div>`}</label>
      <div><label for="pp-file" class="btn">${photo ? 'Change photo' : 'Add photo'}</label>
      ${photo ? '<button class="link" id="pp-remove" style="display:block;margin-top:8px;color:var(--danger)">Remove photo</button>' : ''}</div>
      <input type="file" id="pp-file" accept="image/*">
    </div>
    <div class="field"><label>Product name</label><input class="input" id="pf-name" placeholder="e.g. Strawberry lip oil" value="${esc(f.name)}"></div>
    <div class="field"><label>Category</label>
      <div class="chips" id="pf-cats">${cats.map(c => `<button class="chip ${f.category === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}<button class="chip" data-c="__new">+ New</button></div>
    </div>
    <div class="two">
      <div class="field"><label>Product cost (you paid)</label><div class="input-group"><input class="input" id="pf-cost" inputmode="decimal" placeholder="0" value="${esc(f.cost)}"><span class="suffix">${esc(S.settings.currency)}</span></div></div>
      <div class="field"><label>Selling price</label><div class="input-group"><input class="input" id="pf-price" inputmode="decimal" placeholder="0" value="${esc(f.price)}"><span class="suffix">${esc(S.settings.currency)}</span></div></div>
    </div>
    <div class="note info" id="pf-margin" hidden></div>
    <div class="two">
      <div class="field"><label>${p ? 'In stock now' : 'How many do you have?'}</label><input class="input" id="pf-stock" inputmode="numeric" placeholder="0" value="${esc(f.stock)}"></div>
      <div class="field"><label>Alert me when ≤</label><input class="input" id="pf-low" inputmode="numeric" placeholder="${S.settings.defaultLowStock}" value="${esc(f.lowStock ?? '')}"></div>
    </div>
    ${p ? '<p class="small muted" style="margin-top:-4px">Tip: use <b>Restock</b> on the product page when you buy more — it keeps a history of what you spent.</p>' : ''}
    <div class="field"><label>Bought from (optional)</label><input class="input" id="pf-source" placeholder="Shop, market, supplier…" value="${esc(f.source || '')}"></div>
    <div class="field"><label>Notes (optional)</label><textarea class="input" id="pf-notes" placeholder="Colours, sizes, description for TikTok…">${esc(f.notes || '')}</textarea></div>
    <div class="sticky-save"><div class="tot" id="pf-tot"></div><button class="btn primary" id="pf-save" style="min-width:140px">${p ? 'Save' : 'Add product'}</button></div>`;

  return {
    title: p ? 'Edit product' : 'New product', back: p ? `#/product/${p.id}` : '#/products', tab: 'products', html, noTabs: true,
    mount() {
      let category = f.category || '';
      const upd = () => {
        const c = num($('#pf-cost').value), pr = num($('#pf-price').value);
        const m = $('#pf-margin');
        if (pr) { m.hidden = false; m.textContent = `Profit per item: ${money(pr - c)} (${Math.round((pr - c) / pr * 100)}%)`; } else m.hidden = true;
        $('#pf-tot').innerHTML = pr ? `<b>${money(pr)}</b><span>profit ${money(pr - c)} each</span>` : '';
      };
      ['#pf-cost', '#pf-price'].forEach(s => $(s).addEventListener('input', upd));
      upd();
      $('#pf-cats').addEventListener('click', async e => {
        const b = e.target.closest('.chip');
        if (!b) return;
        e.preventDefault();
        if (b.dataset.c === '__new') {
          const inp = document.createElement('input');
          inp.className = 'input'; inp.placeholder = 'New category, then press return';
          inp.style.marginTop = '8px';
          b.parentElement.after(inp); b.remove(); inp.focus();
          const add = () => {
            const name = inp.value.trim();
            inp.remove();
            const wrap = $('#pf-cats');
            if (name) {
              if (!S.settings.categories.includes(name)) { S.settings.categories.push(name); save(); }
              category = name;
              if (!$$('.chip', wrap).some(x => x.dataset.c === name)) {
                const nb = document.createElement('button');
                nb.className = 'chip'; nb.dataset.c = name; nb.textContent = name;
                wrap.appendChild(nb);
              }
            }
            const again = document.createElement('button');
            again.className = 'chip'; again.dataset.c = '__new'; again.textContent = '+ New';
            wrap.appendChild(again);
            $$('#pf-cats .chip').forEach(x => x.classList.toggle('on', x.dataset.c === category));
          };
          inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
          inp.addEventListener('blur', add, { once: true });
          return;
        } else category = category === b.dataset.c ? '' : b.dataset.c;
        $$('#pf-cats .chip').forEach(x => x.classList.toggle('on', x.dataset.c === category));
      });
      $('#pp-file').addEventListener('change', async e => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          photo = await resizeImage(file, 600);
          $('#pp-thumb').innerHTML = `<img class="thumb" src="${photo}" alt="">`;
        } catch (err) { toast('Could not read that photo'); }
      });
      const rm = $('#pp-remove');
      if (rm) rm.onclick = e => { e.preventDefault(); photo = ''; $('#pp-thumb').innerHTML = '<div class="thumb">📷</div>'; rm.remove(); };
      $('#pf-save').onclick = () => {
        const name = $('#pf-name').value.trim();
        if (!name) { toast('Give the product a name'); $('#pf-name').focus(); return; }
        const data = {
          name, category, cost: num($('#pf-cost').value), price: num($('#pf-price').value),
          stock: Math.round(num($('#pf-stock').value)), lowStock: $('#pf-low').value.trim() === '' ? '' : int($('#pf-low').value),
          photo, notes: $('#pf-notes').value.trim(), source: $('#pf-source').value.trim(),
        };
        let target = p;
        if (p) {
          if (data.stock !== p.stock) S.restocks.push({ id: uid(), productId: p.id, qty: data.stock - p.stock, unitCost: 0, date: todayStr(), note: 'Edited', type: 'adjust', newStock: data.stock });
          Object.assign(p, data);
        } else {
          target = { id: uid(), archived: false, createdAt: new Date().toISOString(), ...data };
          S.products.push(target);
          if (data.stock > 0) S.restocks.push({ id: uid(), productId: target.id, qty: data.stock, unitCost: data.cost, date: todayStr(), note: 'Starting stock', type: 'restock' });
        }
        save();
        toast(p ? 'Saved ✓' : `${name} added ✓`);
        go(`#/product/${target.id}`, true);
      };
    },
  };
}

function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

/* =========================================================
   CUSTOMERS
   ========================================================= */
let custQuery = '', custSort = 'recent';
views.customers = () => ({
  title: 'Customers', back: '#/more', tab: 'more',
  action: `<button class="top-action" data-action="edit-customer">+ Add</button>`,
  html: `<div class="search">${ICON.search}<input class="input" id="cq" type="search" placeholder="Search name, phone, @username" value="${esc(custQuery)}"></div>
    <div class="segment" id="csort">${[['recent', 'Recent'], ['top', 'Top buyers'], ['az', 'A–Z']].map(([k, l]) => `<button data-s="${k}" class="${custSort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="clist"></div>`,
  mount() {
    $('#cq').addEventListener('input', e => { custQuery = e.target.value; renderCustList(); });
    $$('#csort button').forEach(b => b.onclick = () => { custSort = b.dataset.s; $$('#csort button').forEach(x => x.classList.toggle('on', x === b)); renderCustList(); });
    renderCustList();
  },
});
function renderCustList() {
  const q = custQuery.trim().toLowerCase();
  let cs = S.customers.map(c => ({ c, s: customerStats(c.id) }));
  if (q) cs = cs.filter(({ c }) => [c.name, c.phone, c.tiktok, c.telegram, c.location].join(' ').toLowerCase().includes(q));
  cs.sort((a, b) => custSort === 'top' ? b.s.spent - a.s.spent : custSort === 'az' ? a.c.name.localeCompare(b.c.name) : String(b.s.last || b.c.createdAt).localeCompare(String(a.s.last || a.c.createdAt)));
  $('#clist').innerHTML = !S.customers.length ? emptyState('🫶', 'No customers yet', 'Customers are saved automatically when you record an order.')
    : !cs.length ? emptyState('🔍', 'No matches', '')
      : `<div class="list">${cs.map(({ c, s }) => `<a class="item" href="#/customer/${c.id}"><div class="thumb sm">${esc(initials(c.name))}</div>
        <div class="grow"><div class="title ellipsis">${esc(c.name)}</div><div class="sub ellipsis">${esc(c.phone || 'No phone')} · ${s.count} order${s.count === 1 ? '' : 's'}</div></div>
        <b class="nowrap small">${money(s.spent)}</b></a>`).join('')}</div>`;
}

views.customer = id => {
  const c = cust(id);
  if (!c) { go('#/customers', true); return null; }
  const s = customerStats(c.id);
  const os = S.orders.filter(o => o.customerId === c.id).sort((a, b) => byDelivery(b, a));
  const tg = cleanHandle(c.telegram), tk = cleanHandle(c.tiktok);
  const fav = {};
  os.filter(o => o.status !== 'cancelled').forEach(o => o.items.forEach(i => { fav[i.name] = (fav[i.name] || 0) + i.qty; }));
  const favs = Object.entries(fav).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
  const html = `
    <div class="detail-head"><div class="thumb" style="margin:0 auto 8px;width:64px;height:64px;border-radius:50%;font-size:24px">${esc(initials(c.name))}</div>
      <div class="serif" style="font-size:24px;font-weight:700">${esc(c.name)}</div>
      <div class="muted small">${esc(c.phone || 'No phone')}${c.location ? ' · 📍 ' + esc(c.location) : ''}</div></div>
    <div class="actions-grid">
      ${c.phone ? `<a href="${telHref(c.phone)}">${ICON.phone}Call</a>` : `<button disabled style="opacity:.4">${ICON.phone}Call</button>`}
      ${tg ? `<a href="https://t.me/${encodeURIComponent(tg)}" target="_blank" rel="noopener">${ICON.send}Telegram</a>` : `<button disabled style="opacity:.4">${ICON.send}Telegram</button>`}
      ${tk ? `<a href="https://www.tiktok.com/@${encodeURIComponent(tk)}" target="_blank" rel="noopener">${ICON.tiktok}TikTok</a>` : `<button disabled style="opacity:.4">${ICON.tiktok}TikTok</button>`}
      <button data-action="edit-customer" data-id="${c.id}">${ICON.edit}Edit</button>
    </div>
    <div class="stats">
      <div class="stat"><div class="v">${s.count}</div><div class="k">Orders</div></div>
      <div class="stat"><div class="v">${money(s.spent)}</div><div class="k">Total spent</div></div>
    </div>
    ${favs.length ? `<div class="card small"><span class="muted">Usually buys:</span> ${esc(favs.join(', '))}</div>` : ''}
    ${c.notes ? `<div class="card small" style="white-space:pre-wrap">${esc(c.notes)}</div>` : ''}
    <a class="btn primary block" href="#/new-order/${c.id}">${ICON.plus} New order for ${esc(c.name.split(' ')[0])}</a>
    <div class="section-title"><h2>Order history</h2></div>
    ${os.length ? `<div class="list">${os.map(orderCard).join('')}</div>` : '<div class="card empty-mini">No orders yet</div>'}
    ${!os.length ? `<button class="btn danger block" style="margin-top:16px" data-action="delete-customer" data-id="${c.id}">${ICON.trash} Delete customer</button>` : ''}`;
  return { title: c.name, back: '#/customers', tab: 'more', html };
};
actions['edit-customer'] = d => {
  const c = d.id ? cust(d.id) : { name: '', phone: '', tiktok: '', telegram: '', location: '', notes: '' };
  openSheet(`<h3>${d.id ? 'Edit customer' : 'New customer'}</h3>
    <div class="field"><label>Name</label><input class="input" id="c-name" value="${esc(c.name)}"></div>
    <div class="field"><label>Phone</label><input class="input" id="c-phone" type="tel" value="${esc(c.phone)}"></div>
    <div class="two"><div class="field"><label>TikTok @</label><input class="input" id="c-tk" autocapitalize="off" value="${esc(c.tiktok)}"></div>
    <div class="field"><label>Telegram @</label><input class="input" id="c-tg" autocapitalize="off" value="${esc(c.telegram)}"></div></div>
    <div class="field"><label>Usual delivery place</label><input class="input" id="c-loc" list="zones-dl" value="${esc(c.location)}"><datalist id="zones-dl">${S.settings.zones.map(z => `<option value="${esc(z.name)}">`).join('')}</datalist></div>
    <div class="field"><label>Notes</label><textarea class="input" id="c-notes" placeholder="Likes pink, always orders on weekends…">${esc(c.notes)}</textarea></div>
    <button class="btn primary block" id="c-ok">Save</button>`, sh => {
    $('#c-ok', sh).onclick = () => {
      const name = $('#c-name', sh).value.trim();
      if (!name) { toast('Name is required'); return; }
      const data = { name, phone: $('#c-phone', sh).value.trim(), tiktok: cleanHandle($('#c-tk', sh).value), telegram: cleanHandle($('#c-tg', sh).value), location: $('#c-loc', sh).value.trim(), notes: $('#c-notes', sh).value.trim() };
      if (d.id) {
        Object.assign(c, data);
        S.orders.filter(o => o.customerId === c.id && !isDone(o)).forEach(o => { o.customerName = c.name; o.phone = c.phone; });
        save(); closeSheet(); rerender();
      } else {
        const n = { id: uid(), createdAt: new Date().toISOString(), ...data };
        S.customers.push(n); save(); closeSheet(); go(`#/customer/${n.id}`);
      }
    };
  });
};
actions['delete-customer'] = async d => {
  const c = cust(d.id);
  if (!(await confirmBox(`Delete ${c.name}?`, '', 'Delete', true))) return;
  S.customers = S.customers.filter(x => x !== c); save(); go('#/customers', true);
};

/* =========================================================
   REPORTS
   ========================================================= */
let repPeriod = 'month', repFrom = '', repTo = '';
function periodRange(key) {
  const t = todayStr(), d = parseDate(t);
  const y = d.getFullYear(), m = d.getMonth();
  switch (key) {
    case 'today': return [t, t];
    case 'week': { const dow = (d.getDay() + 6) % 7; const s = addDays(t, -dow); return [s, addDays(s, 6)]; }
    case 'month': return [dateStr(new Date(y, m, 1)), dateStr(new Date(y, m + 1, 0))];
    case 'lastmonth': return [dateStr(new Date(y, m - 1, 1)), dateStr(new Date(y, m, 0))];
    case 'year': return [`${y}-01-01`, `${y}-12-31`];
    case 'custom': return [repFrom || t, repTo || t];
    default: return ['0000-01-01', '9999-12-31'];
  }
}
views.reports = () => {
  const periods = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom']];
  const [from, to] = periodRange(repPeriod);
  const inR = s => s >= from && s <= to;
  const del = S.orders.filter(o => o.status === 'delivered' && inR(orderDay(o)));
  const open = S.orders.filter(o => o.status === 'pending' && inR(orderDay(o)));
  const cancelled = S.orders.filter(o => o.status === 'cancelled' && inR(orderDay(o)));
  const cs = del.map(calc);
  const revenue = sum(cs, c => c.total), cost = sum(cs, c => c.cost), profit = sum(cs, c => c.profit),
    fees = sum(cs, c => c.fee), discounts = sum(cs, c => c.discount), units = sum(cs, c => c.units);
  const exps = S.expenses.filter(x => inR(x.date));
  const expTotal = sum(exps, x => num(x.amount));
  const restockSpend = sum(S.restocks.filter(r => r.type !== 'adjust' && inR(r.date)), r => r.qty * r.unitCost);
  const unpaid = del.filter(o => !o.paid);

  // daily / monthly series
  let series = [];
  const realFrom = repPeriod === 'all' ? (S.orders.map(orderDay).sort()[0] || todayStr()) : from;
  const realTo = repPeriod === 'all' ? todayStr() : to;
  const days = Math.round((parseDate(realTo) - parseDate(realFrom)) / 864e5) + 1;
  if (days <= 45) {
    for (let i = 0; i < days; i++) { const ds = addDays(realFrom, i); series.push([ds, sum(del.filter(o => orderDay(o) === ds), o => calc(o).total)]); }
  } else {
    const map = new Map();
    let cur = parseDate(realFrom); cur.setDate(1);
    const end = parseDate(realTo);
    while (cur <= end) { map.set(dateStr(cur).slice(0, 7), 0); cur.setMonth(cur.getMonth() + 1); }
    del.forEach(o => { const k = orderDay(o).slice(0, 7); if (map.has(k)) map.set(k, map.get(k) + calc(o).total); });
    series = [...map];
  }
  const maxV = Math.max(1, ...series.map(s => s[1]));
  const labelOf = k => k.length === 7 ? MONTHS[+k.slice(5) - 1] : String(+k.slice(8));

  // breakdowns
  const best = {};
  del.forEach(o => {
    const c = calc(o); const ratio = c.subtotal ? (c.subtotal - c.discount) / c.subtotal : 1;
    o.items.forEach(i => {
      const b = best[i.productId] || (best[i.productId] = { name: i.name, units: 0, revenue: 0, profit: 0, cat: prod(i.productId)?.category || 'Other' });
      b.units += i.qty; b.revenue += i.price * i.qty * ratio; b.profit += (i.price * ratio - i.cost) * i.qty;
    });
  });
  const bestList = Object.values(best).sort((a, b) => b.units - a.units || b.revenue - a.revenue);
  const group = (fn) => { const m = {}; del.forEach(o => { const k = fn(o) || 'Other'; m[k] = m[k] || { n: 0, v: 0 }; m[k].n++; m[k].v += calc(o).total; }); return Object.entries(m).sort((a, b) => b[1].v - a[1].v); };
  const byChannel = group(o => o.channel);
  const byPlace = group(o => o.deliveryType === 'yango' ? 'Yango' : o.deliveryType === 'pickup' ? 'Pickup' : o.location);
  const byPay = group(o => o.paid ? o.paymentMethod : 'Unpaid');
  const byCat = {};
  bestList.forEach(b => { byCat[b.cat] = byCat[b.cat] || { n: 0, v: 0 }; byCat[b.cat].n += b.units; byCat[b.cat].v += b.revenue; });
  const catList = Object.entries(byCat).sort((a, b) => b[1].v - a[1].v);

  const bars = (rows, unit) => rows.length ? `<div class="card">${rows.map(([k, x]) => {
    const max = Math.max(...rows.map(r => r[1].v)) || 1;
    return `<div style="margin-bottom:10px"><div class="row"><span class="grow ellipsis">${esc(k)}</span><span class="small muted">${plural(x.n, unit)}</span><b class="small">${money(x.v)}</b></div><div class="hbar"><i style="width:${Math.max(2, x.v / max * 100)}%"></i></div></div>`;
  }).join('')}</div>` : '<div class="card empty-mini">No data</div>';

  const html = `
    <div class="chips scroll" id="rper">${periods.map(([k, l]) => `<button class="chip ${repPeriod === k ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}</div>
    ${repPeriod === 'custom' ? `<div class="two"><div class="field"><label>From</label><input class="input" type="date" id="r-from" value="${from}"></div><div class="field"><label>To</label><input class="input" type="date" id="r-to" value="${to}"></div></div>` : ''}
    <div class="hero">
      <div class="label">Sales · ${plural(del.length, 'order')} done${repPeriod !== 'all' ? ` · ${niceDate(from, false)}${from !== to ? ' – ' + niceDate(to, false) : ''}` : ''}</div>
      <div class="big">${money(revenue)}</div>
      <div class="split">
        <div><b>${money(cost, false)}</b><span>→ savings</span></div>
        <div><b>${money(profit, false)}</b><span>→ spending</span></div>
        <div><b>${units}</b><span>items sold</span></div>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><div class="v">${money(profit - expTotal)}</div><div class="k">Net profit (after ${money(expTotal)} expenses)</div></div>
      <div class="stat"><div class="v">${money(del.length ? revenue / del.length : 0)}</div><div class="k">Average order</div></div>
      <div class="stat"><div class="v">${money(fees)}</div><div class="k">Delivery fees earned</div></div>
      <div class="stat"><div class="v">${revenue ? Math.round(profit / revenue * 100) : 0}%</div><div class="k">Profit margin</div></div>
      <div class="stat"><div class="v">${money(restockSpend)}</div><div class="k">Spent on stock (restocks)</div></div>
      <div class="stat"><div class="v">${money(discounts)}</div><div class="k">Discounts given</div></div>
    </div>
    ${open.length ? `<div class="note info">⏳ ${open.length} open order${open.length > 1 ? 's' : ''} in this period worth ${money(sum(open, o => calc(o).total))} (not counted yet).</div>` : ''}
    ${unpaid.length ? `<div class="note">💸 ${unpaid.length} delivered but unpaid: ${money(sum(unpaid, o => calc(o).total))}</div>` : ''}
    ${cancelled.length ? `<div class="small muted" style="margin:4px 2px">${cancelled.length} cancelled order${cancelled.length > 1 ? 's' : ''} not counted.</div>` : ''}

    <div class="section-title"><h2>Sales over time</h2></div>
    <div class="card">
      <div class="bars">${series.map(([k, v]) => `<div class="b ${v ? '' : 'zero'}" style="height:${v ? Math.max(4, v / maxV * 100) : 2}%" title="${esc(k)}: ${money(v)}"></div>`).join('')}</div>
      <div class="bars-x"><span>${series.length ? labelOf(series[0][0]) : ''}</span><span>${series.length > 2 ? labelOf(series[Math.floor(series.length / 2)][0]) : ''}</span><span>${series.length > 1 ? labelOf(series[series.length - 1][0]) : ''}</span></div>
      <div class="small muted" style="margin-top:6px">Best ${series.length && series[0][0].length === 7 ? 'month' : 'day'}: ${(() => { const b = [...series].sort((a, b) => b[1] - a[1])[0]; return b && b[1] ? `${b[0].length === 7 ? MONTHS[+b[0].slice(5) - 1] + ' ' + b[0].slice(0, 4) : niceDate(b[0])} · ${money(b[1])}` : '—'; })()}</div>
    </div>

    <div class="section-title"><h2>Best sellers</h2></div>
    ${bestList.length ? `<div class="list">${bestList.slice(0, 10).map((b, i) => `<div class="item"><div class="thumb sm">${i + 1}</div><div class="grow"><div class="title ellipsis">${esc(b.name)}</div><div class="sub">${b.units} sold · profit ${money(b.profit)}</div></div><b class="small nowrap">${money(b.revenue)}</b></div>`).join('')}</div>` : '<div class="card empty-mini">No sales in this period</div>'}

    <div class="section-title"><h2>By category</h2></div>${bars(catList, 'item')}
    <div class="section-title"><h2>Where orders come from</h2></div>${bars(byChannel, 'order')}
    <div class="section-title"><h2>Delivery places</h2></div>${bars(byPlace, 'order')}
    <div class="section-title"><h2>Payment methods</h2></div>${bars(byPay, 'order')}

    <button class="btn block" style="margin-top:16px" data-action="export-orders" data-from="${from}" data-to="${to}">${ICON.save} Export these orders (CSV for Excel)</button>`;

  return {
    title: 'Reports', back: '#/more', tab: 'more', html,
    mount() {
      $$('#rper .chip').forEach(b => b.onclick = () => { repPeriod = b.dataset.p; route(); });
      const f = $('#r-from'), t = $('#r-to');
      if (f) { f.onchange = () => { repFrom = f.value; route(); }; t.onchange = () => { repTo = t.value; route(); }; }
    },
  };
};

/* =========================================================
   EXPENSES
   ========================================================= */
let expMonth = todayStr().slice(0, 7);
views.expenses = () => {
  const list = S.expenses.filter(x => x.date.slice(0, 7) === expMonth).sort((a, b) => b.date.localeCompare(a.date));
  const tot = sum(list, x => num(x.amount));
  const byCat = {};
  list.forEach(x => { byCat[x.category] = (byCat[x.category] || 0) + num(x.amount); });
  const [y, m] = expMonth.split('-').map(Number);
  const html = `
    <div class="row" style="margin-bottom:12px">
      <button class="icon-btn" data-action="exp-month" data-d="-1">${ICON.back}</button>
      <div class="grow" style="text-align:center;font-weight:700">${MONTHS[m - 1]} ${y}</div>
      <button class="icon-btn" data-action="exp-month" data-d="1" style="transform:scaleX(-1)">${ICON.back}</button>
    </div>
    <div class="hero"><div class="label">Expenses this month</div><div class="big">${money(tot)}</div>
      <div class="small" style="opacity:.85">Packaging, transport, ads… anything that isn't the product itself. These come out of your profit.</div></div>
    ${Object.keys(byCat).length ? `<div class="chips" style="margin-bottom:12px">${Object.entries(byCat).map(([k, v]) => `<span class="pill">${esc(k)} · ${money(v)}</span>`).join('')}</div>` : ''}
    ${list.length ? `<div class="list">${list.map(x => `<button class="item" data-action="edit-expense" data-id="${x.id}"><div class="grow"><div class="title">${esc(x.category)}</div><div class="sub">${niceDate(x.date)}${x.note ? ' · ' + esc(x.note) : ''}</div></div><b>${money(x.amount)}</b></button>`).join('')}</div>`
      : emptyState('🧾', 'No expenses this month', 'Track packaging, bags, transport, ads and more.')}`;
  return { title: 'Expenses', back: '#/more', tab: 'more', html, action: `<button class="top-action" data-action="edit-expense">+ Add</button>` };
};
actions['exp-month'] = d => {
  const [y, m] = expMonth.split('-').map(Number);
  expMonth = dateStr(new Date(y, m - 1 + +d.d, 1)).slice(0, 7);
  route();
};
actions['edit-expense'] = d => {
  const x = d.id ? S.expenses.find(e => e.id === d.id) : { date: todayStr(), category: S.settings.expenseCategories[0], amount: '', note: '' };
  let cat = x.category;
  openSheet(`<h3>${d.id ? 'Edit expense' : 'New expense'}</h3>
    <div class="field"><label>Amount</label><div class="input-group"><input class="input" id="x-amt" inputmode="decimal" value="${esc(x.amount)}" placeholder="0"><span class="suffix">${esc(S.settings.currency)}</span></div></div>
    <div class="label">Category</div>
    <div class="chips" id="x-cats" style="margin-bottom:12px">${S.settings.expenseCategories.map(c => `<button class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="field"><label>Date</label><input class="input" type="date" id="x-date" value="${esc(x.date)}"></div>
    <div class="field"><label>Note</label><input class="input" id="x-note" value="${esc(x.note)}" placeholder="e.g. 50 gift bags"></div>
    <button class="btn primary block" id="x-ok">Save</button>
    ${d.id ? '<button class="btn danger block" style="margin-top:8px" id="x-del">Delete</button>' : ''}`, sh => {
    $$('#x-cats .chip', sh).forEach(b => b.onclick = () => { cat = b.dataset.c; $$('#x-cats .chip', sh).forEach(z => z.classList.toggle('on', z === b)); });
    setTimeout(() => $('#x-amt', sh).focus(), 250);
    $('#x-ok', sh).onclick = () => {
      const amount = num($('#x-amt', sh).value);
      if (!amount) { toast('Enter an amount'); return; }
      const data = { amount, category: cat, date: $('#x-date', sh).value || todayStr(), note: $('#x-note', sh).value.trim() };
      if (d.id) Object.assign(x, data); else S.expenses.push({ id: uid(), ...data });
      expMonth = data.date.slice(0, 7);
      save(); closeSheet(); rerender();
    };
    const del = $('#x-del', sh);
    if (del) del.onclick = () => { S.expenses = S.expenses.filter(e => e !== x); save(); closeSheet(); rerender(); };
  });
};

/* =========================================================
   MORE
   ========================================================= */
views.more = () => {
  const item = (href, icon, title, sub) => `<a class="item" href="${href}">${icon}<div class="grow"><div class="title">${title}</div><div class="sub">${sub}</div></div>${ICON.chev}</a>`;
  const html = `
    <div class="list menu">
      ${item('#/customers', ICON.users, 'Customers', `${S.customers.length} saved · contacts & order history`)}
      ${item('#/reports', ICON.chart, 'Reports', 'Sales, profit, best sellers, savings vs spending')}
      ${item('#/expenses', ICON.wallet, 'Expenses', 'Packaging, transport, ads…')}
      ${item('#/products/low', ICON.box, 'Restock list', 'Low and out of stock products')}
    </div>
    <div class="list menu">
      <button class="item" data-action="copy-delivery">${ICON.truck}<div class="grow"><div class="title">Copy delivery info</div><div class="sub">Ready to paste in TikTok / Telegram</div></div>${ICON.copy}</button>
      ${item('#/account', '<span style="font-size:20px;width:22px;text-align:center">☁️</span>', 'Cloud database', Sync.user() ? esc(Sync.user().email) + ' · ' + esc(Sync.status().text) : 'Back up & sync your shop')}
      ${item('#/settings', ICON.gear, 'Settings & backup', 'Delivery places, payment methods, export')}
      ${item('#/install', ICON.phoneApp, 'Install on iPhone', 'Put Oddly Curated on your home screen')}
    </div>
    <p class="small muted" style="text-align:center;margin-top:20px">${esc(S.settings.businessName)} · v${APP_VERSION}<br>${Sync.user() ? 'Saved on this phone and in your cloud database.' : 'Your data is stored only on this device.'}</p>`;
  return { title: 'More', html };
};

views.install = () => ({
  title: 'Install on iPhone', back: '#/more', tab: 'more',
  html: `<div class="card"><ol class="steps" style="padding-left:20px;margin:0">
      <li>Open this page in <b>Safari</b> on your iPhone.</li>
      <li>Tap the <b>Share</b> button (the square with an arrow ↑).</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
      <li>Tap <b>Add</b>. The Oddly Curated icon appears on your home screen.</li>
      <li>Always open the app from that icon. It works offline too.</li>
    </ol></div>
    <div class="note info">💾 Your orders and products are saved on your phone only. Once a week, go to <b>More → Settings & backup → Save backup</b> and keep the file in Files, iCloud Drive or your Telegram “Saved Messages”. If you change phones, use <b>Restore backup</b>.</div>`,
});

/* =========================================================
   SETTINGS & BACKUP
   ========================================================= */
views.settings = () => {
  const st = S.settings;
  const u = Sync.user();
  const html = `
    <div class="section-title"><h2>Cloud database</h2></div>
    <a class="list" href="#/account" style="display:block;text-decoration:none"><div class="item">
      <div style="font-size:24px">☁️</div>
      <div class="grow"><div class="title">${u ? esc(u.email) : Sync.configured() ? 'Not signed in' : 'Not set up yet'}</div><div class="sub">${u ? 'Backed up & synced across your devices' : Sync.configured() ? 'Sign in to back up & sync' : 'Set up a free online database'}</div></div>
      ${syncChip()}</div></a>
    <div class="section-title"><h2>Appearance</h2></div>
    <div class="segment" id="s-theme">${[['system', 'Match phone'], ['light', '☀️ Light'], ['dark', '🌙 Dark']].map(([k, l]) => `<button data-t="${k}" class="${themePref() === k ? 'on' : ''}">${l}</button>`).join('')}</div>

    <div class="section-title"><h2>Business</h2></div>
    <div class="card">
      <div class="field"><label>Business name</label><input class="input" id="s-name" value="${esc(st.businessName)}"></div>
      <div class="two">
        <div class="field"><label>Currency</label><input class="input" id="s-cur" value="${esc(st.currency)}"></div>
        <div class="field"><label>Low-stock alert at</label><input class="input" id="s-low" inputmode="numeric" value="${esc(st.defaultLowStock)}"></div>
      </div>
    </div>

    <div class="section-title"><h2>Delivery places & fees</h2><button class="link" data-action="add-zone">+ Add place</button></div>
    <div class="list" id="s-zones">${st.zones.map(z => `<div class="item" data-zid="${z.id}">
      <input class="input grow" data-zf="name" value="${esc(z.name)}" style="padding:8px 10px">
      <div class="input-group" style="width:110px;flex:none"><input class="input" data-zf="fee" inputmode="decimal" value="${esc(z.fee)}" style="padding:8px"><span class="suffix" style="padding:0 6px">${esc(st.currency)}</span></div>
      <button class="icon-btn" data-action="del-zone" data-id="${z.id}" aria-label="Remove" style="box-shadow:none;background:none;color:var(--danger)">${ICON.x}</button>
    </div>`).join('')}</div>

    <div class="section-title"><h2>Delivery info message</h2><button class="link" data-action="rebuild-msg">Rebuild from places</button></div>
    <textarea class="input" id="s-msg" style="min-height:260px;font-size:14px">${esc(st.deliveryMessage)}</textarea>
    <button class="btn block" style="margin-top:8px" data-action="copy-delivery">${ICON.copy} Copy message</button>

    <div class="section-title"><h2>Lists</h2></div>
    <div class="card">
      <div class="field"><label>Payment methods (comma separated)</label><input class="input" id="s-pay" value="${esc(st.paymentMethods.join(', '))}"></div>
      <div class="field"><label>Order channels</label><input class="input" id="s-ch" value="${esc(st.channels.join(', '))}"></div>
      <div class="field"><label>Product categories</label><input class="input" id="s-cat" value="${esc(st.categories.join(', '))}"></div>
      <div class="field" style="margin-bottom:0"><label>Expense categories</label><input class="input" id="s-ecat" value="${esc(st.expenseCategories.join(', '))}"></div>
    </div>

    <div class="section-title"><h2>Backup</h2></div>
    <div class="card">
      <div class="small muted" style="margin-bottom:10px">Last backup file: <b>${st.lastBackup ? esc(new Date(st.lastBackup).toLocaleString()) : 'never'}</b>. ${u ? 'Your cloud database already keeps everything safe. A backup file is an extra copy you keep yourself.' : 'Without the cloud, your data lives only on this phone, so save a backup every week.'}</div>
      <button class="btn primary block" data-action="backup">${ICON.save} Save backup file</button>
      <label class="btn block" style="margin-top:8px" for="s-restore">Restore from backup</label>
      <input type="file" id="s-restore" accept=".json,application/json" hidden>
    </div>
    <div class="section-title"><h2>Export for Excel</h2></div>
    <div class="btn-row three">
      <button class="btn" data-action="export-orders">Orders</button>
      <button class="btn" data-action="export-products">Products</button>
      <button class="btn" data-action="export-customers">Customers</button>
    </div>
    <div class="section-title"><h2>Danger zone</h2></div>
    <button class="btn danger block" data-action="wipe">${ICON.trash} Delete all data</button>
    <p class="small muted" style="text-align:center;margin-top:16px">Changes save automatically.</p>`;

  return {
    title: 'Settings', back: '#/more', tab: 'more', html,
    mount() {
      $$('#s-theme button').forEach(b => b.onclick = () => {
        setTheme(b.dataset.t);
        $$('#s-theme button').forEach(x => x.classList.toggle('on', x === b));
      });
      const bind = (sel, fn) => $(sel).addEventListener('change', e => { fn(e.target.value); save(); toast('Saved'); });
      bind('#s-name', v => { st.businessName = v.trim() || 'Oddly Curated'; });
      bind('#s-cur', v => { st.currency = v.trim() || 'ETB'; });
      bind('#s-low', v => { st.defaultLowStock = int(v); });
      bind('#s-msg', v => { st.deliveryMessage = v; });
      const list = v => v.split(',').map(s => s.trim()).filter(Boolean);
      bind('#s-pay', v => { st.paymentMethods = list(v).length ? list(v) : ['Cash']; });
      bind('#s-ch', v => { st.channels = list(v).length ? list(v) : ['TikTok']; });
      bind('#s-cat', v => { st.categories = list(v); });
      bind('#s-ecat', v => { st.expenseCategories = list(v).length ? list(v) : ['Other']; });
      $('#s-zones').addEventListener('change', e => {
        const row = e.target.closest('[data-zid]');
        if (!row || !e.target.dataset.zf) return;
        const z = zone(row.dataset.zid);
        if (e.target.dataset.zf === 'name') z.name = e.target.value.trim() || z.name; else z.fee = num(e.target.value);
        save(); toast('Saved — tap "Rebuild from places" to update the message');
      });
      $('#s-restore').addEventListener('change', async e => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          const st2 = data && data.app === 'oddly-curated' ? data.data : data;
          if (!st2 || !Array.isArray(st2.orders) || !Array.isArray(st2.products)) throw new Error('bad');
          if (!(await confirmBox('Restore this backup?', `It has ${st2.products.length} products and ${st2.orders.length} orders. Everything currently in the app${Sync.user() ? ' and in your cloud' : ''} will be replaced.`, 'Restore', true))) return;
          S = migrate(st2);
          delete S.__fresh;
          await persist();
          toast('Backup restored ✓');
          go('#/home');
        } catch (err) { toast('That file is not an Oddly Curated backup'); }
        e.target.value = '';
      });
    },
  };
};
actions['add-zone'] = () => {
  S.settings.zones.push({ id: uid(), name: 'New place', fee: 100 });
  save(); rerender();
  const rows = $$('#s-zones [data-zid]');
  const inp = rows.length && $('[data-zf=name]', rows[rows.length - 1]);
  if (inp) { inp.focus(); inp.select(); }
};
actions['del-zone'] = async d => {
  const z = zone(d.id);
  if (!(await confirmBox(`Remove ${z.name}?`, 'Past orders keep their delivery place.', 'Remove', true))) return;
  S.settings.zones = S.settings.zones.filter(x => x !== z); save(); rerender();
};
actions['rebuild-msg'] = () => {
  S.settings.deliveryMessage = buildDeliveryMessage(S.settings.zones, S.settings.currency);
  save(); rerender(); toast('Message rebuilt from your places');
};
actions['backup'] = async () => {
  const stamp = todayStr();
  const ok = await shareOrDownload(`oddly-curated-backup-${stamp}.json`, JSON.stringify({ app: 'oddly-curated', version: APP_VERSION, exportedAt: new Date().toISOString(), data: S }), 'application/json');
  if (ok) { S.settings.lastBackup = new Date().toISOString(); save(); toast('Backup saved ✓'); if (currentRoute === 'settings') rerender(); }
};
actions['export-orders'] = d => {
  const from = d.from || '0000', to = d.to || '9999';
  const rows = [['Order', 'Date', 'Time', 'Status', 'Paid', 'Payment method', 'Customer', 'Phone', 'Channel', 'Items', 'Units', 'Subtotal', 'Discount', 'Delivery', 'Delivery fee', 'Total', 'Product cost (savings)', 'Profit (spending)', 'Notes']];
  S.orders.filter(o => orderDay(o) >= from && orderDay(o) <= to).sort(byDelivery).forEach(o => {
    const c = calc(o);
    rows.push([orderNo(o), orderDay(o), o.deliveryTime, o.status, o.paid ? 'yes' : 'no', o.paid ? o.paymentMethod : '', o.customerName, o.phone, o.channel,
      o.items.map(i => `${i.name} x${i.qty}`).join('; '), c.units, c.subtotal, c.discount, deliveryLabel(o), c.fee, c.total, c.cost, c.profit, o.notes]);
  });
  shareOrDownload(`oddly-curated-orders-${todayStr()}.csv`, '﻿' + csv(rows), 'text/csv');
};
actions['export-products'] = () => {
  const rows = [['Name', 'Category', 'Cost', 'Price', 'Profit each', 'Stock', 'Stock value (cost)', 'Sold', 'Archived', 'Bought from', 'Notes']];
  S.products.forEach(p => rows.push([p.name, p.category, p.cost, p.price, num(p.price) - num(p.cost), p.stock, Math.max(0, p.stock) * num(p.cost), productSales(p.id).units, p.archived ? 'yes' : '', p.source, p.notes]));
  shareOrDownload(`oddly-curated-products-${todayStr()}.csv`, '﻿' + csv(rows), 'text/csv');
};
actions['export-customers'] = () => {
  const rows = [['Name', 'Phone', 'TikTok', 'Telegram', 'Usual place', 'Orders', 'Total spent', 'Notes']];
  S.customers.forEach(c => { const s = customerStats(c.id); rows.push([c.name, c.phone, c.tiktok, c.telegram, c.location, s.count, s.spent, c.notes]); });
  shareOrDownload(`oddly-curated-customers-${todayStr()}.csv`, '﻿' + csv(rows), 'text/csv');
};
actions['wipe'] = async () => {
  if (!(await confirmBox('Delete ALL data?', Sync.user() ? 'Every product, order, customer and expense will be erased from this phone AND from your cloud database. Save a backup first!' : 'Every product, order, customer and expense will be erased from this phone. Save a backup first!', 'Delete everything', true))) return;
  if (!(await confirmBox('Are you completely sure?', 'This cannot be undone.', 'Yes, delete', true))) return;
  S = defaultState(); await persist(); toast('All data deleted'); go('#/home');
};

/* =========================================================
   CLOUD: account & setup
   ========================================================= */
const FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}`;

function syncChip(st = Sync.status()) {
  return `<a class="sync-chip ${st.key}" data-sync-chip href="#/account">${st.icon} ${esc(st.text)}</a>`;
}

views.account = () => {
  const u = Sync.user();
  const st = Sync.status();
  let html;
  if (!Sync.configured()) {
    html = `<div class="card">
        <div class="serif" style="font-size:22px;font-weight:700;margin-bottom:6px">Put your shop in the cloud ☁️</div>
        <div class="muted" style="margin-bottom:12px">Connect a free Firebase database so every product, order and customer is backed up online and the same on all your devices. It still works offline: changes upload when you're back online.</div>
        <a class="btn primary block" href="#/cloud-setup">Set up the cloud database</a>
      </div>`;
  } else if (u) {
    const n = Sync.pending();
    html = `<div class="detail-head"><div style="font-size:44px">☁️</div>
        <div class="serif" style="font-size:22px;font-weight:700">${esc(u.email)}</div>
        <div style="margin-top:6px">${syncChip(st)}</div></div>
      <div class="card">
        <div class="kv"><span class="k">Products</span><span class="v">${S.products.length}</span></div>
        <div class="kv"><span class="k">Orders</span><span class="v">${S.orders.length}</span></div>
        <div class="kv"><span class="k">Customers</span><span class="v">${S.customers.length}</span></div>
        <div class="kv"><span class="k">Changes waiting to upload</span><span class="v">${n}</span></div>
      </div>
      <div class="note info">✅ Everything you do is saved on this phone first, then uploaded. Sign in with the same email on another phone or laptop to see the same shop.</div>
      <button class="btn block" data-action="sync-now">🔄 Sync now</button>
      <button class="btn danger block" style="margin-top:8px" data-action="sign-out">Sign out of this phone</button>
      <p class="small muted" style="text-align:center;margin-top:16px"><a class="link" href="#/cloud-setup">Cloud setup details</a></p>`;
  } else if (st.key === 'busy') {
    html = `<div class="empty"><div class="em">☁️</div><b>Connecting…</b></div>`;
  } else {
    const hasLocal = S.products.length + S.orders.length + S.customers.length > 0;
    html = `<div class="card">
        <div class="serif" style="font-size:22px;font-weight:700;margin-bottom:4px">Sign in</div>
        <div class="muted small" style="margin-bottom:12px">First time? Type your email and a password, then tap <b>Create account</b>.</div>
        <div class="field"><label>Email</label><input class="input" id="ac-email" type="email" autocomplete="username" autocapitalize="off" inputmode="email"></div>
        <div class="field"><label>Password</label><input class="input" id="ac-pass" type="password" autocomplete="current-password" placeholder="At least 6 characters"></div>
        <div class="note" id="ac-err" hidden></div>
        <div class="btn-row"><button class="btn" id="ac-up">Create account</button><button class="btn primary" id="ac-in">Sign in</button></div>
        <button class="link" id="ac-reset" style="display:block;margin:14px auto 0">Forgot password?</button>
      </div>
      ${hasLocal ? `<div class="note info">📦 The ${S.products.length} products and ${S.orders.length} orders already on this phone will be uploaded to your account when you sign in.</div>` : ''}
      ${st.key === 'error' ? `<div class="note">⚠️ ${esc(st.text)}</div>` : ''}
      <p class="small muted" style="text-align:center;margin-top:16px"><a class="link" href="#/cloud-setup">Cloud setup</a></p>`;
  }
  return {
    title: 'Cloud database', back: '#/more', tab: 'more', html,
    mount() {
      const inBtn = $('#ac-in');
      if (!inBtn) return;
      const err = msg => { const e = $('#ac-err'); e.hidden = !msg; e.textContent = msg || ''; };
      const go2 = async (fn, okMsg) => {
        const email = $('#ac-email').value.trim(), pass = $('#ac-pass').value;
        if (!email || !pass) { err('Type your email and password.'); return; }
        const B = Sync.backend();
        if (!B) { err('The cloud is still loading. Check your internet and try again.'); return; }
        $$('#ac-in, #ac-up').forEach(b => { b.disabled = true; });
        try { await B[fn](email, pass); toast(okMsg); go('#/home'); }
        catch (e) { err(authMessage(e)); }
        finally { $$('#ac-in, #ac-up').forEach(b => { b.disabled = false; }); }
      };
      inBtn.onclick = () => go2('signIn', 'Signed in ✓ Syncing your shop…');
      $('#ac-up').onclick = () => go2('signUp', 'Account created ✓ Uploading your shop…');
      $('#ac-reset').onclick = async () => {
        const email = $('#ac-email').value.trim();
        if (!email) { err('Type your email first, then tap Forgot password.'); return; }
        try { await Sync.backend().reset(email); err(''); toast('Password reset email sent'); }
        catch (e) { err(authMessage(e)); }
      };
    },
  };
};

actions['sync-now'] = async () => {
  toast('Syncing…');
  const ok = await Sync.waitForUpload(8000);
  toast(ok ? 'All synced ✓' : 'Still waiting for internet — changes are safe on this phone');
  if (currentRoute === 'account') rerender();
};
actions['sign-out'] = async () => {
  if (!(await confirmBox('Sign out of this phone?', 'Your shop stays safe in the cloud. This phone will be emptied until you sign in again.', 'Sign out', true))) return;
  const ok = await Sync.waitForUpload(6000);
  if (!ok && !(await confirmBox(`${Sync.pending()} changes haven't uploaded yet`, 'You seem to be offline. If you sign out now those changes will be lost.', 'Sign out anyway', true))) return;
  await Sync.signOutAndClear();
  toast('Signed out');
  go('#/account');
};

views['cloud-setup'] = () => {
  const cfg = Sync.getConfig();
  const html = `
    <div class="note info">This takes about 10 minutes, once. It's free: Firebase's free plan is far more than a small shop needs.</div>
    <div class="card"><ol class="steps" style="padding-left:20px;margin:0">
      <li>Go to <b>console.firebase.google.com</b> and sign in with a Google account.</li>
      <li>Tap <b>Create a project</b>, name it <b>oddly-curated</b>. You can turn off Google Analytics.</li>
      <li>In the project, tap the <b>&lt;/&gt; Web</b> icon to add a web app. Name it <b>Oddly Curated</b> (no Hosting needed). Copy the <b>firebaseConfig</b> it shows.</li>
      <li>Go to <b>Build → Authentication → Get started → Email/Password</b>, turn on the first switch, and save.</li>
      <li>Go to <b>Build → Firestore Database → Create database</b>. Choose a location (e.g. <b>eur3</b>), start in <b>production mode</b>.</li>
      <li>In Firestore, open the <b>Rules</b> tab, replace everything with the rules below, and tap <b>Publish</b>.</li>
      <li>Paste the firebaseConfig below and tap <b>Connect</b>. Then create your account.</li>
    </ol></div>
    <div class="section-title"><h2>Firestore rules</h2><button class="link" data-action="copy-rules">Copy</button></div>
    <pre class="card small" style="white-space:pre-wrap;overflow-x:auto;margin-top:0">${esc(FIRESTORE_RULES)}</pre>
    <div class="section-title"><h2>Your firebaseConfig</h2></div>
    ${window.OC_FIREBASE_CONFIG ? `<div class="note info">✅ Connected to project <b>${esc(window.OC_FIREBASE_CONFIG.projectId)}</b> (built into the app).</div>` : `
    <textarea class="input" id="cs-cfg" style="min-height:180px;font-size:13px;font-family:ui-monospace,Menlo,monospace" placeholder="const firebaseConfig = {&#10;  apiKey: &quot;…&quot;,&#10;  authDomain: &quot;…&quot;,&#10;  projectId: &quot;…&quot;,&#10;  …&#10;};">${cfg ? esc(JSON.stringify(cfg, null, 2)) : ''}</textarea>
    <div class="note" id="cs-err" hidden></div>
    <button class="btn primary block" style="margin-top:8px" id="cs-save">${cfg ? 'Update & reconnect' : 'Connect'}</button>`}`;
  return {
    title: 'Cloud setup', back: '#/account', tab: 'more', html,
    mount() {
      const b = $('#cs-save');
      if (!b) return;
      b.onclick = () => {
        const e = $('#cs-err');
        try {
          const c = Sync.parseConfig($('#cs-cfg').value);
          Sync.setConfig(c);
          toast('Connected ✓ Now sign in');
          setTimeout(() => { location.hash = '#/account'; location.reload(); }, 600);
        } catch (err) { e.hidden = false; e.textContent = 'That doesn\'t look like a firebaseConfig: ' + err.message; }
      };
    },
  };
};
actions['copy-rules'] = () => copyText(FIRESTORE_RULES, 'Rules copied — paste them in Firestore → Rules');

/* =========================================================
   Start
   ========================================================= */
window.addEventListener('hashchange', route);
(async function start() {
  await loadState();
  await Sync.load();
  if (S.__fresh) Sync.baseline();
  delete S.__fresh;
  if (!location.hash) location.replace('#/home');
  route();
  Sync.onRemoteChange(safeRerender);
  let lastKey = null, lastUser = null;
  Sync.onStatus(st => {
    $$('[data-sync-chip]').forEach(el => { el.outerHTML = syncChip(st); });
    const uNow = Sync.user() ? Sync.user().uid : null;
    const minor = k => k === 'ok' || k === 'busy' || k === 'offline';
    if ((uNow !== lastUser || (st.key !== lastKey && !(minor(st.key) && minor(lastKey)))) && /^(account|home|more|settings)$/.test(currentRoute) && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) {
      lastKey = st.key; lastUser = uNow; rerender();
      return;
    }
    lastKey = st.key; lastUser = uNow;
    if (st.key === 'ok' && pendingRender) safeRerender();
  });
  Sync.init(window.__OC_FAKE_BACKEND);
  if ('serviceWorker' in navigator && location.protocol === 'https:' && window.self === window.top) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      // Check for a new version whenever the app is opened again.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // When a new version takes over, reload once so you see it straight away.
    let reloaded = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      persist().finally(() => location.reload());
    });
  }
})();
