/* 디어 마이 베이커리 — 공통 스크립트 */
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* 영업시간 설정: 바뀌면 여기만 고치세요 (0=일요일 … 6=토요일) */
  const HOURS = { open: 8, close: 20, closedDays: [0] };
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];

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
