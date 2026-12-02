/*
 * 디어 마이 베이커리 — 예약 API (Cloudflare Pages · _worker.js)
 *
 * /api/* 요청만 이 파일이 처리하고, 나머지 페이지는 정적 파일 그대로 나갑니다(_routes.json).
 * 예약은 Cloudflare D1 데이터베이스에 저장합니다. Pages 프로젝트에 D1을 변수 이름 "DB"로 연결해야 동작합니다.
 * 테이블은 첫 요청 때 자동으로 만들어집니다.
 */

const TEL = '031-8073-8855';
const SESSION_COOKIE = 'dmb_admin';
const SESSION_DAYS = 7;
const PBKDF2_ITER = 20000;
const STATUSES = ['new', 'confirmed', 'done', 'cancelled'];

/* 설정 묶음 번호. 기본값을 바꿔서 예전에 저장된 값을 손봐야 할 때 올립니다 (loadConfig 참고) */
const CONFIG_REV = 2;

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
      name: '생딸기 듬뿍 케이크',
      spec: '1호 · 지름 15cm',
      desc: '100% 동물성 생크림에 마스카포네 커스터드를 섞은 수제 크림, 그 안과 위에 통딸기를 가득 올렸어요.',
      price: 42000,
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
        image: /^\/images\/[A-Za-z0-9_\-./]+$/.test(image) && !image.includes('..') ? image : '',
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

const parseItems = (s) => {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; }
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

/* ---------- 요청 처리 ---------- */
async function readBody(request) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) return null;
  try {
    const text = await request.text();
    if (text.length > 20000) return null;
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

async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const db = env.DB;
  const ip = request.headers.get('cf-connecting-ip') || 'local';

  if (method !== 'GET' && !sameOrigin(request, url)) return fail('bad_origin', '잘못된 요청이에요.', 403);

  /* 예약 저장소(D1)가 아직 연결되지 않은 상태 */
  if (!db) {
    if (path === '/api/xmas/config' && method === 'GET') return json(await publicConfig(null, normalizeConfig(null), { ready: false, reason: 'no_db' }));
    if (path === '/api/admin/state' && method === 'GET') return json({ ok: true, db: false, hasPassword: false, authed: false });
    return fail('not_ready', `온라인 예약을 준비하고 있어요. 전화(${TEL})로 문의해 주세요.`, 503);
  }
  await ensureSchema(db);

  /* ----- 손님용 ----- */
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

    if (path === '/api/xmas/lookup') return json({ ok: true, reservations: mine.map((r) => publicView(r, cfg, today)) });

    const row = mine.find((r) => r.code === str(body.code, 12).toUpperCase());
    if (!row) return fail('not_found', '예약을 찾지 못했어요.', 404);

    if (path === '/api/xmas/paid') {
      /* 손님이 '입금했어요'를 누르면 시각만 적어 두고, 실제 확인은 매장에서 합니다 */
      if (cfg.payMode !== 'transfer') return fail('bad_request', '지금은 매장에서 결제하는 예약이에요.');
      if (!['new', 'confirmed'].includes(row.status)) return fail('closed', '진행 중인 예약이 아니에요.', 409);
      if (!row.paid && !row.pay_claimed) await db.prepare('UPDATE reservations SET pay_claimed = ?, updated_at = ? WHERE id = ?').bind(Date.now(), Date.now(), row.id).run();
      const updated = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(row.id).first();
      return json({ ok: true, reservation: publicView(updated, cfg, today) });
    }

    if (row.status === 'cancelled') return json({ ok: true, reservation: publicView(row, cfg, today) });
    if (!canCancel(row, cfg, today)) return fail('too_late', `지금은 직접 취소할 수 없어요. 전화(${TEL})로 문의해 주세요.`, 409);
    await db.prepare("UPDATE reservations SET status = 'cancelled', admin_note = TRIM(admin_note || ' [손님이 직접 취소]'), updated_at = ? WHERE id = ?").bind(Date.now(), row.id).run();
    const updated = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(row.id).first();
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
      const { results } = await db.prepare('SELECT * FROM reservations ORDER BY pickup_date, pickup_time, id').all();
      return json({ ok: true, today, phase: phaseOf(cfg, today), config: cfg, times: timeSlots(cfg), reservations: (results || []).map(adminView), purged, tel: TEL });
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      const body = await readBody(request);
      if (!body || !body.config) return fail('bad_request', '설정 내용을 다시 확인해 주세요.');
      const next = normalizeConfig(body.config);
      await putSetting(db, 'xmas_config', next);
      return json({ ok: true, config: next, times: timeSlots(next), phase: phaseOf(next, today) });
    }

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
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.endsWith('.mp4')) return serveVideo(request, env, url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (e) {
        console.error('api error', e && e.stack ? e.stack : e);
        return fail('server_error', '잠시 문제가 생겼어요. 조금 뒤에 다시 시도해 주세요.', 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
