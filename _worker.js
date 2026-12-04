/*
 * 디어 마이 베이커리 — 예약 API (Cloudflare Pages · _worker.js)
 *
 * /api/* 요청만 이 파일이 처리하고, 나머지 페이지는 정적 파일 그대로 나갑니다(_routes.json).
 * 예약은 Cloudflare D1 데이터베이스에 저장합니다. Pages 프로젝트에 D1을 변수 이름 "DB"로 연결해야 동작합니다.
 * 테이블은 첫 요청 때 자동으로 만들어집니다.
 *
 * 예약·취소·입금 알림·홈페이지 문의가 들어오면 매장 메일로 알려 줍니다 (아래 '알림 메일' 참고).
 */

const TEL = '031-8073-8855';
const SESSION_COOKIE = 'dmb_admin';
const SESSION_DAYS = 7;
const PBKDF2_ITER = 20000;
const STATUSES = ['new', 'confirmed', 'done', 'cancelled'];
/* 주문 문의 폼의 '문의 종류' (order.html과 같아야 해요) */
const INQ_KINDS = ['딸기 케이크 예약', '에그타르트 박스', '답례품·단체 주문', '택배 문의', '기타 문의'];
const INQ_KEEP_DAYS = 90; // 문의는 받은 날부터 90일 보관 (개인정보처리방침과 같아야 해요)

/* 설정 묶음 번호. 기본값을 바꿔서 예전에 저장된 값을 손봐야 할 때 올립니다 (loadConfig 참고) */
const CONFIG_REV = 4;

/* 관리자 화면에서 바꾸기 전까지 쓰는 기본값 */
const DEFAULT_CONFIG = {
  enabled: true,
  title: '크리스마스 케이크 사전예약',
  reserveStart: '2026-12-02', // 포스터의 12월 7일보다 먼저, 홈페이지에서는 바로 예약을 받아요
  reserveEnd: '2026-12-20',
  pickupStart: '2026-12-18',
  pickupEnd: '2026-12-27',
  closedDates: [],
  timeStart: '10:00',
  timeEnd: '19:00',
  timeStep: 60,
  dailyLimit: 30,
  dateLimits: {},
  maxPerOrder: 3,
  leadDays: 1,
  cancelDays: 2,
  retentionDays: 30,
  products: [
    {
      id: 'strawberry-1',
      name: '통딸기 듬뿍 케이크',
      spec: '1호 · 지름 15cm',
      desc: '100% 동물성 생크림에 마스카포네 커스터드를 섞은 수제 크림, 그 안과 위에 통딸기를 가득 올렸어요.',
      price: 40000, // 2026.12.04 크리스마스 사전예약 기간 가격 (평소 42,000원)
      image: '/images/xmas/cake-top.jpg',
      active: true,
    },
  ],
  payMode: 'transfer', // 'transfer' 계좌이체로 미리 입금 · 'onsite' 픽업할 때 매장 결제
  bankInfo: '신한은행 110-527-802731 이승준(디어마이베이커리)', // 손님에게 보여 줄 입금 계좌 (관리자 화면 설정에서 바꿀 수 있어요)
  payHours: 24, // 예약 뒤 몇 시간 안에 입금해야 하는지
  payNote: '결제는 픽업할 때 매장에서 해 주세요. 카드, 카카오페이, 제로페이, 경기지역화폐를 쓸 수 있어요.',
  notice: '',
};

/* ---------- 공통 도구 ---------- */
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
const fail = (code, message, status = 400, extra = {}) => json({ ok: false, code, message, ...extra }, status);

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => new Uint8Array((s.match(/.{2}/g) || []).map((h) => parseInt(h, 16)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const safeEq = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};
async function pbkdf2(password, saltHex, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations }, key, 256);
  return hex(bits);
}

/* 날짜는 모두 한국 시간(KST) 기준의 YYYY-MM-DD 문자열로 다룹니다 */
const kstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const addDays = (d, n) => {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const dateRange = (from, to) => {
  const out = [];
  for (let d = from; d <= to && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
};
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const timeSlots = (cfg) => {
  const out = [];
  for (let m = toMin(cfg.timeStart); m <= toMin(cfg.timeEnd) && out.length < 100; m += cfg.timeStep) out.push(fromMin(m));
  return out;
};

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '');
const int = (v, min, max, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
const normPhone = (v) => String(v || '').replace(/\D/g, '').slice(0, 11);
const validPhone = (p) => /^0\d{8,10}$/.test(p);
const normName = (v) => str(v, 20).replace(/\s+/g, ' ');
const nameKey = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();

/* ---------- 설정 ---------- */
function normalizeConfig(input) {
  const d = DEFAULT_CONFIG;
  const c = input && typeof input === 'object' ? input : {};
  const out = {};
  out.enabled = c.enabled === undefined ? d.enabled : !!c.enabled;
  out.title = str(c.title, 60) || d.title;
  for (const k of ['reserveStart', 'reserveEnd', 'pickupStart', 'pickupEnd']) out[k] = isDate(c[k]) ? c[k] : d[k];
  if (out.reserveEnd < out.reserveStart) out.reserveEnd = out.reserveStart;
  if (out.pickupEnd < out.pickupStart) out.pickupEnd = out.pickupStart;
  if (out.pickupEnd > addDays(out.pickupStart, 60)) out.pickupEnd = addDays(out.pickupStart, 60);
  out.closedDates = Array.isArray(c.closedDates) ? [...new Set(c.closedDates.filter(isDate))].sort().slice(0, 62) : [];
  out.timeStart = isTime(c.timeStart) ? c.timeStart : d.timeStart;
  out.timeEnd = isTime(c.timeEnd) ? c.timeEnd : d.timeEnd;
  if (out.timeEnd < out.timeStart) out.timeEnd = out.timeStart;
  out.timeStep = [10, 15, 20, 30, 60, 120].includes(Number(c.timeStep)) ? Number(c.timeStep) : d.timeStep;
  out.dailyLimit = int(c.dailyLimit, 0, 999, d.dailyLimit);
  out.dateLimits = {};
  if (c.dateLimits && typeof c.dateLimits === 'object') {
    for (const [k, v] of Object.entries(c.dateLimits)) {
      if (isDate(k) && v !== '' && v !== null && Number.isFinite(Number(v))) out.dateLimits[k] = int(v, 0, 999, 0);
    }
  }
  out.maxPerOrder = int(c.maxPerOrder, 1, 20, d.maxPerOrder);
  out.leadDays = int(c.leadDays, 0, 14, d.leadDays);
  out.cancelDays = int(c.cancelDays, 0, 14, d.cancelDays);
  out.retentionDays = int(c.retentionDays, 7, 365, d.retentionDays);
  const products = Array.isArray(c.products) ? c.products : d.products;
  const seen = new Set();
  out.products = products
    .slice(0, 12)
    .map((p, i) => {
      let id = str(p && p.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '');
      if (!id || seen.has(id)) id = 'item-' + (i + 1) + '-' + randomHex(2);
      seen.add(id);
      const image = str(p && p.image, 200);
      return {
        id,
        name: str(p && p.name, 40),
        spec: str(p && p.spec, 60),
        desc: str(p && p.desc, 200),
        price: int(p && p.price, 0, 1000000, 0),
        image: isImageUrl(image) ? image : '',
        active: !(p && p.active === false),
      };
    })
    .filter((p) => p.name);
  if (!out.products.length) out.products = d.products.map((p) => ({ ...p }));
  out.bankInfo = c.bankInfo === undefined ? d.bankInfo : str(c.bankInfo, 120);
  const mode = c.payMode === undefined ? d.payMode : c.payMode;
  out.payMode = mode === 'transfer' && out.bankInfo ? 'transfer' : 'onsite';
  out.payHours = int(c.payHours, 1, 168, d.payHours);
  out.payNote = c.payNote === undefined ? d.payNote : str(c.payNote, 300);
  out.notice = str(c.notice, 300);
  out.rev = CONFIG_REV;
  return out;
}

async function getSetting(db, key) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
}
async function putSetting(db, key, value) {
  await db
    .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, JSON.stringify(value), Date.now())
    .run();
}
const loadConfig = async (db) => {
  const saved = db ? await getSetting(db, 'xmas_config') : null;
  const cfg = normalizeConfig(saved);
  /* 2026.12.02 예약을 12월 7일보다 먼저 받기로 했어요. 그 전에 저장된 설정에 예전 시작일(12월 7일)이 남아 있으면 새 시작일로 읽습니다.
     관리자 화면에서 설정을 다시 저장한 뒤에는 저장한 날짜를 그대로 따릅니다. */
  if (saved && !(Number(saved.rev) >= 2) && cfg.reserveStart === '2026-12-07') cfg.reserveStart = DEFAULT_CONFIG.reserveStart;
  /* 2026.12.02 케이크 이름을 '통딸기 듬뿍 케이크'로 바꿨어요. 그 전에 저장된 설정의 예전 이름도 새 이름으로 읽습니다. */
  if (saved && !(Number(saved.rev) >= 3)) cfg.products = cfg.products.map((p) => ({ ...p, name: renamed(p.name) }));
  /* 2026.12.04 크리스마스 사전예약 가격을 40,000원으로 내렸어요. 그 전에 저장된 42,000원도 40,000원으로 읽습니다. */
  if (saved && !(Number(saved.rev) >= 4)) cfg.products = cfg.products.map((p) => (p.id === 'strawberry-1' && p.price === 42000 ? { ...p, price: 40000 } : p));
  return cfg;
};

const phaseOf = (cfg, today) => {
  if (!cfg.enabled) return 'off';
  if (today < cfg.reserveStart) return 'before';
  if (today <= cfg.reserveEnd) return 'open';
  if (today <= cfg.pickupEnd) return 'pickup';
  return 'ended';
};
const limitFor = (cfg, date) => (Object.prototype.hasOwnProperty.call(cfg.dateLimits, date) ? cfg.dateLimits[date] : cfg.dailyLimit);

/* ---------- 데이터베이스 ---------- */
let schemaReady = null;
function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER)'),
        db.prepare(`CREATE TABLE IF NOT EXISTS reservations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          phone TEXT NOT NULL,
          pickup_date TEXT NOT NULL,
          pickup_time TEXT NOT NULL,
          items TEXT NOT NULL,
          qty INTEGER NOT NULL,
          amount INTEGER NOT NULL,
          memo TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'new',
          paid INTEGER NOT NULL DEFAULT 0,
          pay_claimed INTEGER NOT NULL DEFAULT 0,
          admin_note TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'web',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_reservations_date ON reservations (pickup_date)'),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_reservations_phone ON reservations (phone)'),
        db.prepare('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)'),
        db.prepare('CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)'),
        db.prepare(`CREATE TABLE IF NOT EXISTS inquiries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          phone TEXT NOT NULL,
          want_date TEXT NOT NULL DEFAULT '',
          want_time TEXT NOT NULL DEFAULT '',
          items TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'new',
          admin_note TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_inquiries_created ON inquiries (created_at)'),
        /* 방문 통계: 날짜별 숫자 모음과, 같은 방문자를 하루 한 번만 세기 위한 무작위 번호 */
        db.prepare('CREATE TABLE IF NOT EXISTS stats_daily (day TEXT NOT NULL, k TEXT NOT NULL, v INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, k))'),
        db.prepare('CREATE TABLE IF NOT EXISTS stats_uniq (day TEXT NOT NULL, tag TEXT NOT NULL, vid TEXT NOT NULL, PRIMARY KEY (day, tag, vid))'),
        /* 관리자 화면에서 올린 메뉴·케이크 사진 */
        db.prepare('CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)'),
      ])
      .catch((e) => {
        schemaReady = null;
        throw e;
      });
  }
  return schemaReady;
}

/* 같은 곳에서 너무 자주 요청하면 잠시 막습니다 */
async function hit(db, key, limit, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare('SELECT count, reset_at FROM rate WHERE key = ?').bind(key).first();
  if (!row || row.reset_at <= now) {
    await db
      .prepare('INSERT INTO rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at')
      .bind(key, now + windowSec)
      .run();
    return true;
  }
  if (row.count >= limit) return false;
  await db.prepare('UPDATE rate SET count = count + 1 WHERE key = ?').bind(key).run();
  return true;
}

async function reservedByDate(db) {
  const { results } = await db.prepare("SELECT pickup_date AS d, SUM(qty) AS q FROM reservations WHERE status != 'cancelled' GROUP BY pickup_date").all();
  const map = {};
  for (const r of results || []) map[r.d] = r.q;
  return map;
}

/* 예전 케이크 이름 → 새 이름 (이미 들어온 예약에도 새 이름으로 보여 줍니다) */
const RENAMED = { '생딸기 듬뿍 케이크': '통딸기 듬뿍 케이크' };
const renamed = (name) => RENAMED[name] || name;
const parseItems = (s) => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map((i) => (i && RENAMED[i.name] ? { ...i, name: RENAMED[i.name] } : i)) : [];
  } catch {
    return [];
  }
};
/* 입금했거나 입금했다고 알린 예약은 환불이 필요해서, 손님이 직접 취소하지 않고 매장에 연락하도록 해요 */
const canCancel = (row, cfg, today) => ['new', 'confirmed'].includes(row.status) && !row.paid && !row.pay_claimed && today <= addDays(row.pickup_date, -cfg.cancelDays);
const publicView = (row, cfg, today) => ({
  code: row.code,
  name: row.name,
  date: row.pickup_date,
  time: row.pickup_time,
  items: parseItems(row.items).map((i) => ({ name: i.name, spec: i.spec || '', price: i.price, qty: i.qty })),
  qty: row.qty,
  amount: row.amount,
  memo: row.memo,
  status: row.status,
  createdAt: row.created_at,
  cancellable: canCancel(row, cfg, today),
  payMode: cfg.payMode,
  paid: !!row.paid,
  payClaimed: !!row.pay_claimed,
  /* 계좌이체로 받는 경우, 아직 입금 확인 전인 예약에만 계좌를 보여 줍니다 */
  bank: cfg.payMode === 'transfer' && !row.paid && ['new', 'confirmed'].includes(row.status) ? cfg.bankInfo : '',
  payDue: cfg.payMode === 'transfer' ? row.created_at + cfg.payHours * 3600e3 : 0,
});
const adminView = (row) => ({
  id: row.id,
  code: row.code,
  name: row.name,
  phone: row.phone,
  date: row.pickup_date,
  time: row.pickup_time,
  items: parseItems(row.items),
  qty: row.qty,
  amount: row.amount,
  memo: row.memo,
  status: row.status,
  paid: !!row.paid,
  payClaimedAt: row.pay_claimed || 0,
  adminNote: row.admin_note,
  source: row.source,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const inquiryView = (row) => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  phone: row.phone,
  date: row.want_date,
  time: row.want_time,
  items: row.items,
  note: row.note,
  status: row.status,
  adminNote: row.admin_note,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/* 고른 품목을 설정의 상품 정보(이름·가격)와 맞춰 확정합니다 */
function resolveItems(raw, products, { activeOnly }) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const it of raw.slice(0, 12)) {
    const qty = int(it && it.qty, 0, 99, 0);
    if (!qty) continue;
    const p = products.find((x) => x.id === (it && it.id));
    if (!p || (activeOnly && !p.active)) return null;
    out.push({ id: p.id, name: p.name, spec: p.spec, price: p.price, qty });
  }
  return out.length ? out : null;
}
const sumQty = (items) => items.reduce((s, i) => s + i.qty, 0);
const sumAmount = (items) => items.reduce((s, i) => s + i.qty * i.price, 0);

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');

/* ---------- 관리자 인증 ---------- */
const getCookie = (request, name) => {
  const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
};
const sessionCookie = (token, maxAge) => `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

async function isAdmin(request, db) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  const row = await db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').bind(await sha256(token)).first();
  return !!row && row.expires_at > Date.now();
}
async function startSession(db) {
  const token = randomHex(32);
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    db.prepare('INSERT INTO sessions (token_hash, expires_at, created_at) VALUES (?, ?, ?)').bind(await sha256(token), now + SESSION_DAYS * 86400e3, now),
  ]);
  return token;
}
async function makeAuth(password) {
  const salt = randomHex(16);
  return { salt, iter: PBKDF2_ITER, hash: await pbkdf2(password, salt, PBKDF2_ITER), setAt: Date.now() };
}
const checkAuth = async (auth, password) => !!auth && safeEq(await pbkdf2(password, auth.salt, auth.iter), auth.hash);
const validPassword = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 100;

/* ---------- 알림 메일 ----------
   새 예약, 손님의 '입금했어요', 손님이 직접 한 취소, 홈페이지 문의가 들어오면 매장 메일로 알려 줍니다.
   메일은 따로 만든 Worker(dearmybakery-mail, 저장소의 mailer 폴더)가 Cloudflare 메일 기능으로 보내요.
   Pages 프로젝트 설정에 아래 두 가지가 있어야 동작합니다.
   - 바인딩: 서비스 바인딩 MAILER → Worker dearmybakery-mail
   - 변수: NOTIFY_EMAILS = 받을 메일 주소 (여러 개는 쉼표로 구분)
   받는 주소는 Cloudflare Email Routing의 '확인된 주소(Destination addresses)'여야 메일이 갑니다.
   메일이 안 가도 예약과 문의는 그대로 저장되고, 손님 화면도 기다리지 않아요. */
const SITE = 'https://dearmybakery.shop';
const MAIL_LOG_KEY = 'notify_log';
const notifyTo = (env) =>
  [...new Set(String((env && env.NOTIFY_EMAILS) || '').split(/[\s,;]+/).map((v) => v.trim().toLowerCase()).filter((v) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(v)))].slice(0, 10);
const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const krDate = (d) => {
  if (!isDate(d)) return '';
  const [y, m, dd] = d.split('-').map(Number);
  return `${m}월 ${dd}일(${DOW[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
};
const krTime = (t) => {
  if (!isTime(t)) return '';
  const [H, M] = t.split(':').map(Number);
  return `${H < 12 ? '오전' : '오후'} ${H % 12 || 12}시${M ? ` ${M}분` : ''}`;
};
const krStamp = (ms) => {
  const t = new Date(ms + 9 * 3600e3);
  const H = t.getUTCHours();
  const M = t.getUTCMinutes();
  return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${H < 12 ? '오전' : '오후'} ${H % 12 || 12}시 ${String(M).padStart(2, '0')}분`;
};
const prettyPhone = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return d.startsWith('02') ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
  return d;
};
const won = (n) => Number(n || 0).toLocaleString('ko-KR') + '원';
const itemsLine = (items) => items.map((i) => `${i.name}${i.spec ? ` ${i.spec}` : ''} × ${i.qty}`).join(', ');

/* 메일 한 통의 글(text)과 화면(html)을 함께 만듭니다. rows는 [항목, 값, 전화번호면 'tel'] */
function composeMail({ subject, heading, lead, rows, foot, button }) {
  const shown = rows.filter((r) => r[1] !== '' && r[1] !== null && r[1] !== undefined);
  const text = [
    heading,
    '',
    lead || '',
    '',
    ...shown.map(([k, v]) => `■ ${k}\n${v}\n`),
    '',
    foot || '',
    button ? `${button.label}: ${button.href}` : '',
    '',
    '— 디어 마이 베이커리 홈페이지에서 자동으로 보낸 메일이에요.',
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const cell = ([k, v, type]) =>
    `<tr><th align="left" valign="top" style="padding:11px 12px 11px 0;width:96px;font-weight:700;color:#625D69;font-size:14px;border-top:1px solid #ECE6E8;white-space:nowrap;">${esc(k)}</th>` +
    `<td valign="top" style="padding:11px 0;color:#2A2730;font-size:15.5px;border-top:1px solid #ECE6E8;white-space:pre-wrap;word-break:keep-all;">${
      type === 'tel' ? `<a href="tel:${esc(String(v).replace(/\D/g, ''))}" style="color:#253173;font-weight:700;text-decoration:none;">${esc(v)}</a>` : esc(v)
    }</td></tr>`;
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#F6F4F2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F4F2;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #ECE6E8;border-radius:14px;font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',-apple-system,sans-serif;color:#2A2730;">
<tr><td style="height:6px;background:#F2AFC0;border-radius:14px 14px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:24px 24px 6px;">
<p style="margin:0 0 8px;font-size:13px;color:#625D69;">디어 마이 베이커리 홈페이지</p>
<h1 style="margin:0;font-size:21px;line-height:1.45;color:#253173;word-break:keep-all;">${esc(heading)}</h1>
${lead ? `<p style="margin:10px 0 0;font-size:15px;line-height:1.65;color:#2A2730;word-break:keep-all;">${esc(lead)}</p>` : ''}
</td></tr>
<tr><td style="padding:14px 24px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${shown.map(cell).join('')}</table></td></tr>
${foot ? `<tr><td style="padding:8px 24px 0;"><p style="margin:0;padding:12px 14px;background:#FDEEF2;border-radius:10px;font-size:14.5px;line-height:1.6;color:#2A2730;">${esc(foot)}</p></td></tr>` : ''}
${button ? `<tr><td style="padding:18px 24px 4px;"><a href="${esc(button.href)}" style="display:inline-block;padding:12px 20px;background:#253173;color:#FFFFFF;border-radius:10px;font-weight:700;font-size:15px;text-decoration:none;">${esc(button.label)}</a></td></tr>` : ''}
<tr><td style="padding:18px 24px 24px;font-size:12.5px;line-height:1.6;color:#625D69;">디어 마이 베이커리 홈페이지에서 자동으로 보낸 메일이에요. 이 메일에 답장해도 손님에게는 가지 않으니, 적힌 연락처로 연락해 주세요.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

const ADMIN_BTN = { label: '관리자 화면 열기', href: SITE + '/admin' };
const rsvRows = (row, items) => [
  ['예약번호', row.code],
  ['예약자', row.name],
  ['연락처', prettyPhone(row.phone), 'tel'],
  ['픽업', `${krDate(row.pickup_date)} ${krTime(row.pickup_time)}`],
  ['케이크', itemsLine(items)],
  ['금액', won(row.amount)],
  ['요청사항', row.memo],
];

function mailReservation(row, cfg) {
  const items = parseItems(row.items);
  const due = row.created_at + cfg.payHours * 3600e3;
  return composeMail({
    subject: `[디마베 새 예약] ${krDate(row.pickup_date)} ${krTime(row.pickup_time)} · ${row.name}님 · 케이크 ${row.qty}개`,
    heading: '크리스마스 케이크 예약이 들어왔어요',
    lead:
      cfg.payMode === 'transfer'
        ? `손님에게 입금 계좌를 안내했고, ${krStamp(due)}까지 입금하기로 돼 있어요. 통장에서 입금을 확인하면 관리자 화면에서 ‘입금 확인’을 눌러 주세요. 예약도 함께 확정돼요.`
        : '픽업할 때 매장에서 결제하는 예약이에요. 관리자 화면에서 확인한 뒤 ‘확정’으로 바꿔 주세요.',
    rows: [...rsvRows(row, items), ['접수 시각', krStamp(row.created_at)]],
    button: ADMIN_BTN,
  });
}
function mailPayClaim(row) {
  const items = parseItems(row.items);
  return composeMail({
    subject: `[디마베 입금 알림] ${row.name}님 · ${won(row.amount)} · 예약번호 ${row.code}`,
    heading: '손님이 입금했다고 알려 왔어요',
    lead: '통장에서 입금이 들어왔는지 확인한 뒤 관리자 화면에서 ‘입금 확인’을 눌러 주세요. 입금을 확인하면 예약도 함께 확정돼요.',
    rows: [...rsvRows(row, items), ['알린 시각', krStamp(row.pay_claimed || Date.now())]],
    button: ADMIN_BTN,
  });
}
function mailCancel(row) {
  const items = parseItems(row.items);
  return composeMail({
    subject: `[디마베 예약 취소] ${krDate(row.pickup_date)} ${krTime(row.pickup_time)} · ${row.name}님 · 케이크 ${row.qty}개`,
    heading: '손님이 예약을 직접 취소했어요',
    lead: '관리자 화면에도 ‘취소’로 바뀌었고, 그 날짜 수량은 다시 예약을 받을 수 있게 풀렸어요. 따로 하실 일은 없어요.',
    rows: [...rsvRows(row, items), ['취소 시각', krStamp(Date.now())]],
    button: ADMIN_BTN,
  });
}
function mailInquiry(q) {
  const when = [krDate(q.want_date), krTime(q.want_time)].filter(Boolean).join(' ');
  return composeMail({
    subject: `[디마베 문의] ${q.kind} · ${q.name}님`,
    heading: '홈페이지로 문의가 들어왔어요',
    lead: '적어 주신 연락처로 전화나 문자로 답해 주세요. 관리자 화면의 ‘문의’ 탭에서도 볼 수 있어요.',
    rows: [
      ['문의 종류', q.kind],
      ['성함', q.name],
      ['연락처', prettyPhone(q.phone), 'tel'],
      ['희망 날짜', when],
      ['품목·수량', q.items],
      ['요청사항', q.note],
      ['접수 시각', krStamp(q.created_at)],
    ],
    button: { label: '관리자 화면에서 보기', href: SITE + '/admin#inquiries' },
  });
}
function mailTest(to) {
  return composeMail({
    subject: '[디마베] 알림 메일 테스트',
    heading: '알림 메일이 잘 도착했어요',
    lead: '이 메일을 받았다면 새 예약, 입금 알림, 예약 취소, 홈페이지 문의도 이 주소로 와요.',
    rows: [
      ['받는 주소', to.join('\n')],
      ['보낸 시각', krStamp(Date.now())],
    ],
    button: ADMIN_BTN,
  });
}

/* 메일 전용 Worker에 보내고, 결과를 최근 20건까지 적어 둡니다 (관리자 화면 > 설정에서 확인) */
async function sendNotice(env, db, kind, mail) {
  const to = notifyTo(env);
  let result;
  if (!env.MAILER) result = { ok: false, error: 'no_mailer', results: [] };
  else if (!to.length) result = { ok: false, error: 'no_recipient', results: [] };
  else {
    try {
      const res = await env.MAILER.fetch('https://mailer.internal/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to, subject: mail.subject, text: mail.text, html: mail.html }),
      });
      result = await res.json().catch(() => ({ ok: false, error: 'mailer_' + res.status, results: [] }));
    } catch (e) {
      result = { ok: false, error: String((e && e.message) || e).slice(0, 160), results: [] };
    }
  }
  if (!result.ok) console.error('notify failed', kind, JSON.stringify(result));
  if (db) {
    try {
      const log = (await getSetting(db, MAIL_LOG_KEY)) || [];
      log.unshift({
        at: Date.now(),
        kind,
        subject: mail.subject.slice(0, 140),
        ok: !!result.ok,
        error: result.error || '',
        results: (result.results || []).slice(0, 10).map((r) => ({ to: String(r.to || ''), ok: !!r.ok, code: String(r.code || '').slice(0, 60) })),
      });
      await putSetting(db, MAIL_LOG_KEY, log.slice(0, 20));
    } catch (e) {
      console.error('notify log', e);
    }
  }
  return result;
}
/* 손님 화면은 기다리지 않게, 응답을 보낸 뒤에 메일을 보냅니다 */
const notify = (ctx, env, db, kind, mail) => {
  const job = sendNotice(env, db, kind, mail).catch((e) => console.error('notify', e));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
  return job;
};

/* ---------- 방문 통계 (관리자 KPI) ----------
   홈페이지(main.js)가 페이지를 열 때와 버튼을 누를 때 /api/t 로 짧게 알려 주면, 날짜별 숫자만 모아 둡니다.
   이름·연락처·IP는 저장하지 않아요. 같은 방문자를 하루 한 번만 세려고 기기에 만든 무작위 번호(vid)만 남기고, 180일 뒤 지웁니다.
   예약·문의 저장 공간(D1)을 같이 쓰므로, 하루 기록 수에 상한을 두고 같은 곳에서 너무 자주 오면 조용히 버려요. */
const STATS_DAY_CAP = 30000; // 하루에 기록하는 통계 이벤트 상한
const STATS_KEEP_DAYS = 180; // 방문자 번호 보관 기간
const TRACK_PAGES = ['/', '/xmas', '/menu', '/order', '/story', '/visit', '/faq', '/news', '/privacy'];
for (const l of ['en', 'zh', 'ja']) TRACK_PAGES.push(`/${l}/`, `/${l}/menu`, `/${l}/visit`, `/${l}/xmas`);
const XMAS_PAGES = ['/xmas', '/en/xmas', '/zh/xmas', '/ja/xmas'];
/* 손님 행동 이벤트 (main.js·xmas.js가 보내는 이름) → 깔때기에 쓰는 이벤트는 방문자 수로도 셉니다 */
const TRACK_EVENTS = ['tel', 'kakao', 'insta', 'map_naver', 'map_kakao', 'map_google', 'share', 'copy_msg', 'lang', 'sound', 'xmas_date', 'pick', 'form', 'submit'];
const FUNNEL_TAGS = { xmas_date: 'pick', pick: 'pick', form: 'form', submit: 'submit' };
const BOT_UA = /bot|crawl|spider|slurp|preview|headless|lighthouse|python|curl|wget|httpclient|okhttp|java\/|go-http|axios|node-fetch|facebookexternalhit|kakaotalk-scrap|yeti|daumoa|petalbot|semrush|ahrefs|bytespider/i;

const normPath = (p) => {
  let s = String(p || '').split(/[?#]/)[0].slice(0, 80).replace(/\.html$/, '').replace(/\/index$/, '/');
  if (/^\/(en|zh|ja)$/.test(s)) s += '/';
  if (s.length > 1 && !/^\/(en|zh|ja)\/$/.test(s)) s = s.replace(/\/+$/, '');
  return TRACK_PAGES.includes(s) ? s : 'other';
};
const deviceOf = (ua) => (/iPad|Tablet|SM-T\d|Tab\b/i.test(ua) ? 'tablet' : /Mobi|Android|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop');
/* 어디서 들어왔는지: utm_source → 앱 안 브라우저 → 이전 페이지 주소 순서로 봅니다 */
function sourceOf(ref, utm, ua, host) {
  const u = String(utm || '').toLowerCase();
  if (u) {
    const map = [[/naver/, 'naver'], [/google/, 'google'], [/insta|^ig$/, 'instagram'], [/kakao|katalk/, 'kakao'], [/daum/, 'daum'], [/thread/, 'threads'], [/facebook|^fb$/, 'facebook'], [/youtube|^yt$/, 'youtube'], [/daangn|karrot|당근/, 'daangn'], [/bing/, 'bing']];
    for (const [re, k] of map) if (re.test(u)) return k;
    return 'etc';
  }
  if (/KAKAOTALK/i.test(ua)) return 'kakao';
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/Barcelona|Threads/i.test(ua)) return 'threads';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'facebook';
  let h = '';
  let path = '';
  try {
    const r = new URL(ref);
    h = r.hostname.toLowerCase();
    path = r.pathname;
  } catch {
    h = '';
  }
  if (!h || h === host || h.endsWith('.' + host) || h.endsWith('dearmybakery.pages.dev')) {
    if (/NAVER\(inapp|NAVER\//.test(ua)) return 'naver';
    if (/DaumApps/i.test(ua)) return 'daum';
    return 'direct';
  }
  if (/(^|\.)(map|pcmap|m\.map)\.naver\.com$|place\.naver\.com$/.test(h)) return 'navermap';
  if (/(^|\.)naver\.(com|me)$/.test(h)) return 'naver';
  if (/^(chatgpt\.com|chat\.openai\.com|.*perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|.*wrtn\.ai|.*genspark\.ai)$/.test(h)) return 'ai';
  if (/(^|\.)google\.[a-z.]+$/.test(h) || h === 'maps.app.goo.gl') return /^\/maps/.test(path) || h.startsWith('maps.') ? 'googlemap' : 'google';
  if (/(^|\.)map\.kakao\.com$|place\.map\.kakao\.com$|(^|\.)kko\.to$/.test(h)) return 'kakaomap';
  if (/(^|\.)kakao\.com$/.test(h)) return 'kakao';
  if (/(^|\.)daum\.net$/.test(h)) return 'daum';
  if (/(^|\.)bing\.com$/.test(h)) return 'bing';
  if (/(^|\.)instagram\.com$/.test(h)) return 'instagram';
  if (/(^|\.)threads\.(net|com)$/.test(h)) return 'threads';
  if (/(^|\.)facebook\.com$/.test(h)) return 'facebook';
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(h)) return 'youtube';
  if (/(^|\.)daangn\.com$/.test(h)) return 'daangn';
  return 'etc';
}

/* 같은 곳에서 너무 자주 오는 기록은 이 서버 조각 안에서만 간단히 걸러요 (저장 공간을 쓰지 않음) */
const trackHits = new Map();
const trackAllowed = (ip) => {
  const now = Date.now();
  const slot = Math.floor(now / 60000);
  const cur = trackHits.get(ip);
  if (!cur || cur.slot !== slot) {
    if (trackHits.size > 5000) trackHits.clear();
    trackHits.set(ip, { slot, n: 1 });
    return true;
  }
  cur.n += 1;
  return cur.n <= 60;
};
const kstDay = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
/* 통계 기간의 날짜 목록 (예약 기간용 dateRange와 달리 1년까지) */
const dayList = (from, to) => {
  const out = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
};
const kstHour = (ms) => new Date(ms + 9 * 3600e3).getUTCHours();
const bumpSql = 'INSERT INTO stats_daily (day, k, v) VALUES (?, ?, 1) ON CONFLICT(day, k) DO UPDATE SET v = v + 1';
/* 서버에서 생기는 일(예약 조회·손님 취소·입금 알림·문의·예약)을 셉니다 */
const bump = (ctx, db, key) => {
  const job = db.prepare(bumpSql).bind(kstDay(Date.now()), key).run().catch((e) => console.error('bump', e));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
  return job;
};

async function handleTrack(request, db, url, ip) {
  const done = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== url.host) return done();
    } catch {
      return done();
    }
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') return done();
  const ua = request.headers.get('user-agent') || '';
  if (!ua || BOT_UA.test(ua)) return done();
  if (!trackAllowed(ip)) return done();
  let b;
  try {
    const text = await request.text();
    if (text.length > 2000) return done();
    b = JSON.parse(text);
  } catch {
    return done();
  }
  if (!b || typeof b !== 'object') return done();
  const vid = String(b.v || '');
  if (!/^[a-f0-9]{16}$/.test(vid)) return done();
  const now = Date.now();
  const day = kstDay(now);
  /* 하루 상한: 넘으면 더 기록하지 않아요 */
  const cap = await db
    .prepare("INSERT INTO stats_daily (day, k, v) VALUES (?, 'all', 1) ON CONFLICT(day, k) DO UPDATE SET v = v + 1 WHERE v < ?")
    .bind(day, STATS_DAY_CAP)
    .run();
  if (!cap.meta.changes) return done();
  const path = normPath(b.p);
  const keys = [];
  const uniq = [];
  if (b.t === 'pv') {
    keys.push('pv', 'pv:' + path, 'hr:' + String(kstHour(now)).padStart(2, '0'));
    uniq.push('visit');
    if (XMAS_PAGES.includes(path)) uniq.push('xmas');
    if (b.n === 1) keys.push('new');
    if (b.s === 1) {
      const src = sourceOf(String(b.r || '').slice(0, 300), String(b.u || '').slice(0, 40), ua, url.host);
      keys.push('ses', 'src:' + src, 'dev:' + deviceOf(ua));
    }
  } else if (b.t === 'ev' && TRACK_EVENTS.includes(b.e)) {
    keys.push('ev:' + b.e);
    if (FUNNEL_TAGS[b.e]) uniq.push(FUNNEL_TAGS[b.e]);
  } else return done();
  await db.batch([
    ...keys.map((k) => db.prepare(bumpSql).bind(day, k)),
    ...uniq.map((tag) => db.prepare('INSERT OR IGNORE INTO stats_uniq (day, tag, vid) VALUES (?, ?, ?)').bind(day, tag, vid)),
  ]);
  return done();
}

/* 관리자 KPI: 기간(from~to)과 바로 앞 같은 길이 기간의 숫자를 함께 돌려줍니다 */
async function kpiReport(db, cfg, from, to) {
  const days = dayList(from, to).length;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(from, -days);
  const [daily, uniqDaily, uniqRange, uniqPrev, rsvAll, inqAll, firstDay] = await Promise.all([
    db.prepare('SELECT day, k, v FROM stats_daily WHERE day BETWEEN ? AND ?').bind(prevFrom, to).all(),
    db.prepare('SELECT day, tag, COUNT(*) AS n FROM stats_uniq WHERE day BETWEEN ? AND ? GROUP BY day, tag').bind(prevFrom, to).all(),
    db.prepare('SELECT tag, COUNT(DISTINCT vid) AS n FROM stats_uniq WHERE day BETWEEN ? AND ? GROUP BY tag').bind(from, to).all(),
    db.prepare('SELECT tag, COUNT(DISTINCT vid) AS n FROM stats_uniq WHERE day BETWEEN ? AND ? GROUP BY tag').bind(prevFrom, prevTo).all(),
    db.prepare('SELECT id, pickup_date, pickup_time, qty, amount, status, paid, pay_claimed, source, created_at FROM reservations').all(),
    db.prepare('SELECT id, kind, status, created_at FROM inquiries').all(),
    db.prepare("SELECT MIN(day) AS d FROM stats_daily WHERE k = 'pv'").first(),
  ]);
  const inRange = (d, a, b) => d >= a && d <= b;
  /* 한 번만 훑어서 날짜별로 묶어 둡니다 (CPU 시간을 아끼려고) */
  const byDay = {};
  for (const r of daily.results || []) (byDay[r.day] = byDay[r.day] || {})[r.k] = r.v;
  const sumKeys = (a, b) => {
    const out = {};
    for (const [d, ks] of Object.entries(byDay)) if (inRange(d, a, b)) for (const [k, v] of Object.entries(ks)) out[k] = (out[k] || 0) + v;
    return out;
  };
  const uniqMap = (rows) => Object.fromEntries((rows.results || []).map((r) => [r.tag, r.n]));
  const rsv = (rsvAll.results || []).map((r) => ({ ...r, day: kstDay(r.created_at) }));
  const inq = (inqAll.results || []).map((r) => ({ ...r, day: kstDay(r.created_at) }));
  const period = (a, b, keys, uniq) => {
    const rs = rsv.filter((r) => r.source === 'web' && inRange(r.day, a, b));
    const live = rs.filter((r) => r.status !== 'cancelled');
    return {
      visitors: uniq.visit || 0,
      pageviews: keys.pv || 0,
      sessions: keys.ses || 0,
      newVisitors: keys.new || 0,
      xmasVisitors: uniq.xmas || 0,
      reservations: rs.length,
      liveReservations: live.length,
      cakes: live.reduce((s, r) => s + r.qty, 0),
      amount: live.reduce((s, r) => s + r.amount, 0),
      inquiries: inq.filter((q) => inRange(q.day, a, b)).length,
      lookups: keys['ev:lookup'] || 0,
      contacts: (keys['ev:tel'] || 0) + (keys['ev:kakao'] || 0),
      mapClicks: (keys['ev:map_naver'] || 0) + (keys['ev:map_kakao'] || 0) + (keys['ev:map_google'] || 0),
    };
  };
  const cur = sumKeys(from, to);
  const prev = sumKeys(prevFrom, prevTo);
  const cu = uniqMap(uniqRange);
  const pu = uniqMap(uniqPrev);
  const pick = (prefix, src) => Object.entries(src).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => ({ key: k.slice(prefix.length), count: v })).sort((a, b) => b.count - a.count);

  /* 날마다 */
  const uniqByDay = {};
  for (const r of uniqDaily.results || []) (uniqByDay[r.day] = uniqByDay[r.day] || {})[r.tag] = r.n;
  const rsvByDay = {};
  for (const r of rsv) if (r.source === 'web') (rsvByDay[r.day] = rsvByDay[r.day] || []).push(r);
  const inqByDay = {};
  for (const q of inq) inqByDay[q.day] = (inqByDay[q.day] || 0) + 1;
  const series = dayList(from, to).map((d) => {
    const k = byDay[d] || {};
    const rs = rsvByDay[d] || [];
    const live = rs.filter((r) => r.status !== 'cancelled');
    return {
      day: d,
      visitors: (uniqByDay[d] || {}).visit || 0,
      pageviews: k.pv || 0,
      sessions: k.ses || 0,
      reservations: rs.length,
      cakes: live.reduce((s, r) => s + r.qty, 0),
      amount: live.reduce((s, r) => s + r.amount, 0),
      inquiries: inqByDay[d] || 0,
      contacts: (k['ev:tel'] || 0) + (k['ev:kakao'] || 0),
    };
  });

  /* 예약까지 가는 길: 앞쪽은 방문자 수, 뒤쪽은 예약 건수 */
  const web = rsv.filter((r) => r.source === 'web' && inRange(r.day, from, to));
  const funnel = [
    { key: 'visit', count: cu.visit || 0, unit: 'people' },
    { key: 'xmas', count: cu.xmas || 0, unit: 'people' },
    { key: 'pick', count: cu.pick || 0, unit: 'people' },
    { key: 'form', count: cu.form || 0, unit: 'people' },
    { key: 'submit', count: cu.submit || 0, unit: 'people' },
    { key: 'reserved', count: web.length, unit: 'orders' },
    { key: 'claimed', count: web.filter((r) => r.pay_claimed || r.paid).length, unit: 'orders' },
    { key: 'paid', count: web.filter((r) => r.paid).length, unit: 'orders' },
    { key: 'done', count: web.filter((r) => r.status === 'done').length, unit: 'orders' },
  ];

  /* 예약 운영 (행사 전체) */
  const now = Date.now();
  const all = rsv;
  const liveAll = all.filter((r) => r.status !== 'cancelled');
  const reservedBy = {};
  for (const r of liveAll) reservedBy[r.pickup_date] = (reservedBy[r.pickup_date] || 0) + r.qty;
  const capacity = dateRange(cfg.pickupStart, cfg.pickupEnd).map((d) => ({ day: d, qty: reservedBy[d] || 0, limit: limitFor(cfg, d), closed: cfg.closedDates.includes(d) }));
  const times = {};
  for (const r of liveAll) times[r.pickup_time] = (times[r.pickup_time] || 0) + r.qty;
  const transfer = cfg.payMode === 'transfer';
  const open = liveAll.filter((r) => ['new', 'confirmed'].includes(r.status));
  const leads = liveAll.map((r) => (Date.parse(r.pickup_date + 'T00:00:00+09:00') - Date.parse(kstDay(r.created_at) + 'T00:00:00+09:00')) / 86400e3);
  const ops = {
    total: all.length,
    live: liveAll.length,
    cakes: liveAll.reduce((s, r) => s + r.qty, 0),
    amount: liveAll.reduce((s, r) => s + r.amount, 0),
    cancelled: all.length - liveAll.length,
    byStatus: Object.fromEntries(STATUSES.map((st) => [st, all.filter((r) => r.status === st).length])),
    paid: liveAll.filter((r) => r.paid).length,
    waitPay: transfer ? open.filter((r) => !r.paid && !r.pay_claimed).length : 0,
    overdue: transfer ? open.filter((r) => !r.paid && !r.pay_claimed && r.created_at + cfg.payHours * 3600e3 < now).length : 0,
    claimWait: transfer ? open.filter((r) => !r.paid && r.pay_claimed).length : 0,
    manual: all.filter((r) => r.source === 'manual').length,
    avgQty: liveAll.length ? liveAll.reduce((s, r) => s + r.qty, 0) / liveAll.length : 0,
    avgLead: leads.length ? leads.reduce((s, v) => s + v, 0) / leads.length : 0,
    times: Object.entries(times).map(([time, qty]) => ({ time, qty })).sort((a, b) => b.qty - a.qty || a.time.localeCompare(b.time)),
    capacity,
    transfer,
  };

  return {
    ok: true,
    from,
    to,
    days,
    prevFrom,
    prevTo,
    since: (firstDay && firstDay.d) || '',
    today: kstToday(),
    summary: period(from, to, cur, cu),
    prev: period(prevFrom, prevTo, prev, pu),
    series,
    funnel,
    sources: pick('src:', cur),
    pages: pick('pv:', cur).map((r) => ({ path: r.key, count: r.count })),
    devices: pick('dev:', cur),
    hours: Array.from({ length: 24 }, (_, i) => cur['hr:' + String(i).padStart(2, '0')] || 0),
    actions: pick('ev:', cur),
    ops,
  };
}

/* ---------- 메뉴 (관리자 화면 '메뉴' 탭) ----------
   처음 메뉴는 빌드할 때 만든 /data/menu.json이에요. 관리자 화면에서 저장하면 settings의 'menu'에 담기고,
   그때부터 메뉴 페이지(한국어·외국어), 메인 화면 대표 빵 가격, llms.txt를 이 값으로 다시 그려서 내보냅니다.
   사진은 관리자 화면에서 줄여 올린 JPG를 media 표에 담고 /api/media/… 주소로 보여 줍니다. */
const MENU_KEY = 'menu';
const BADGES = ['', 'sig', 'new', 'season', 'limit'];
const MEDIA_MAX = 1.5 * 1024 * 1024;
const MEDIA_LIMIT = 400;
const isMediaUrl = (s) => /^\/api\/media\/[0-9a-f]{20}\.(jpg|png|webp)$/.test(s);
const isImageUrl = (s) => (typeof s === 'string' && /^\/images\/[A-Za-z0-9_\-./]+$/.test(s) && !s.includes('..')) || isMediaUrl(s);

let menuAssets = null;
async function loadMenuAssets(env, url) {
  if (menuAssets) return menuAssets;
  const get = async (p) => {
    const res = await env.ASSETS.fetch(new Request(new URL(p, url.origin)));
    if (!res.ok) throw new Error('menu asset ' + p + ' ' + res.status);
    return res.json();
  };
  const [def, i18n] = await Promise.all([get('/data/menu.json'), get('/data/menu-i18n.json')]);
  i18n.xmasLink = def.xmasLink;
  menuAssets = { def, i18n };
  return menuAssets;
}

/* 관리자 화면에서 받은 메뉴를 처음 메뉴의 분류 순서에 맞춰 정리합니다 */
function normalizeMenu(input, def) {
  const byId = new Map(((input && input.cats) || []).filter((c) => c && typeof c === 'object').map((c) => [c.id, c]));
  const seen = new Set();
  let total = 0;
  const cats = def.cats.map((dc) => {
    const c = byId.get(dc.id) || { items: [], more: [] };
    const items = (Array.isArray(c.items) ? c.items : []).slice(0, 40).map((it) => {
      if (!it || typeof it !== 'object') return null;
      const name = str(it.name, 40);
      if (!name) return null;
      let id = str(it.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '');
      if (!id || seen.has(id)) id = 'm-' + randomHex(3);
      seen.add(id);
      const price = it.price === null || it.price === '' || it.price === undefined ? null : int(it.price, 0, 10000000, null);
      const photo = str(it.photo, 200);
      return {
        id,
        name,
        price,
        desc: str(it.desc, 200),
        badge: BADGES.includes(it.badge) ? it.badge : '',
        photo: isImageUrl(photo) ? photo : '',
        hidden: !!it.hidden,
        xmas: !!it.xmas,
      };
    }).filter(Boolean);
    total += items.length;
    const more = dc.moreTitle && Array.isArray(c.more) ? [...new Set(c.more.map((m) => str(m, 30)).filter(Boolean))].slice(0, 20) : [];
    return { id: dc.id, items, more };
  });
  return total ? { cats, updatedAt: Date.now() } : null;
}

const loadSavedMenu = async (db) => {
  const m = await getSetting(db, MENU_KEY);
  return m && Array.isArray(m.cats) ? m : null;
};

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const comma = (n) => Number(n).toLocaleString('en-US');

/* 메뉴 한 줄. 한국어는 pages/menu.html, 외국어는 i18n.py menu_body와 같은 모양이에요 */
function menuItemHtml(it, lang, T, xmasPrice) {
  const ko = lang === 'ko';
  const i = ko ? -1 : T.langs.indexOf(lang);
  const tr = (k) => (ko ? k : (T.tr[k] || [])[i]);
  const nameTr = tr(it.name);
  const alt = escHtml(nameTr || it.name);
  const badge = it.badge ? `<span class="badge b-${it.badge}">${escHtml(T.badge[it.badge][i + 1])}</span>` : '';
  const h3 = ko ? escHtml(it.name) : nameTr ? `${escHtml(nameTr)}<span class="ko" lang="ko">${escHtml(it.name)}</span>` : `<span lang="ko">${escHtml(it.name)}</span>`;
  const price = it.price === null ? `<span class="ask">${escHtml(T.ask[i + 1])}</span>` : `<span class="price">${ko ? comma(it.price) + '원' : '₩' + comma(it.price)}</span>`;
  let p = '';
  if (it.desc) {
    const d = tr(it.desc);
    p = ko || d ? escHtml(d || it.desc) : `<span lang="ko">${escHtml(it.desc)}</span>`;
  }
  if (it.xmas) {
    let link = tr(T.xmasLink) || T.xmasLink;
    if (xmasPrice) link = link.replace('40,000', comma(xmasPrice));
    p += `${p ? ' ' : ''}<a class="link" href="${ko ? '/xmas' : `/${lang}/xmas`}" data-xmas-on>${escHtml(link)}</a>`;
  }
  const fig = it.photo ? `<figure class="mthumb"><img src="${escHtml(it.photo)}" width="400" height="400" alt="${alt}" loading="lazy"></figure>` : '';
  return `<li class="mitem${it.photo ? ' has-ph' : ''}">${fig}
            <div class="mrow"><h3>${h3}${badge}</h3><span class="dots"></span>${price}</div>${p ? `\n            <p>${p}</p>` : ''}
          </li>`;
}

function moreHtml(cat, defCat, lang, T) {
  const ko = lang === 'ko';
  const i = T.langs.indexOf(lang);
  const tr = (k) => (ko ? k : (T.tr[k] || [])[i]);
  const chips = cat.more.map((c) => {
    if (ko) return `<li>${escHtml(c)}</li>`;
    const t = tr(c);
    return t ? `<li>${escHtml(t)}<span class="ko" lang="ko">${escHtml(c)}</span></li>` : `<li lang="ko">${escHtml(c)}</li>`;
  }).join('');
  return `\n          <h3>${escHtml(tr(defCat.moreTitle) || defCat.moreTitle)}</h3>\n          <ul class="chips">${chips}</ul>\n        `;
}

function menuLd(menu, def, lang, T, origin) {
  const ko = lang === 'ko';
  const i = T.langs.indexOf(lang);
  const tr = (k) => (ko ? k : (T.tr[k] || [])[i]);
  return menu.cats.map((c, n) => {
    const items = c.items.filter((it) => !it.hidden).map((it) => {
      const o = { '@type': 'MenuItem', name: tr(it.name) || it.name };
      if (it.desc) o.description = tr(it.desc) || it.desc;
      if (it.price !== null) o.offers = { '@type': 'Offer', price: String(it.price), priceCurrency: 'KRW' };
      if (it.photo) o.image = origin + it.photo;
      return o;
    });
    return items.length ? { '@type': 'MenuSection', name: tr(def.cats[n].name) || def.cats[n].name, hasMenuItem: items } : null;
  }).filter(Boolean);
}

function llmsMenu(menu, def, origin) {
  const lines = menu.cats.map((c, n) => {
    const items = c.items.filter((it) => !it.hidden).map((it) => `${it.name} ${it.price === null ? '(가격은 매장 문의)' : comma(it.price)}`);
    return items.length ? `- ${def.cats[n].name}: ${items.join(' / ')}` : '';
  }).filter(Boolean);
  return `## 대표 메뉴와 가격 (원, 매장 관리자 화면 기준)\n${lines.join('\n')}\n- 전체 메뉴: ${origin}/menu\n`;
}

/* 메뉴가 들어간 페이지: 저장한 메뉴가 있으면 그 값으로 바꿔서, 없으면 정적 파일 그대로 내보냅니다 */
const MENU_PAGES = /^\/(?:(en|zh|ja)\/?)?(?:(menu)(?:\.html)?|index\.html)?$|^\/llms\.txt$/;
async function servePage(request, env, url, ctx) {
  const headers = new Headers(request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  const res = await env.ASSETS.fetch(new Request(request.url, { method: request.method, headers, redirect: 'manual' }));
  if (request.method !== 'GET' || res.status !== 200 || !env.DB) return res;
  try {
    const menu = await loadSavedMenu(env.DB);
    if (!menu) return res;
    const { def, i18n: T } = await loadMenuAssets(env, url);
    const origin = url.origin;
    const out = new Headers(res.headers);
    out.delete('etag');
    out.delete('content-length');
    out.set('cache-control', 'public, max-age=0, must-revalidate');

    if (url.pathname === '/llms.txt') {
      const text = await res.text();
      const next = text.replace(/## 대표 메뉴와 가격[^\n]*\n(?:[^\n]*\n)*?(?=\n## )/, llmsMenu(menu, def, origin));
      return new Response(next, { status: 200, headers: out });
    }

    const m = MENU_PAGES.exec(url.pathname);
    const lang = (m && m[1]) || 'ko';
    const isMenu = !!(m && m[2]);
    const cfg = await loadConfig(env.DB);
    const cake = cfg.products.find((p) => p.id === 'strawberry-1') || cfg.products[0];
    const xmasPrice = cake && cake.price;
    const items = new Map(menu.cats.flatMap((c) => c.items).map((it) => [it.id, it]));
    const cats = new Map(menu.cats.map((c, n) => [c.id, { cat: c, def: def.cats[n] }]));
    /* 바꾸는 도중 오류가 나도 페이지가 끊기지 않게, 그 자리는 원래 내용으로 둡니다 */
    const safe = (fn) => function (x) {
      try { fn(x); } catch (e) { console.error('menu rewrite', e && e.stack ? e.stack : e); }
    };
    let rw = new HTMLRewriter().on('[data-mprice]', {
      element: safe((el) => {
        const it = items.get(el.getAttribute('data-mprice'));
        if (!it || it.hidden) return;
        const bare = (el.getAttribute('class') || '').split(/\s+/).includes('val');
        if (it.price === null) {
          if (bare) el.remove();
          else el.setInnerContent(T.ask[lang === 'ko' ? 0 : T.langs.indexOf(lang) + 1]);
        } else el.setInnerContent(bare ? comma(it.price) : lang === 'ko' ? comma(it.price) + '원' : '₩' + comma(it.price));
      }),
    });
    if (isMenu) {
      let ld = '';
      rw = rw
        .on('ul.mlist[data-mcat]', {
          element: safe((el) => {
            const c = cats.get(el.getAttribute('data-mcat'));
            if (!c) return;
            const html = c.cat.items.filter((it) => !it.hidden).map((it) => menuItemHtml(it, lang, T, xmasPrice)).join('\n          ');
            el.setInnerContent(`\n          ${html}\n        `, { html: true });
          }),
        })
        .on('[data-mmore]', {
          element: safe((el) => {
            const c = cats.get(el.getAttribute('data-mmore'));
            if (!c || !c.def.moreTitle) return;
            if (!c.cat.more.length) return void el.remove();
            el.setInnerContent(moreHtml(c.cat, c.def, lang, T), { html: true });
          }),
        })
        .on('script[type="application/ld+json"]', {
          text(t) {
            ld += t.text;
            if (!t.lastInTextNode) return void t.remove();
            try {
              const data = JSON.parse(ld);
              for (const node of data['@graph'] || []) if (node['@type'] === 'Menu') node.hasMenuSection = menuLd(menu, def, lang, T, origin);
              t.replace(JSON.stringify(data).replace(/</g, '\\u003c'), { html: true });
            } catch {
              t.replace(ld, { html: true });
            }
          },
        });
    }
    return rw.transform(new Response(res.body, { status: 200, headers: out }));
  } catch (e) {
    console.error('menu page error', e && e.stack ? e.stack : e);
    return env.ASSETS.fetch(request);
  }
}

/* 사진: 관리자 화면에서 올린 그림 파일을 저장하고 보여 줍니다 */
const imageKind = (b) => {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg'];
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ['png', 'image/png'];
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return ['webp', 'image/webp'];
  return null;
};
async function serveMedia(request, db, path, ctx) {
  const m = /^\/api\/media\/([0-9a-f]{20})\.(jpg|png|webp)$/.exec(path);
  if (!m) return fail('not_found', '사진을 찾지 못했어요.', 404);
  const cache = caches.default;
  const hitRes = await cache.match(request);
  if (hitRes) return hitRes;
  const row = await db.prepare('SELECT mime, data FROM media WHERE id = ?').bind(m[1]).first();
  if (!row) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  const res = new Response(new Uint8Array(row.data), {
    headers: { 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
  ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}
async function saveMedia(request, db) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MEDIA_MAX) return fail('too_big', '사진이 너무 커요. 1.5MB보다 작은 사진으로 올려 주세요.', 413);
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MEDIA_MAX) return fail('too_big', '사진이 너무 커요. 1.5MB보다 작은 사진으로 올려 주세요.', 413);
  const kind = buf.byteLength > 100 ? imageKind(new Uint8Array(buf, 0, 12)) : null;
  if (!kind) return fail('not_image', 'JPG, PNG, WEBP 사진만 올릴 수 있어요.');
  const n = await db.prepare('SELECT COUNT(*) AS n FROM media').first();
  if (n && n.n >= MEDIA_LIMIT) await cleanMedia(db, 0);
  const id = randomHex(10);
  await db.prepare('INSERT INTO media (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, kind[1], buf, buf.byteLength, Date.now()).run();
  return json({ ok: true, url: `/api/media/${id}.${kind[0]}` });
}
/* 메뉴와 케이크 설정 어디에도 쓰이지 않는 사진은 하루가 지나면 지웁니다 */
async function cleanMedia(db, graceMs = 86400e3) {
  const [menu, cfg, { results }] = await Promise.all([
    getSetting(db, MENU_KEY),
    getSetting(db, 'xmas_config'),
    db.prepare('SELECT id FROM media WHERE created_at < ?').bind(Date.now() - graceMs).all(),
  ]);
  const used = JSON.stringify([menu, cfg]);
  const drop = (results || []).map((r) => r.id).filter((id) => !used.includes(id));
  for (const id of drop) await db.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
  return drop.length;
}

/* 2026.12.04 크리스마스 케이크를 42,000원 → 40,000원으로 내렸어요.
   아직 입금하지 않은 예약은 새 가격으로 바꾸고, 입금했거나 입금했다고 알린 예약은 그대로 둡니다(매장에서 차액 확인). */
const PRICE_MIGRATION = 'mig_xmas_price_40000';
let priceMigrated = false;
async function migrateXmasPrice(db) {
  if (priceMigrated) return;
  if (await getSetting(db, PRICE_MIGRATION)) return void (priceMigrated = true);
  const { results } = await db.prepare("SELECT id, items, paid, pay_claimed FROM reservations WHERE status IN ('new', 'confirmed')").all();
  let changed = 0, kept = 0;
  for (const r of results || []) {
    const items = parseItems(r.items);
    if (!items.some((i) => i.id === 'strawberry-1' && i.price === 42000)) continue;
    if (r.paid || r.pay_claimed) { kept++; continue; }
    const next = items.map((i) => (i.id === 'strawberry-1' && i.price === 42000 ? { ...i, price: 40000 } : i));
    await db.prepare('UPDATE reservations SET items = ?, amount = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(next), sumAmount(next), Date.now(), r.id).run();
    changed++;
  }
  await putSetting(db, PRICE_MIGRATION, { at: Date.now(), changed, kept });
  priceMigrated = true;
}

/* ---------- 요청 처리 ---------- */
async function readBody(request, max = 20000) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) return null;
  try {
    const text = await request.text();
    if (text.length > max) return null;
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}
const sameOrigin = (request, url) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).host === url.host; } catch { return false; }
};

async function publicConfig(db, cfg, { ready, reason, admin }) {
  const today = kstToday();
  const phase = phaseOf(cfg, today);
  const reserved = db ? await reservedByDate(db) : {};
  const minDate = addDays(today, cfg.leadDays);
  const dates = dateRange(cfg.pickupStart, cfg.pickupEnd).map((date) => {
    const limit = limitFor(cfg, date);
    const left = limit > 0 ? Math.max(0, limit - (reserved[date] || 0)) : null;
    let state = 'open';
    if (cfg.closedDates.includes(date)) state = 'closed';
    else if (date < today) state = 'past';
    else if (date < minDate) state = 'soon';
    else if (left === 0) state = 'full';
    else if (left !== null && left <= 5) state = 'few';
    return { date, state, left: state === 'few' ? left : null };
  });
  return {
    ok: true,
    ready,
    reason: reason || '',
    preview: !!admin && phase === 'before',
    today,
    phase,
    tel: TEL,
    event: {
      title: cfg.title,
      reserveStart: cfg.reserveStart,
      reserveEnd: cfg.reserveEnd,
      pickupStart: cfg.pickupStart,
      pickupEnd: cfg.pickupEnd,
      maxPerOrder: cfg.maxPerOrder,
      leadDays: cfg.leadDays,
      cancelDays: cfg.cancelDays,
      retentionDays: cfg.retentionDays,
      payMode: cfg.payMode,
      payHours: cfg.payHours,
      payNote: cfg.payNote,
      bank: cfg.payMode === 'transfer' ? cfg.bankInfo : '',
      notice: cfg.notice,
    },
    products: cfg.products.filter((p) => p.active).map(({ id, name, spec, desc, price, image }) => ({ id, name, spec, desc, price, image })),
    dates,
    times: timeSlots(cfg),
  };
}

async function handleApi(request, env, url, ctx) {
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const db = env.DB;
  const ip = request.headers.get('cf-connecting-ip') || 'local';

  /* 방문 통계는 페이지를 떠날 때도 보내져서 Origin이 없을 수 있어요. 따로 확인합니다 */
  if (path === '/api/t' && method === 'POST') {
    if (!db) return new Response(null, { status: 204 });
    await ensureSchema(db);
    return handleTrack(request, db, url, ip);
  }

  if (method !== 'GET' && !sameOrigin(request, url)) return fail('bad_origin', '잘못된 요청이에요.', 403);

  /* 예약 저장소(D1)가 아직 연결되지 않은 상태 */
  if (!db) {
    if (path === '/api/xmas/config' && method === 'GET') return json(await publicConfig(null, normalizeConfig(null), { ready: false, reason: 'no_db' }));
    if (path === '/api/admin/state' && method === 'GET') return json({ ok: true, db: false, hasPassword: false, authed: false });
    if (path === '/api/inquiry') return fail('not_ready', `지금은 홈페이지로 문의를 보낼 수 없어요. 카카오톡이나 전화(${TEL})로 연락해 주세요.`, 503);
    return fail('not_ready', `온라인 예약을 준비하고 있어요. 전화(${TEL})로 문의해 주세요.`, 503);
  }
  await ensureSchema(db);
  await migrateXmasPrice(db);

  if (path.startsWith('/api/media/') && (method === 'GET' || method === 'HEAD')) return serveMedia(request, db, path, ctx);

  /* ----- 손님용 ----- */
  if (path === '/api/inquiry' && method === 'POST') {
    const body = await readBody(request);
    if (!body) return fail('bad_request', '입력 내용을 다시 확인해 주세요.');
    if (body.website) return json({ ok: true }); // 자동 입력 프로그램이 채우는 숨은 칸
    const name = normName(body.name);
    const phone = normPhone(body.phone);
    const kind = INQ_KINDS.includes(body.kind) ? body.kind : '기타 문의';
    const wantDate = isDate(body.date) ? body.date : '';
    const wantTime = isTime(body.time) ? body.time : '';
    const items = str(body.items, 500);
    const note = str(body.note, 500);
    if (!name) return fail('name', '성함을 적어 주세요.');
    if (!validPhone(phone)) return fail('phone', '연락처를 정확히 적어 주세요. 답을 드릴 번호예요.');
    if (!items && !note) return fail('items', '품목과 수량이나 문의 내용을 적어 주세요.');
    if (body.agree !== true) return fail('agree', '개인정보 수집·이용에 동의해 주세요.');
    const now = Date.now();
    /* 버튼을 두 번 눌러 같은 문의가 겹쳐 들어오는 것을 막습니다 */
    const dup = await db
      .prepare('SELECT id, created_at FROM inquiries WHERE phone = ? AND kind = ? AND items = ? AND note = ? AND created_at > ?')
      .bind(phone, kind, items, note, now - 10 * 60000)
      .first();
    if (dup) return json({ ok: true, inquiry: { id: dup.id, createdAt: dup.created_at } });
    if (!(await hit(db, 'inquiry:' + ip, 10, 3600)) || !(await hit(db, 'inquiry-phone:' + phone, 5, 86400)))
      return fail('too_many', `문의가 너무 많이 들어왔어요. 잠시 뒤에 다시 보내거나 전화(${TEL})로 연락해 주세요.`, 429);
    const res = await db
      .prepare('INSERT INTO inquiries (kind, name, phone, want_date, want_time, items, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(kind, name, phone, wantDate, wantTime, items, note, 'new', now, now)
      .run();
    const id = res.meta.last_row_id;
    notify(ctx, env, db, 'inquiry', mailInquiry({ kind, name, phone, want_date: wantDate, want_time: wantTime, items, note, created_at: now }));
    bump(ctx, db, 'ev:inquiry');
    return json({ ok: true, inquiry: { id, createdAt: now } });
  }

  if (path === '/api/xmas/config' && method === 'GET') {
    const [cfg, auth, admin] = await Promise.all([loadConfig(db), getSetting(db, 'admin_auth'), isAdmin(request, db)]);
    return json(await publicConfig(db, cfg, { ready: !!auth, reason: auth ? '' : 'no_admin', admin }));
  }

  if (path === '/api/xmas/reserve' && method === 'POST') {
    const body = await readBody(request);
    if (!body) return fail('bad_request', '입력 내용을 다시 확인해 주세요.');
    if (body.website) return json({ ok: true }); // 자동 입력 프로그램이 채우는 숨은 칸
    const [cfg, auth, admin] = await Promise.all([loadConfig(db), getSetting(db, 'admin_auth'), isAdmin(request, db)]);
    if (!auth) return fail('not_ready', `온라인 예약을 준비하고 있어요. 전화(${TEL})로 문의해 주세요.`, 503);
    const today = kstToday();
    const phase = phaseOf(cfg, today);
    if (phase === 'off') return fail('closed', '지금은 온라인 예약을 받지 않아요.', 409);
    if (phase === 'before' && !admin) return fail('not_open', '아직 예약 기간이 아니에요.', 409);
    if (phase === 'pickup' || phase === 'ended') return fail('closed', `사전예약이 마감됐어요. 남은 수량은 전화(${TEL})로 문의해 주세요.`, 409);

    const name = normName(body.name);
    const phone = normPhone(body.phone);
    const memo = str(body.memo, 200);
    if (name.length < 1) return fail('name', '예약자 이름을 적어 주세요.');
    if (!validPhone(phone)) return fail('phone', '연락처를 정확히 적어 주세요.');
    if (body.agree !== true) return fail('agree', '개인정보 수집·이용에 동의해 주세요.');
    const date = body.date;
    const time = body.time;
    if (!isDate(date) || date < cfg.pickupStart || date > cfg.pickupEnd) return fail('date', '픽업 날짜를 골라 주세요.');
    if (cfg.closedDates.includes(date)) return fail('date', '고르신 날짜는 픽업할 수 없는 날이에요. 다른 날짜를 골라 주세요.');
    if (date < addDays(today, cfg.leadDays)) return fail('date', '고르신 날짜는 예약이 마감됐어요. 다른 날짜를 골라 주세요.');
    if (!timeSlots(cfg).includes(time)) return fail('time', '픽업 시간을 골라 주세요.');
    const items = resolveItems(body.items, cfg.products, { activeOnly: true });
    if (!items) return fail('items', '케이크 수량을 골라 주세요.');
    const qty = sumQty(items);
    if (qty > cfg.maxPerOrder) return fail('items', `한 번에 ${cfg.maxPerOrder}개까지 예약할 수 있어요. 더 필요하면 전화로 문의해 주세요.`);
    const amount = sumAmount(items);
    const itemsJson = JSON.stringify(items);
    const now = Date.now();

    /* 버튼을 두 번 눌러 같은 예약이 겹쳐 들어오는 것을 막습니다 */
    const dup = await db
      .prepare("SELECT * FROM reservations WHERE phone = ? AND pickup_date = ? AND pickup_time = ? AND items = ? AND status != 'cancelled' AND created_at > ?")
      .bind(phone, date, time, itemsJson, now - 60000)
      .first();
    if (dup) return json({ ok: true, reservation: publicView(dup, cfg, today) });

    /* 입력이 모두 맞을 때만 횟수를 셉니다 (같은 인터넷 주소 한 시간 30건, 같은 연락처 하루 5건) */
    if (!(await hit(db, 'reserve:' + ip, 30, 3600)) || !(await hit(db, 'reserve-phone:' + phone, 5, 86400)))
      return fail('too_many', '예약 신청이 너무 많아요. 잠시 뒤에 다시 시도하거나 전화로 문의해 주세요.', 429);

    const limit = limitFor(cfg, date);
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = newCode();
      try {
        const res = await db
          .prepare(
            `INSERT INTO reservations (code, name, phone, pickup_date, pickup_time, items, qty, amount, memo, status, source, created_at, updated_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'new', 'web', ?10, ?10
             WHERE ?11 = 0 OR (SELECT COALESCE(SUM(qty), 0) FROM reservations WHERE pickup_date = ?4 AND status != 'cancelled') + ?7 <= ?11`
          )
          .bind(code, name, phone, date, time, itemsJson, qty, amount, memo, now, limit)
          .run();
        if (!res.meta.changes) return fail('full', '방금 이 날짜의 예약이 마감됐어요. 다른 날짜를 골라 주세요.', 409);
        const row = await db.prepare('SELECT * FROM reservations WHERE code = ?').bind(code).first();
        notify(ctx, env, db, 'reserve', mailReservation(row, cfg));
        return json({ ok: true, reservation: publicView(row, cfg, today) });
      } catch (e) {
        if (!String(e && e.message).includes('UNIQUE')) throw e;
      }
    }
    return fail('server_error', '예약을 저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요.', 500);
  }

  if ((path === '/api/xmas/lookup' || path === '/api/xmas/cancel' || path === '/api/xmas/paid') && method === 'POST') {
    const body = await readBody(request);
    if (!body) return fail('bad_request', '입력 내용을 다시 확인해 주세요.');
    if (!(await hit(db, 'lookup:' + ip, 60, 600))) return fail('too_many', '조회를 너무 자주 하셨어요. 잠시 뒤에 다시 시도해 주세요.', 429);
    const phone = normPhone(body.phone);
    const key = nameKey(body.name);
    if (!key || !validPhone(phone)) return fail('bad_request', '예약할 때 적은 이름과 연락처를 넣어 주세요.');
    const cfg = await loadConfig(db);
    const today = kstToday();
    const { results } = await db.prepare('SELECT * FROM reservations WHERE phone = ? ORDER BY pickup_date, pickup_time, id').bind(phone).all();
    const mine = (results || []).filter((r) => nameKey(r.name) === key);

    if (path === '/api/xmas/lookup') {
      bump(ctx, db, 'ev:lookup');
      return json({ ok: true, reservations: mine.map((r) => publicView(r, cfg, today)) });
    }

    const row = mine.find((r) => r.code === str(body.code, 12).toUpperCase());
    if (!row) return fail('not_found', '예약을 찾지 못했어요.', 404);

    if (path === '/api/xmas/paid') {
      /* 손님이 '입금했어요'를 누르면 시각만 적어 두고, 실제 확인은 매장에서 합니다 */
      if (cfg.payMode !== 'transfer') return fail('bad_request', '지금은 매장에서 결제하는 예약이에요.');
      if (!['new', 'confirmed'].includes(row.status)) return fail('closed', '진행 중인 예약이 아니에요.', 409);
      const first = !row.paid && !row.pay_claimed;
      if (first) await db.prepare('UPDATE reservations SET pay_claimed = ?, updated_at = ? WHERE id = ?').bind(Date.now(), Date.now(), row.id).run();
      const updated = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(row.id).first();
      if (first) {
        notify(ctx, env, db, 'paid', mailPayClaim(updated));
        bump(ctx, db, 'ev:paid_claim');
      }
      return json({ ok: true, reservation: publicView(updated, cfg, today) });
    }

    if (row.status === 'cancelled') return json({ ok: true, reservation: publicView(row, cfg, today) });
    if (!canCancel(row, cfg, today)) return fail('too_late', `지금은 직접 취소할 수 없어요. 전화(${TEL})로 문의해 주세요.`, 409);
    await db.prepare("UPDATE reservations SET status = 'cancelled', admin_note = TRIM(admin_note || ' [손님이 직접 취소]'), updated_at = ? WHERE id = ?").bind(Date.now(), row.id).run();
    const updated = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(row.id).first();
    notify(ctx, env, db, 'cancel', mailCancel(updated));
    bump(ctx, db, 'ev:cancel');
    return json({ ok: true, reservation: publicView(updated, cfg, today) });
  }

  /* ----- 관리자용 ----- */
  if (path.startsWith('/api/admin')) {
    const auth = await getSetting(db, 'admin_auth');
    const authed = await isAdmin(request, db);

    if (path === '/api/admin/state' && method === 'GET') return json({ ok: true, db: true, hasPassword: !!auth, authed });

    if (path === '/api/admin/setup' && method === 'POST') {
      if (auth) return fail('already_set', '관리자 비밀번호가 이미 설정돼 있어요.', 409);
      const body = await readBody(request);
      if (!body || !validPassword(body.password)) return fail('password', '비밀번호는 8자 이상으로 정해 주세요.');
      await putSetting(db, 'admin_auth', await makeAuth(body.password));
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await startSession(db), SESSION_DAYS * 86400) });
    }

    if (path === '/api/admin/login' && method === 'POST') {
      if (!auth) return fail('no_password', '관리자 비밀번호를 먼저 설정해 주세요.', 409);
      if (!(await hit(db, 'login:' + ip, 8, 900))) return fail('too_many', '로그인 시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요.', 429);
      const body = await readBody(request);
      if (!body || typeof body.password !== 'string' || !(await checkAuth(auth, body.password.slice(0, 100)))) return fail('wrong', '비밀번호가 맞지 않아요.', 401);
      await db.prepare('DELETE FROM rate WHERE key = ?').bind('login:' + ip).run();
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await startSession(db), SESSION_DAYS * 86400) });
    }

    if (path === '/api/admin/logout' && method === 'POST') {
      const token = getCookie(request, SESSION_COOKIE);
      if (/^[0-9a-f]{64}$/.test(token)) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
    }

    if (!authed) return fail('unauthorized', '로그인이 필요해요.', 401);
    const cfg = await loadConfig(db);
    const today = kstToday();

    if (path === '/api/admin/overview' && method === 'GET') {
      /* 안내한 보관 기간이 지나면 이름·연락처를 지웁니다 */
      let purged = 0;
      if (today > addDays(cfg.pickupEnd, cfg.retentionDays)) {
        const r = await db.prepare("UPDATE reservations SET name = '삭제됨', phone = '', memo = '' WHERE phone != ''").run();
        purged = r.meta.changes || 0;
      }
      await db.prepare('DELETE FROM rate WHERE reset_at <= ?').bind(Math.floor(Date.now() / 1000)).run();
      /* 문의는 받은 날부터 정해 둔 날짜가 지나면 지웁니다 */
      await db.prepare('DELETE FROM inquiries WHERE created_at < ?').bind(Date.now() - INQ_KEEP_DAYS * 86400e3).run();
      const [{ results }, inq, log] = await Promise.all([
        db.prepare('SELECT * FROM reservations ORDER BY pickup_date, pickup_time, id').all(),
        db.prepare('SELECT * FROM inquiries ORDER BY id DESC LIMIT 300').all(),
        getSetting(db, MAIL_LOG_KEY),
      ]);
      return json({
        ok: true,
        today,
        phase: phaseOf(cfg, today),
        config: cfg,
        times: timeSlots(cfg),
        reservations: (results || []).map(adminView),
        inquiries: (inq.results || []).map(inquiryView),
        notify: { ready: !!env.MAILER, to: notifyTo(env), log: (log || []).slice(0, 8) },
        purged,
        tel: TEL,
      });
    }

    if (path === '/api/admin/kpi' && method === 'GET') {
      const today = kstToday();
      let from = url.searchParams.get('from');
      let to = url.searchParams.get('to');
      if (!isDate(to) || to > today) to = today;
      if (!isDate(from)) from = addDays(to, -6);
      if (from > to) from = to;
      if (from < addDays(to, -365)) from = addDays(to, -365);
      /* 보관 기간이 지난 방문자 번호는 지웁니다 */
      await db.prepare('DELETE FROM stats_uniq WHERE day < ?').bind(addDays(today, -STATS_KEEP_DAYS)).run();
      return json(await kpiReport(db, cfg, from, to));
    }

    if (path === '/api/admin/notify-test' && method === 'POST') {
      const to = notifyTo(env);
      const result = await sendNotice(env, db, 'test', mailTest(to));
      const log = await getSetting(db, MAIL_LOG_KEY);
      return json({ ok: true, result, notify: { ready: !!env.MAILER, to, log: (log || []).slice(0, 8) } });
    }

    const mq = path.match(/^\/api\/admin\/inquiries\/(\d+)$/);
    if (mq) {
      const id = Number(mq[1]);
      const row = await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(id).first();
      if (!row) return fail('not_found', '문의를 찾지 못했어요.', 404);
      if (method === 'DELETE') {
        await db.prepare('DELETE FROM inquiries WHERE id = ?').bind(id).run();
        return json({ ok: true });
      }
      if (method === 'PATCH') {
        const body = await readBody(request);
        if (!body) return fail('bad_request', '입력 내용을 다시 확인해 주세요.');
        const status = body.status === undefined ? row.status : body.status;
        if (!['new', 'done'].includes(status)) return fail('status', '상태 값을 다시 확인해 주세요.');
        const note = body.adminNote === undefined ? row.admin_note : str(body.adminNote, 300);
        await db.prepare('UPDATE inquiries SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?').bind(status, note, Date.now(), id).run();
        const updated = await db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(id).first();
        return json({ ok: true, inquiry: inquiryView(updated) });
      }
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      const body = await readBody(request);
      if (!body || !body.config) return fail('bad_request', '설정 내용을 다시 확인해 주세요.');
      const next = normalizeConfig(body.config);
      await putSetting(db, 'xmas_config', next);
      ctx.waitUntil(cleanMedia(db).catch(() => {}));
      return json({ ok: true, config: next, times: timeSlots(next), phase: phaseOf(next, today) });
    }

    if (path === '/api/admin/menu' && method === 'GET') {
      const { def } = await loadMenuAssets(env, url);
      const saved = await loadSavedMenu(db);
      return json({
        ok: true,
        saved: !!saved,
        updatedAt: saved ? saved.updatedAt : null,
        cats: def.cats.map((c) => ({ id: c.id, name: c.name, moreTitle: c.moreTitle })),
        menu: saved || { cats: def.cats.map(({ id, items, more }) => ({ id, items, more })) },
      });
    }

    if (path === '/api/admin/menu' && method === 'PUT') {
      const body = await readBody(request, 80000);
      if (!body || !body.menu) return fail('bad_request', '메뉴 내용을 다시 확인해 주세요. 한 번에 너무 많이 바꿨다면 나눠서 저장해 주세요.');
      const { def } = await loadMenuAssets(env, url);
      const next = normalizeMenu(body.menu, def);
      if (!next) return fail('empty', '메뉴가 하나도 없어요. 메뉴를 하나 이상 남겨 주세요.');
      await putSetting(db, MENU_KEY, next);
      ctx.waitUntil(cleanMedia(db).catch(() => {}));
      return json({ ok: true, saved: true, updatedAt: next.updatedAt, menu: next });
    }

    if (path === '/api/admin/menu' && method === 'DELETE') {
      await db.prepare('DELETE FROM settings WHERE key = ?').bind(MENU_KEY).run();
      const { def } = await loadMenuAssets(env, url);
      return json({ ok: true, saved: false, updatedAt: null, menu: { cats: def.cats.map(({ id, items, more }) => ({ id, items, more })) } });
    }

    if (path === '/api/admin/media' && method === 'POST') return saveMedia(request, db);

    if (path === '/api/admin/password' && method === 'POST') {
      const body = await readBody(request);
      if (!body || typeof body.current !== 'string' || !(await checkAuth(auth, body.current.slice(0, 100)))) return fail('wrong', '지금 쓰는 비밀번호가 맞지 않아요.', 401);
      if (!validPassword(body.next)) return fail('password', '새 비밀번호는 8자 이상으로 정해 주세요.');
      await putSetting(db, 'admin_auth', await makeAuth(body.next));
      await db.prepare('DELETE FROM sessions').run();
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await startSession(db), SESSION_DAYS * 86400) });
    }

    if (path === '/api/admin/reservations' && method === 'POST') {
      const body = await readBody(request);
      if (!body) return fail('bad_request', '입력 내용을 다시 확인해 주세요.');
      const name = normName(body.name);
      const phone = normPhone(body.phone);
      if (!name) return fail('name', '예약자 이름을 적어 주세요.');
      if (phone && !validPhone(phone)) return fail('phone', '연락처를 정확히 적어 주세요.');
      if (!isDate(body.date)) return fail('date', '픽업 날짜를 골라 주세요.');
      if (!isTime(body.time)) return fail('time', '픽업 시간을 골라 주세요.');
      const items = resolveItems(body.items, cfg.products, { activeOnly: false });
      if (!items) return fail('items', '케이크 수량을 골라 주세요.');
      const status = STATUSES.includes(body.status) ? body.status : 'confirmed';
      const now = Date.now();
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = newCode();
        try {
          await db
            .prepare(
              `INSERT INTO reservations (code, name, phone, pickup_date, pickup_time, items, qty, amount, memo, status, paid, admin_note, source, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`
            )
            .bind(code, name, phone, body.date, body.time, JSON.stringify(items), sumQty(items), sumAmount(items), str(body.memo, 200), status, body.paid ? 1 : 0, str(body.adminNote, 300), now, now)
            .run();
          const row = await db.prepare('SELECT * FROM reservations WHERE code = ?').bind(code).first();
          return json({ ok: true, reservation: adminView(row) });
        } catch (e) {
          if (!String(e && e.message).includes('UNIQUE')) throw e;
        }
      }
      return fail('server_error', '예약을 저장하지 못했어요.', 500);
    }

    const m = path.match(/^\/api\/admin\/reservations\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      const row = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(id).first();
      if (!row) return fail('not_found', '예약을 찾지 못했어요.', 404);

      if (method === 'DELETE') {
        await db.prepare('DELETE FROM reservations WHERE id = ?').bind(id).run();
        return json({ ok: true });
      }
      if (method === 'PATCH') {
        const body = await readBody(request);
        if (!body) return fail('bad_request', '입력 내용을 다시 확인해 주세요.');
        const next = { ...row };
        if (body.status !== undefined) {
          if (!STATUSES.includes(body.status)) return fail('status', '상태 값을 다시 확인해 주세요.');
          next.status = body.status;
        }
        if (body.paid !== undefined) next.paid = body.paid ? 1 : 0;
        if (body.adminNote !== undefined) next.admin_note = str(body.adminNote, 300);
        if (body.memo !== undefined) next.memo = str(body.memo, 200);
        if (body.name !== undefined) {
          next.name = normName(body.name);
          if (!next.name) return fail('name', '예약자 이름을 적어 주세요.');
        }
        if (body.phone !== undefined) {
          next.phone = normPhone(body.phone);
          if (next.phone && !validPhone(next.phone)) return fail('phone', '연락처를 정확히 적어 주세요.');
        }
        if (body.date !== undefined) {
          if (!isDate(body.date)) return fail('date', '픽업 날짜를 골라 주세요.');
          next.pickup_date = body.date;
        }
        if (body.time !== undefined) {
          if (!isTime(body.time)) return fail('time', '픽업 시간을 골라 주세요.');
          next.pickup_time = body.time;
        }
        if (body.items !== undefined) {
          /* 이미 예약된 품목은 예약 당시 이름·가격을 그대로 두고 수량만 바꿉니다 */
          const snapshot = parseItems(row.items);
          const pool = [...snapshot, ...cfg.products.filter((p) => !snapshot.some((s) => s.id === p.id))];
          const items = resolveItems(body.items, pool, { activeOnly: false });
          if (!items) return fail('items', '케이크 수량을 골라 주세요.');
          next.items = JSON.stringify(items);
          next.qty = sumQty(items);
          next.amount = sumAmount(items);
        }
        await db
          .prepare('UPDATE reservations SET name = ?, phone = ?, pickup_date = ?, pickup_time = ?, items = ?, qty = ?, amount = ?, memo = ?, status = ?, paid = ?, admin_note = ?, updated_at = ? WHERE id = ?')
          .bind(next.name, next.phone, next.pickup_date, next.pickup_time, next.items, next.qty, next.amount, next.memo, next.status, next.paid, next.admin_note, Date.now(), id)
          .run();
        const updated = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(id).first();
        return json({ ok: true, reservation: adminView(updated) });
      }
    }
  }

  return fail('not_found', '요청한 주소를 찾지 못했어요.', 404);
}

/* ---------- 영상 파일 ----------
   Cloudflare Pages는 영상을 나눠 받는 요청(Range)에 응답하지 않아서, 아이폰 사파리에서 영상이 재생되지 않을 수 있어요.
   _routes.json에 적은 영상 주소만 여기로 와서, 요청한 구간만 잘라 206으로 보내 줍니다. */
async function serveVideo(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const res = await env.ASSETS.fetch(new Request(new URL(url.pathname, url.origin), { method: 'GET' }));
  if (!res.ok) return res;
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  const head = {
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  };
  const etag = res.headers.get('ETag');
  if (etag) head.ETag = etag;
  const body = data => (request.method === 'HEAD' ? null : data);
  const m = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get('Range') || '').trim());
  if (m && (m[1] !== '' || m[2] !== '')) {
    let start, end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...head, 'Content-Range': `bytes */${size}` } });
    }
    return new Response(body(buf.slice(start, end + 1)), {
      status: 206,
      headers: { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new Response(body(buf), { status: 200, headers: { ...head, 'Content-Length': String(size) } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.endsWith('.mp4')) return serveVideo(request, env, url);
    if (url.pathname.startsWith('/mailer/') || url.pathname === '/mailer') return new Response('Not found', { status: 404 });
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (e) {
        console.error('api error', e && e.stack ? e.stack : e);
        return fail('server_error', '잠시 문제가 생겼어요. 조금 뒤에 다시 시도해 주세요.', 500);
      }
    }
    if (MENU_PAGES.test(url.pathname)) return servePage(request, env, url, ctx);
    return env.ASSETS.fetch(request);
  },
};
