/* 디어 마이 베이커리 — 공통 스크립트 */
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* 영업시간 설정: 바뀌면 여기만 고치세요 (0=일요일 … 6=토요일) */
  const HOURS = { open: 8, close: 20, closedDays: [0] };
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------- 크리스마스 사전예약: 상단 띠·메뉴·메인 안내를 기간에 맞춰 바꿉니다 ----------
     기간을 바꿀 때는 관리자 화면(/admin) 설정에서 바꾸면 됩니다.
     아래 값은 예약 서버에 연결되지 않을 때 쓰는 기본값입니다. */
  const XMAS_DEFAULT = { reserveStart: '2026-12-07', reserveEnd: '2026-12-20', pickupStart: '2026-12-18', pickupEnd: '2026-12-27', payMode: 'transfer', payHours: 24, bank: '신한은행 110-527-802731 이승준(디어마이베이커리)' };
  const kstDate = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const md = d => {
    const [y, m, dd] = d.split('-').map(Number);
    return `${m}.${dd}(${DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
  };
  const xmasFallback = () => {
    const today = kstDate();
    const e = XMAS_DEFAULT;
    const phase = today < e.reserveStart ? 'before' : today <= e.reserveEnd ? 'open' : today <= e.pickupEnd ? 'pickup' : 'ended';
    return { ok: true, ready: false, reason: 'offline', preview: false, today, phase, tel: '031-8073-8855', event: { ...e }, products: [], dates: [], times: [] };
  };
  const loadXmas = async fresh => {
    const KEY = 'dmb-xmas';
    if (!fresh) {
      try {
        const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
        if (c && Date.now() - c.at < 5 * 60e3) return c.data;
      } catch (e) { /* 저장소를 못 쓰면 새로 받아요 */ }
    }
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch('/api/xmas/config', { signal: ctl.signal, credentials: 'same-origin' });
      clearTimeout(timer);
      const data = await res.json();
      if (!data || !data.ok || !data.event) throw new Error('bad config');
      try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })); } catch (e) { /* 무시 */ }
      return data;
    } catch (e) {
      return xmasFallback();
    }
  };
  const applyXmas = c => {
    if (c.event && c.event.retentionDays) $$('[data-xmas-retention]').forEach(el => { el.textContent = c.event.retentionDays; });
    const on = c.phase === 'before' || c.phase === 'open' || c.phase === 'pickup';
    $$('[data-xmas-on]').forEach(el => { el.hidden = !on; });
    $$('[data-xmas-off]').forEach(el => { el.hidden = on; });
    document.body.classList.toggle('xmas-on', on);
    if (!on) return;
    const e = c.event;
    const text = {
      before: [`${md(e.reserveStart)}부터 예약을 받아요`, '미리 보기'],
      open: [`${md(e.reserveEnd)}까지 예약을 받아요`, '예약하기'],
      pickup: [`예약은 마감됐어요 · 픽업은 ${md(e.pickupEnd)}까지`, '예약 조회'],
    }[c.phase];
    $$('[data-xmas-bar-text]').forEach(el => { el.textContent = text[0]; });
    $$('[data-xmas-bar-cta]').forEach(el => { el.textContent = text[1]; });
    $$('[data-xmas-reserve]').forEach(el => { el.textContent = `${md(e.reserveStart)} – ${md(e.reserveEnd)}`; });
    $$('[data-xmas-pickup]').forEach(el => { el.textContent = `${md(e.pickupStart)} – ${md(e.pickupEnd)}`; });
    $$('[data-xmas-pay]').forEach(el => { el.textContent = e.payMode === 'transfer' ? `예약 후 ${e.payHours || 24}시간 안에 계좌이체` : '픽업할 때 매장에서 결제'; });
  };
  /* 메인 화면 맨 위 안내 문구: 예약 시작까지 며칠, 마감까지 며칠 */
  const daysBetween = (a, b) => Math.round((Date.UTC(...b.split('-').map((n, i) => i === 1 ? n - 1 : +n)) - Date.UTC(...a.split('-').map((n, i) => i === 1 ? n - 1 : +n))) / 864e5);
  const statusText = c => {
    const e = c.event, t = c.today || kstDate();
    if (c.phase === 'before') { const n = daysBetween(t, e.reserveStart); return n > 0 ? `${md(e.reserveStart)}부터 예약을 받아요 · ${n}일 남았어요` : `${md(e.reserveStart)}부터 예약을 받아요`; }
    if (c.phase === 'open') { const n = daysBetween(t, e.reserveEnd); return n > 0 ? `지금 예약을 받고 있어요 · 마감까지 ${n}일` : '지금 예약을 받고 있어요 · 오늘 마감해요'; }
    if (c.phase === 'pickup') return `사전예약은 마감됐어요 · 픽업은 ${md(e.pickupEnd)}까지`;
    return '';
  };
  const applyStatus = c => {
    $$('[data-xmas-status]').forEach(el => {
      el.textContent = statusText(c);
      el.className = 'x-status is-' + c.phase;
    });
    $$('[data-xmas-go]').forEach(el => {
      el.textContent = c.phase === 'open' ? '지금 예약하기' : c.phase === 'pickup' ? '내 예약 확인하기' : '사전예약 안내 보기';
      el.setAttribute('href', c.phase === 'pickup' ? '/xmas#lookup' : c.phase === 'open' ? '/xmas#reserve' : '/xmas');
    });
  };
  const isXmasPage = !!document.getElementById('xmasPage');
  const xmasReady = loadXmas(isXmasPage);
  xmasReady.then(c => { applyXmas(c); applyStatus(c); });
  window.DMB = { xmas: xmasReady, reloadXmas: () => loadXmas(true).then(c => { applyXmas(c); return c; }), md };

  /* ---------- 홍보 영상 ----------
     화면에 보일 때만 소리 없이 재생하고, 벗어나면 멈춥니다.
     움직임 줄이기나 데이터 절약을 켠 경우에는 직접 재생 버튼을 눌러야 시작해요. */
  $$('[data-film]').forEach(box => {
    const film = $('video', box), playBtn = $('[data-film-play]', box), soundBtn = $('[data-film-sound]', box);
    if (!film || !playBtn || !soundBtn) return;
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches || !!(navigator.connection && navigator.connection.saveData);
    let held = quiet;
    film.removeAttribute('controls');
    box.classList.add('is-custom');
    const sync = () => {
      const on = !film.paused;
      playBtn.dataset.state = on ? 'playing' : 'paused';
      playBtn.lastElementChild.textContent = on ? '일시정지' : '재생';
      soundBtn.dataset.state = film.muted ? 'muted' : 'sound';
      soundBtn.lastElementChild.textContent = film.muted ? '소리 켜기' : '소리 끄기';
    };
    const start = () => { const p = film.play(); if (p && p.catch) p.catch(sync); };
    ['play', 'pause', 'volumechange'].forEach(ev => film.addEventListener(ev, sync));
    playBtn.addEventListener('click', () => {
      if (film.paused) { held = false; start(); } else { held = true; film.pause(); }
    });
    soundBtn.addEventListener('click', () => {
      film.muted = !film.muted;
      if (!film.muted && film.paused) { held = false; start(); }
    });
    film.addEventListener('click', () => playBtn.click());
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => {
        if (e.isIntersecting && !box.closest('[hidden]')) { if (!held) start(); }
        else if (!film.paused) film.pause();
      }, { threshold: 0.35 }).observe(film);
    }
    sync();
  });

  // 연도
  $$('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  // 헤더 스크롤 표시
  const hd = $('[data-hd]');
  const onScroll = () => { if (hd) hd.classList.toggle('is-scrolled', window.scrollY > 8); };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // 모바일 메뉴
  const menuBtn = $('[data-menu]');
  const nav = $('#nav');
  const setMenu = open => {
    if (!menuBtn) return;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.textContent = open ? '메뉴 닫기' : '메뉴 열기';
    document.body.classList.toggle('nav-open', open);
  };
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  }

  // 한국 시간 기준 영업 상태
  const kstNow = () => {
    const n = new Date();
    return new Date(n.getTime() + (n.getTimezoneOffset() + 540) * 60000);
  };
  const status = () => {
    const k = kstNow();
    const d = k.getDay();
    const h = k.getHours() + k.getMinutes() / 60;
    const workday = !HOURS.closedDays.includes(d);
    if (workday && h >= HOURS.open && h < HOURS.close) {
      const left = HOURS.close - h;
      return { open: true, text: left <= 1 ? '곧 마감해요 · 저녁 8시까지' : '지금 영업 중 · 저녁 8시까지' };
    }
    if (workday && h < HOURS.open) return { open: false, text: '오늘 아침 8시에 문을 열어요' };
    let nd = (d + 1) % 7;
    let label = '내일';
    while (HOURS.closedDays.includes(nd)) { nd = (nd + 1) % 7; label = DAY[nd] + '요일'; }
    if (!workday) return { open: false, text: `오늘은 쉬는 날이에요 · ${label} 아침 8시에 만나요` };
    return { open: false, text: `오늘 영업은 끝났어요 · ${label} 아침 8시에 만나요` };
  };
  const st = status();
  $$('[data-open]').forEach(el => { el.textContent = st.text; el.classList.toggle('is-open', st.open); });
  const today = kstNow().getDay();
  $$('tr[data-day]').forEach(tr => { if (Number(tr.dataset.day) === today) tr.classList.add('today'); });

  // 클립보드 복사 (권한이 없으면 선택 방식으로 대체)
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) { return false; }
    }
  };
  $$('[data-copy]').forEach(btn => {
    const label = btn.textContent;
    btn.addEventListener('click', async () => {
      const ok = await copy(btn.dataset.copy);
      btn.textContent = ok ? '주소를 복사했어요' : '길게 눌러 직접 복사해 주세요';
      setTimeout(() => { btn.textContent = label; }, 2200);
    });
  });

  // 메뉴 분류 바: 보고 있는 분류 표시
  const catLinks = $$('.cat-nav a');
  if (catLinks.length && 'IntersectionObserver' in window) {
    const map = new Map(catLinks.map(a => [a.getAttribute('href').slice(1), a]));
    const catObserver = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (en.isIntersecting) {
          catLinks.forEach(a => a.classList.remove('on'));
          const a = map.get(en.target.id);
          if (a) { a.classList.add('on'); a.scrollIntoView({ block: 'nearest', inline: 'center' }); }
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    $$('.menu-cat').forEach(sec => catObserver.observe(sec));
  }

  // 주문 문의 메시지 만들기
  const form = $('#orderForm');
  const msg = $('#msg');
  if (form && msg) {
    const KEY = 'dmb-order-draft';
    const fields = ['name', 'tel', 'kind', 'date', 'time', 'items', 'note'];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      fields.forEach(f => { if (saved[f] && form.elements[f]) form.elements[f].value = saved[f]; });
    } catch (e) { /* 저장소를 못 쓰면 그냥 넘어가요 */ }

    const fmtDate = v => {
      if (!v) return '';
      const [y, m, d] = v.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      return `${m}월 ${d}일(${DAY[dt.getDay()]})`;
    };
    const render = () => {
      const v = Object.fromEntries(fields.map(f => [f, (form.elements[f].value || '').trim()]));
      const when = [fmtDate(v.date), v.time].filter(Boolean).join(' ');
      const lines = [
        '[디어 마이 베이커리 주문 문의]',
        `· 문의 종류: ${v.kind}`,
        `· 성함: ${v.name || '(입력해 주세요)'}`,
        `· 연락처: ${v.tel || '(입력해 주세요)'}`,
        `· 픽업 날짜·시간: ${when || '(입력해 주세요)'}`,
        `· 품목·수량: ${v.items || '(입력해 주세요)'}`,
      ];
      if (v.note) lines.push(`· 요청사항: ${v.note}`);
      msg.textContent = lines.join('\n');
      try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* 무시 */ }
      return v;
    };
    form.addEventListener('input', render);
    form.addEventListener('change', render);
    form.addEventListener('submit', e => e.preventDefault());
    render();

    const toast = $('#toast');
    const copyBtn = $('#copyMsg');
    copyBtn.addEventListener('click', async () => {
      const v = render();
      const missing = [['name', '성함'], ['tel', '연락처'], ['date', '픽업 날짜'], ['items', '품목과 수량']]
        .filter(([k]) => !v[k]).map(([, l]) => l);
      const ok = await copy(msg.textContent);
      if (!ok) { toast.textContent = '복사가 안 되면 메시지를 길게 눌러 직접 복사해 주세요.'; return; }
      toast.textContent = missing.length
        ? `복사했어요. ${missing.join(', ')}도 함께 적어 주시면 더 빨리 확인할 수 있어요.`
        : '복사했어요. 카카오톡 채널을 열어 붙여 넣어 주세요.';
    });
  }
}
