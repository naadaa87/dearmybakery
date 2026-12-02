/* 디어 마이 베이커리 — 크리스마스 사전예약 페이지 */
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* 화면 조각을 만드는 도구. 글자는 항상 글자로만 넣어서 손님이 적은 내용이 코드로 실행되지 않게 합니다. */
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };

  /* 비어 있는 값은 빼고 내용을 통째로 바꿉니다 */
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k !== null && k !== undefined && k !== false && k !== ''));

  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const parts = d => {
    const [y, m, dd] = d.split('-').map(Number);
    return { m, d: dd, w: new Date(Date.UTC(y, m - 1, dd)).getUTCDay() };
  };
  const md = d => { const p = parts(d); return `${p.m}.${p.d}(${DOW[p.w]})`; };
  const longDate = d => { const p = parts(d); return `${p.m}월 ${p.d}일(${DOW[p.w]})`; };
  const longTime = t => {
    const [H, M] = t.split(':').map(Number);
    return `${H < 12 ? '오전' : '오후'} ${H % 12 || 12}시${M ? ` ${M}분` : ''}`;
  };
  const won = n => Number(n || 0).toLocaleString('ko-KR') + '원';
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400e3);
  const digits = v => String(v || '').replace(/\D/g, '');
  const validPhone = v => /^0\d{8,10}$/.test(digits(v));
  const prettyPhone = v => {
    const d = digits(v).slice(0, 11);
    if (d.length < 4) return d;
    if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  };
  const STATUS = {
    new: ['접수', '매장에서 확인하고 있어요.'],
    confirmed: ['예약 확정', '픽업 날짜에 맞춰 준비해 둘게요.'],
    done: ['픽업 완료', '찾아 주셔서 고맙습니다.'],
    cancelled: ['취소됨', '취소된 예약이에요.'],
  };
  /* 계좌이체로 받는 경우에는 입금 진행 상황을 먼저 보여 줍니다 */
  const statusOf = r => {
    if (r.status === 'new' && r.payMode === 'transfer') {
      if (r.paid) return ['입금 확인', '입금을 확인했어요. 곧 예약을 확정할게요.'];
      if (r.payClaimed) return ['입금 확인 중', '매장에서 입금을 확인하고 있어요.'];
      return ['입금 대기', '아래 계좌로 입금하면 예약이 확정돼요.'];
    }
    return STATUS[r.status] || STATUS.new;
  };

  const post = async (path, body) => {
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    } catch (e) {
      return { ok: false, code: 'network', message: '인터넷 연결을 확인하고 다시 시도해 주세요.' };
    }
    try { return await res.json(); } catch (e) {
      return { ok: false, code: 'server', message: '잠시 문제가 생겼어요. 조금 뒤에 다시 시도하거나 전화로 문의해 주세요.' };
    }
  };

  const query = new URLSearchParams(location.search);
  const wantPreview = query.has('preview');
  const wantDate = query.get('date') || '';   // 메인 화면에서 날짜를 누르고 온 경우

  /* 영어·중국어·일본어 안내 페이지에서 넘어온 손님에게는 단계마다 그 언어로 짧은 풀이를 붙여요 (?lang=en|zh|ja) */
  const HINTS = {
    en: {
      note: 'This booking form is in Korean. We’ve added English hints under each step.', back: 'Back to the English guide',
      date: 'Pickup date', time: 'Pickup time', qty: 'Number of cakes', who: 'Your details',
      name: 'Name', phone: 'Korean mobile number (010…)', memo: 'Requests (optional)',
      agree: 'Tick to agree to the use of your details for this booking (required)', submit: '예약 신청하기 = Submit booking',
      done: 'Booking received. Transfer the amount shown within 24 hours, then tap 입금했어요 (I’ve paid). We confirm your booking once the payment arrives.',
      lookup: 'Check or cancel with the name and number you booked with',
    },
    zh: {
      note: '预订页面是韩文的，每个步骤下方都附有中文提示。', back: '返回中文说明',
      date: '取货日期', time: '取货时间', qty: '蛋糕数量', who: '预订人信息',
      name: '姓名', phone: '韩国手机号（010…）', memo: '备注（选填）',
      agree: '勾选即同意为此次预订使用个人信息（必选）', submit: '예약 신청하기 = 提交预订',
      done: '预订已收到。请在24小时内转账下方显示的金额，然后点“입금했어요”（我已付款）。我们确认到账后预订就正式成立。',
      lookup: '用预订时填写的姓名和手机号查询或取消',
    },
    ja: {
      note: '予約フォームは韓国語です。各ステップの下に日本語の案内を添えています。', back: '日本語の案内に戻る',
      date: '受け取り日', time: '受け取り時間', qty: 'ケーキの個数', who: 'ご予約者の情報',
      name: 'お名前', phone: '韓国の携帯電話番号（010…）', memo: 'ご要望（任意）',
      agree: 'チェックすると予約のための個人情報利用に同意します（必須）', submit: '예약 신청하기 = 予約する',
      done: '予約を受け付けました。24時間以内に表示された金額を振り込み、「입금했어요」（振り込みました）をタップしてください。入金を確認したら予約が確定します。',
      lookup: '予約時のお名前と電話番号で確認・キャンセルできます',
    },
  };
  const HL = HINTS[query.get('lang')] ? query.get('lang') : '';
  const H = HINTS[HL];
  const hint = (text, cls = 'x-hint') => { const el = document.createElement('span'); el.className = cls; el.lang = HL; el.textContent = text; return el; };
  const applyHints = () => {
    if (!H) return;
    const note = document.createElement('p');
    note.className = 'x-langnote';
    note.lang = HL;
    const b = document.createElement('b'); b.textContent = H.note;
    const a = document.createElement('a'); a.href = `/${HL}/xmas#book`; a.textContent = H.back;
    note.append(b, a);
    const lead = document.getElementById('xLead');
    if (lead) lead.after(note);
    [['#xStepDate', H.date], ['#xStepTime', H.time], ['#xStepQty', H.qty], ['#xStepWho', H.who]].forEach(([sel, text]) => {
      const t = document.querySelector(sel + ' .x-step-t');
      if (t) t.append(hint(text));
    });
    [['x-name', H.name], ['x-phone', H.phone], ['x-memo', H.memo], ['l-name', H.name], ['l-phone', H.phone]].forEach(([id, text]) => {
      const label = document.querySelector(`label[for="${id}"]`);
      if (label) label.append(hint(text));
    });
    const agree = document.querySelector('.x-agree .check span');
    if (agree) agree.append(hint(H.agree));
    const submitBtn = document.getElementById('xSubmit');
    if (submitBtn) { const p = document.createElement('p'); p.className = 'x-hint-btn'; p.lang = HL; p.textContent = H.submit; submitBtn.after(p); }
    const lookTitle = document.getElementById('lookupTitle');
    if (lookTitle) lookTitle.append(hint(H.lookup));
  };
  const POSTER_START = '2026-12-07';           // 포스터에 적힌 예약 시작일
  let cfg = null;
  const sel = { qty: {}, date: '', time: '' };
  /* 예약 단계 통계 (관리자 KPI의 '예약까지 가는 길') — 같은 단계는 한 번만 셉니다 */
  const tr = name => { try { if (window.DMB && window.DMB.track) window.DMB.track(name, true); } catch (e) { /* 무시 */ } };

  /* 이 기기에서 마지막으로 예약한 분의 이름·연락처 (다음에 다시 적지 않아도 되게 기기에만 저장) */
  const ME_KEY = 'dmb-xmas-me';
  const readMe = () => {
    try {
      const me = JSON.parse(localStorage.getItem(ME_KEY) || 'null');
      return me && me.name && validPhone(me.phone) ? { name: String(me.name), phone: digits(me.phone) } : null;
    } catch (e) { return null; }
  };
  const saveMe = me => { try { localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch (e) { /* 무시 */ } };

  const els = {
    status: $('#xStatus'), cakes: $('#xCakes'), ribbon: $('#xRibbon'), lead: $('#xLead'), mine: $('#xMine'),
    state: $('#xState'), stateTitle: $('#xStateTitle'), stateText: $('#xStateText'), stateBtns: $('#xStateBtns'),
    composer: $('#xComposer'), form: $('#xForm'), products: $('#xProducts'), maxNote: $('#xMaxNote'),
    dates: $('#xDates'), dateNote: $('#xDateNote'), times: $('#xTimes'),
    stepDate: $('#xStepDate'), stepTime: $('#xStepTime'), stepQty: $('#xStepQty'), stepWho: $('#xStepWho'),
    sticky: $('#xSticky'), stickyText: $('#xStickyText'), stickyTotal: $('#xStickyTotal'), stickyBtn: $('#xStickyBtn'),
    sum: $('#xSum'), total: $('#xTotal'), payNote: $('#xPayNote'),
    err: $('#xErr'), submit: $('#xSubmit'), done: $('#xDone'),
    lookup: $('#xLookup'), lookupBtn: $('#xLookupBtn'), lookupErr: $('#xLookupErr'), results: $('#xResults'),
  };

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = () => matchMedia('(max-width: 900px)').matches;
  /* 다음에 할 일이 있는 곳으로 화면을 옮깁니다 */
  const goTo = (el, block = 'start') => { if (el) el.scrollIntoView({ block, behavior: calm ? 'auto' : 'smooth' }); };

  const payGuide = () => {
    const e = cfg.event;
    return e.payMode === 'transfer'
      ? `예약 신청 후 ${e.payHours}시간 안에 아래 계좌로 입금해 주세요. 매장에서 입금을 확인하면 예약이 확정돼요.`
      : e.payNote || '';
  };

  /* 입금 계좌: '신한은행 110-… 이승준(…)'을 은행·계좌번호·예금주로 나눠 보여 주고, 복사는 계좌번호만 */
  const splitAcct = text => {
    const m = String(text || '').match(/\d[\d\s-]{6,}\d/);
    if (!m) return { bank: '', number: '', owner: '', all: String(text || '').trim() };
    return { bank: text.slice(0, m.index).trim(), number: m[0].trim(), owner: text.slice(m.index + m[0].length).trim(), all: text.trim() };
  };
  const renderAcct = () => {
    const e = cfg.event;
    const on = e.payMode === 'transfer' && !!e.bank;
    $$('[data-x-acct]').forEach(box => {
      box.hidden = !on;
      if (!on) return;
      const a = splitAcct(e.bank);
      $('[data-x-acct-bank]', box).textContent = a.number ? a.bank : '';
      $('[data-x-acct-main]', box).textContent = a.number || a.all;
      const owner = $('[data-x-acct-owner]', box);
      owner.textContent = a.owner ? `예금주 ${a.owner}` : '';
      owner.hidden = !a.owner;
      box.dataset.copy = a.number || a.all;
    });
  };
  $$('[data-x-acct-copy]').forEach(btn => btn.addEventListener('click', async () => {
    const box = btn.closest('[data-x-acct]');
    const msg = $('[data-x-acct-msg]', box);
    const ok = await copyText(box.dataset.copy || $('[data-x-acct-main]', box).textContent.replace(/^[^\d]*/, ''));
    msg.textContent = ok ? '계좌번호를 복사했어요.' : '복사가 안 되면 직접 적어 주세요.';
  }));

  /* ---------- 위쪽 안내 ---------- */
  const renderHero = () => {
    const e = cfg.event;
    const t = cfg.today;
    const text = {
      before: () => { const n = daysBetween(t, e.reserveStart); return `${longDate(e.reserveStart)}부터 예약을 받아요 · ${n}일 남았어요`; },
      open: () => { const n = daysBetween(t, e.reserveEnd); return n > 0 ? `지금 예약을 받고 있어요 · 마감까지 ${n}일` : '지금 예약을 받고 있어요 · 오늘 마감해요'; },
      pickup: () => `사전예약은 마감됐어요 · 픽업은 ${longDate(e.pickupEnd)}까지`,
      ended: () => '올해 크리스마스 예약은 끝났어요',
      off: () => '지금은 예약을 받지 않아요',
    }[cfg.phase]();
    els.status.textContent = text;
    els.status.className = 'x-status is-' + cfg.phase;
    const closing = $('#xClosing');
    if (closing) closing.hidden = !['before', 'open'].includes(cfg.phase);
    /* 포스터에 적힌 날짜보다 먼저 예약을 받는 동안에만 보여 주는 안내 */
    $$('[data-x-early]').forEach(el => { el.hidden = !(cfg.phase === 'open' && t < POSTER_START); });
    if (e.cancelDays !== undefined) $$('[data-x-cancel-days]').forEach(el => { el.textContent = e.cancelDays; });
    const ret = $('#xRetention');
    if (ret && e.retentionDays) ret.textContent = e.retentionDays;
    const guide = payGuide();
    if (guide) { els.payNote.textContent = guide; $('#xPayNote2').textContent = guide; }
    els.lead.textContent = e.payMode === 'transfer'
      ? `받으실 날짜와 시간을 고르고 연락처를 남기면 예약 신청이 끝나요. 신청한 뒤 ${e.payHours}시간 안에 입금하시면 매장에서 확인하고 예약을 확정해요.`
      : '받으실 날짜와 시간을 고르고 연락처를 남기면 예약 신청이 끝나요. 매장에서 확인한 뒤 예약을 확정하고, 결제는 픽업할 때 하시면 돼요.';
    renderAcct();
    const notice = $('#xNotice');
    if (e.notice) { notice.textContent = e.notice; notice.hidden = false; }
    if (e.title) document.title = `${e.title} | 디어 마이 베이커리`;
  };

  const renderCakes = () => {
    if (!cfg.products.length) return;
    els.cakes.replaceChildren(...cfg.products.map(p =>
      h('article', { class: 'x-cake' },
        h('div', { class: 'stamp' },
          h('figure', { class: 'ph t-blush' },
            p.image ? h('img', { class: 'photo', src: p.image, alt: p.name, loading: 'lazy' }) : h('img', { class: 'ill', src: '/images/ill/strawberry-cake.svg', alt: '' }))),
        h('div', { class: 'x-cake-txt' },
          h('h3', null, p.name),
          p.spec && h('p', { class: 'x-spec' }, p.spec),
          h('p', { class: 'x-price' }, won(p.price)),
          p.desc && h('p', null, p.desc)))));
    els.cakes.classList.toggle('is-many', cfg.products.length > 1);
  };

  /* ---------- 예약 폼 ---------- */
  const totalQty = () => Object.values(sel.qty).reduce((s, n) => s + n, 0);
  const totalAmount = () => cfg.products.reduce((s, p) => s + (sel.qty[p.id] || 0) * p.price, 0);
  const usableDates = () => cfg.dates.filter(d => d.state === 'open' || d.state === 'few');

  /* 1. 픽업 날짜: 요일·날짜·남은 수량이 보이는 카드 */
  const markDates = () => $$('.x-date', els.dates).forEach(b => {
    const on = b.dataset.date === sel.date;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  const renderDates = () => {
    const usable = usableDates();
    if (sel.date && !usable.some(d => d.date === sel.date)) sel.date = '';
    const cells = [];
    let month = 0;
    cfg.dates.forEach(d => {
      const info = window.DMB.dateInfo(d);
      if (info.m !== month) { month = info.m; cells.push(h('span', { class: 'x-month', 'aria-hidden': 'true' }, `${info.m}월`)); }
      const cell = window.DMB.dateCell('button', d, info);
      cell.type = 'button';
      cell.setAttribute('role', 'radio');
      cell.dataset.date = d.date;
      cell.disabled = !info.ok;
      cell.addEventListener('click', () => {
        tr('pick');
        const firstPick = !sel.time;
        sel.date = d.date;
        showErr('');
        markDates();
        renderSummary();
        if (firstPick && narrow()) goTo(els.stepTime);
      });
      cells.push(cell);
    });
    els.dates.replaceChildren(...cells);
    markDates();
    const first = cfg.dates[0].date;
    const last = cfg.dates[cfg.dates.length - 1].date;
    const hasClosed = cfg.dates.some(d => d.state === 'closed');
    els.dateNote.textContent = usable.length
      ? `${md(first)}부터 ${md(last)} 사이에서 받으실 날을 골라 주세요.${hasClosed ? ' ‘휴무’인 날은 쉬어요.' : ''}`
      : `지금 예약할 수 있는 날짜가 없어요. 전화(${cfg.tel})로 문의해 주세요.`;
  };

  /* 2. 픽업 시간: 오전·오후로 나눠 보여 줍니다 */
  const timeLabel = t => {
    const [H, M] = t.split(':').map(Number);
    return M ? `${H % 12 || 12}:${String(M).padStart(2, '0')}` : `${H % 12 || 12}시`;
  };
  const markTimes = () => $$('.x-time', els.times).forEach(b => {
    const on = b.dataset.time === sel.time;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  const renderTimes = () => {
    const button = t => h('button', {
      type: 'button', role: 'radio', class: 'x-time', 'data-time': t, 'aria-label': longTime(t),
      onclick: () => {
        const firstPick = !els.form.elements.name.value.trim();
        sel.time = t;
        showErr('');
        markTimes();
        renderSummary();
        if (firstPick && narrow()) goTo(els.stepQty);
      },
    }, timeLabel(t));
    const am = cfg.times.filter(t => Number(t.slice(0, 2)) < 12);
    const pm = cfg.times.filter(t => Number(t.slice(0, 2)) >= 12);
    els.times.replaceChildren(...[['오전', am], ['오후', pm]].filter(g => g[1].length).map(([name, list]) =>
      h('div', { class: 'x-time-group' },
        h('span', { class: 'x-time-ap', 'aria-hidden': 'true' }, name),
        h('div', { class: 'x-time-list' }, list.map(button)))));
    markTimes();
  };

  /* 3. 케이크 수량 */
  const renderProducts = () => {
    const max = cfg.event.maxPerOrder;
    els.products.replaceChildren(...cfg.products.map(p => {
      const n = sel.qty[p.id] || 0;
      const change = d => {
        if (d > 0 && totalQty() >= max) return showErr(`한 번에 ${max}개까지 예약할 수 있어요. 더 필요하면 전화로 문의해 주세요.`);
        sel.qty[p.id] = Math.max(0, n + d);
        showErr('');
        renderProducts();
        renderSummary();
      };
      return h('div', { class: 'x-prod' + (n ? ' is-on' : '') },
        p.image && h('img', { class: 'x-prod-ph', src: p.image, alt: '', width: 64, height: 64, loading: 'lazy' }),
        h('div', { class: 'x-prod-txt' },
          h('b', null, p.name),
          p.spec && h('span', null, p.spec)),
        h('span', { class: 'x-prod-price' }, won(p.price)),
        h('div', { class: 'x-stepper', role: 'group', 'aria-label': `${p.name} 수량` },
          h('button', { type: 'button', 'aria-label': '하나 빼기', disabled: n === 0, onclick: () => change(-1) }, '−'),
          h('output', { 'aria-live': 'polite' }, n),
          h('button', { type: 'button', 'aria-label': '하나 더', disabled: totalQty() >= max, onclick: () => change(1) }, '+')));
    }));
    els.maxNote.textContent = `한 번에 ${max}개까지 예약할 수 있어요. 더 많이 필요하면 전화로 문의해 주세요.`;
  };

  /* 아직 비어 있는 첫 항목: [종류, 안내 문장, 아래 고정 버튼에 쓸 말, 화면을 옮길 곳] */
  const nextMissing = () => {
    const f = els.form.elements;
    if (!sel.date) return ['date', '픽업 날짜를 골라 주세요', '날짜 고르기', els.stepDate];
    if (!sel.time) return ['time', '픽업 시간을 골라 주세요', '시간 고르기', els.stepTime];
    if (!totalQty()) return ['qty', '케이크 수량을 골라 주세요', '수량 고르기', els.stepQty];
    if (!f.name.value.trim()) return ['name', '예약하시는 분 이름을 적어 주세요', '이름 적기', f.name];
    if (!validPhone(f.phone.value)) return ['phone', '휴대전화 번호를 정확히 적어 주세요', '연락처 적기', f.phone];
    if (!f.agree.checked) return ['agree', '개인정보 수집·이용에 동의해 주세요', '예약 신청하기', f.agree];
    return null;
  };

  /* 단계마다 고른 내용을 제목 옆에 보여 주고, 끝난 단계는 체크로 바꿉니다 */
  const renderSteps = () => {
    const f = els.form.elements;
    const picked = {
      date: sel.date ? longDate(sel.date) : '',
      time: sel.time ? longTime(sel.time) : '',
      qty: totalQty() ? `${totalQty()}개` : '',
      who: f.name.value.trim() && validPhone(f.phone.value) ? f.name.value.trim() : '',
    };
    [['date', els.stepDate], ['time', els.stepTime], ['qty', els.stepQty], ['who', els.stepWho]].forEach(([k, step]) => {
      step.classList.toggle('is-done', !!picked[k]);
      $('[data-picked]', step).textContent = picked[k];
    });
  };

  const renderSummary = () => {
    const f = els.form.elements;
    const chosen = cfg.products.filter(p => sel.qty[p.id]);
    const row = (k, v, empty) => h('div', { class: v ? '' : 'is-empty' }, h('dt', null, k), h('dd', null, v || empty));
    els.sum.replaceChildren(
      row('픽업 날짜', sel.date && longDate(sel.date), '날짜를 골라 주세요'),
      row('픽업 시간', sel.time && longTime(sel.time), '시간을 골라 주세요'),
      row('케이크', chosen.map(p => `${p.name} × ${sel.qty[p.id]}`).join(', '), '수량을 골라 주세요'),
      row('예약자', [f.name.value.trim(), prettyPhone(f.phone.value)].filter(Boolean).join(' · '), '이름과 연락처를 적어 주세요'));
    els.total.textContent = won(totalAmount());
    els.stickyTotal.textContent = won(totalAmount());
    const miss = nextMissing();
    els.stickyText.classList.remove('is-err');
    els.stickyText.textContent = miss && ['date', 'time', 'qty'].includes(miss[0])
      ? miss[1]
      : `${md(sel.date)} ${longTime(sel.time)} · 케이크 ${totalQty()}개`;
    els.stickyBtn.textContent = miss ? miss[2] : '예약 신청하기';
    renderSteps();
  };

  const showErr = msg => {
    els.err.textContent = msg || '';
    if (msg) { els.stickyText.textContent = msg; els.stickyText.classList.add('is-err'); }
  };
  const setComposing = on => {
    els.sticky.hidden = !on;
    document.body.classList.toggle('x-composing', on);
  };
  const setBusy = on => {
    [els.submit, els.stickyBtn].forEach(b => { b.disabled = on; });
    if (on) [els.submit, els.stickyBtn].forEach(b => { b.textContent = '예약을 넣고 있어요…'; });
    else { els.submit.textContent = '예약 신청하기'; renderSummary(); }
  };

  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      try {
        const ta = h('textarea', { readonly: true, style: 'position:fixed;opacity:0' });
        ta.value = text;
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) { return false; }
    }
  };

  const itemsText = r => r.items.map(i => `${i.name} × ${i.qty}`).join(', ');

  /* 계좌이체로 받을 때: 입금 순서, 계좌, '입금했어요' 버튼 */
  const dueText = r => {
    const due = new Date(r.payDue + 9 * 3600e3);
    const H = due.getUTCHours(), M = due.getUTCMinutes();
    return `${due.getUTCMonth() + 1}월 ${due.getUTCDate()}일(${DOW[due.getUTCDay()]}) ${H < 12 ? '오전' : '오후'} ${H % 12 || 12}시${M ? ` ${M}분` : ''}`;
  };
  const bankBox = (r, who, onUpdate) => {
    if (!r.bank || r.paid) return null;
    const acct = splitAcct(r.bank);
    const msg = h('p', { class: 'toast', role: 'status' });
    const acctCard = h('div', { class: 'x-bank-acct' },
      h('span', { class: 'x-bank-name' }, acct.number ? acct.bank : '입금 계좌'),
      h('b', null, acct.number || acct.all),
      acct.owner && h('span', { class: 'x-bank-owner' }, `예금주 ${acct.owner}`),
      h('button', { class: 'x-acct-copy', type: 'button', onclick: async () => { msg.textContent = (await copyText(acct.number || acct.all)) ? '계좌번호를 복사했어요.' : '복사가 안 되면 직접 적어 주세요.'; } }, '계좌번호 복사'));
    if (r.payClaimed) {
      return h('div', { class: 'x-bank is-claimed' },
        h('b', { class: 'x-bank-title' }, '입금 확인을 기다리고 있어요'),
        h('p', null, `입금하신 ${won(r.amount)}을 매장에서 확인하면 예약이 확정돼요.`),
        acctCard, msg);
    }
    const paidBtn = h('button', { class: 'btn btn-pine', type: 'button', onclick: async ev => {
      ev.target.disabled = true;
      const res = await post('/api/xmas/paid', { ...who, code: r.code });
      if (res.ok && res.reservation) return onUpdate(res.reservation);
      msg.textContent = res.message || '알리지 못했어요. 잠시 뒤에 다시 눌러 주세요.';
      ev.target.disabled = false;
    } }, '입금했어요');
    return h('div', { class: 'x-bank' },
      h('b', { class: 'x-bank-title' }, '입금하면 예약이 확정돼요'),
      h('ol', { class: 'x-bank-steps' },
        h('li', null,
          h('p', null, h('b', null, won(r.amount)), '을 아래 계좌로 보내 주세요. ', h('span', { class: 'x-due' }, `${dueText(r)}까지`)),
          acctCard),
        h('li', null, h('p', null, '보내신 뒤 ‘입금했어요’를 눌러 알려 주세요.'), paidBtn),
        h('li', null, h('p', null, '매장에서 입금을 확인하면 예약이 확정돼요.'))),
      msg);
  };

  const showDone = (r, who) => {
    const summary = [
      '[디어 마이 베이커리 크리스마스 케이크 예약]',
      `예약번호: ${r.code}`,
      `픽업: ${longDate(r.date)} ${longTime(r.time)}`,
      `케이크: ${itemsText(r)}`,
      `합계: ${won(r.amount)}`,
      '매장: 고양시 일산동구 위시티로 75 풍산트윈시티 1동 103호',
      `문의: ${cfg.tel}`,
    ].join('\n');
    const toast = h('p', { class: 'toast', role: 'status' });
    fill(els.done,
      H && h('p', { class: 'x-langnote', lang: HL }, h('b', null, H.done)),
      h('p', { class: 'x-merry' }, 'Thank you'),
      h('h3', null, '예약이 접수됐어요'),
      h('p', null, r.payMode === 'transfer'
        ? (r.payClaimed
          ? `${r.name}님, 입금했다고 알려 주셔서 고맙습니다. 매장에서 입금을 확인하면 예약이 확정돼요. 진행 상황은 예약 조회에서 볼 수 있어요.`
          : `${r.name}님, 예약해 주셔서 고맙습니다. 아래 순서대로 입금하시면 예약이 확정돼요.`)
        : `${r.name}님, 예약해 주셔서 고맙습니다. 매장에서 확인한 뒤 예약을 확정해요. 진행 상황은 예약 조회에서 볼 수 있어요.`),
      h('dl', { class: 'x-sum x-sum-done' },
        h('div', null, h('dt', null, '예약번호'), h('dd', { class: 'x-code' }, r.code)),
        h('div', null, h('dt', null, '픽업'), h('dd', null, `${longDate(r.date)} ${longTime(r.time)}`)),
        h('div', null, h('dt', null, '케이크'), h('dd', null, itemsText(r))),
        h('div', null, h('dt', null, '합계'), h('dd', null, won(r.amount))),
        r.memo && h('div', null, h('dt', null, '요청사항'), h('dd', null, r.memo))),
      r.payMode === 'transfer' ? bankBox(r, who, next => showDone(next, who)) : cfg.event.payNote && h('p', { class: 'small' }, cfg.event.payNote),
      h('div', { class: 'btns' },
        h('button', { class: 'btn btn-navy', type: 'button', onclick: async () => { toast.textContent = (await copyText(summary)) ? '예약 내용을 복사했어요.' : '복사가 안 되면 화면을 캡처해 주세요.'; } }, '예약 내용 복사하기'),
        h('a', { class: 'btn btn-line', href: '#lookup' }, '예약 조회로 가기')),
      toast,
      h('p', { class: 'small' }, '이 화면을 닫아도 괜찮아요. 예약 조회에서 이름과 휴대전화 번호로 언제든 다시 볼 수 있어요.'));
    els.composer.hidden = true;
    setComposing(false);
    els.ribbon.hidden = true;
    els.mine.hidden = true;
    els.done.hidden = false;
    els.done.scrollIntoView({ block: 'start' });
    els.done.focus({ preventScroll: true });
  };

  const submit = async ev => {
    ev.preventDefault();
    tr('pick'); tr('form'); tr('submit');
    const miss = nextMissing();
    if (miss) {
      showErr(miss[1] + '.');
      goTo(miss[3], 'center');
      if (miss[3].focus) miss[3].focus({ preventScroll: true });
      return;
    }
    const f = els.form.elements;
    const who = { name: f.name.value.trim(), phone: digits(f.phone.value) };
    setBusy(true);
    showErr('');
    const res = await post('/api/xmas/reserve', {
      ...who,
      memo: f.memo.value.trim(),
      date: sel.date,
      time: sel.time,
      items: cfg.products.filter(p => sel.qty[p.id]).map(p => ({ id: p.id, qty: sel.qty[p.id] })),
      agree: f.agree.checked,
      website: f.website.value,
    });
    setBusy(false);
    if (res.ok && res.reservation) {
      saveMe(who);
      els.lookup.elements.name.value = who.name;
      els.lookup.elements.phone.value = prettyPhone(who.phone);
      els.results.replaceChildren(resultCard(res.reservation, who));
      showDone(res.reservation, who);
      return;
    }
    showErr(res.message || '예약을 넣지 못했어요. 다시 시도해 주세요.');
    if (res.code === 'full' || res.code === 'date') {
      /* 그 사이 마감된 날짜가 있을 수 있어 날짜 현황을 새로 받아요 */
      cfg = await window.DMB.reloadXmas();
      renderDates();
      renderSummary();
      goTo(els.stepDate);
    }
  };

  /* ---------- 예약 받는 상태에 따라 보여 줄 화면 ---------- */
  const renderReserve = () => {
    const e = cfg.event;
    const canShowForm = cfg.products.length && cfg.dates.length && cfg.times.length;
    const live = cfg.ready && (cfg.phase === 'open' || cfg.preview);
    const demo = !live && wantPreview && canShowForm;
    if ((live || demo) && canShowForm) {
      els.state.hidden = true;
      els.composer.hidden = false;
      setComposing(true);
      if (cfg.preview) els.ribbon.textContent = '관리자 미리보기예요. 아직 오픈 전이지만 테스트 예약을 넣어 볼 수 있어요. 테스트한 예약은 관리자 화면에서 지워 주세요.';
      else if (demo) els.ribbon.textContent = '미리보기 화면이에요. 예약 폼이 어떻게 보이는지 확인하는 용도라서 실제로 접수되지는 않아요.';
      els.ribbon.hidden = !(cfg.preview || demo);
      if (cfg.products.length === 1 && !totalQty()) sel.qty[cfg.products[0].id] = 1;
      /* 메인 화면에서 날짜를 누르고 왔으면 그 날짜를 골라 둡니다 */
      const fromMain = !sel.date && usableDates().some(d => d.date === wantDate);
      if (fromMain) sel.date = wantDate;
      /* 이 기기에서 예약한 적이 있으면 이름과 연락처를 채워 둡니다 */
      const me = readMe();
      const f = els.form.elements;
      if (me && !f.name.value && !f.phone.value) { f.name.value = me.name; f.phone.value = prettyPhone(me.phone); }
      renderDates();
      renderTimes();
      renderProducts();
      renderSummary();
      if (fromMain) setTimeout(() => goTo(els.stepDate), 80);
      return;
    }
    els.composer.hidden = true;
    setComposing(false);
    els.ribbon.hidden = true;
    els.state.hidden = false;
    const contact = [
      h('a', { class: 'btn btn-navy', href: `tel:${cfg.tel}` }, `전화 ${cfg.tel}`),
      h('a', { class: 'btn btn-line', href: 'https://pf.kakao.com/_ZlxjxnG/chat', target: '_blank', rel: 'noopener' }, '카카오톡 채널'),
    ];
    const view = {
      before: [`${longDate(e.reserveStart)}부터 예약을 받아요`, '예약이 열리면 이 자리에서 날짜와 시간을 골라 바로 신청할 수 있어요. 그 전에 궁금한 점은 전화나 카카오톡 채널로 물어봐 주세요.', contact],
      open: ['온라인 예약을 준비하고 있어요', '곧 이 자리에서 예약할 수 있어요. 급하시면 전화나 카카오톡 채널로 예약해 주세요.', contact],
      pickup: ['사전예약이 마감됐어요', `예약하신 케이크는 ${longDate(e.pickupEnd)}까지 고르신 날짜에 찾아가시면 돼요. 남은 수량이 궁금하면 매장으로 문의해 주세요.`, [h('a', { class: 'btn btn-navy', href: '#lookup' }, '내 예약 조회하기'), contact[0]]],
      ended: ['올해 크리스마스 예약은 끝났어요', '예약해 주신 모든 분께 고맙습니다. 딸기 케이크는 딸기철 동안 계속 주문할 수 있어요.', [h('a', { class: 'btn btn-navy', href: '/order' }, '케이크 주문 안내 보기')]],
      off: ['지금은 예약을 받지 않아요', '예약 일정이 정해지면 이곳과 인스타그램에 알려 드릴게요.', contact],
    }[cfg.phase];
    els.stateTitle.textContent = view[0];
    els.stateText.textContent = view[1];
    els.stateBtns.replaceChildren(...view[2]);
  };

  /* ---------- 예약 조회·취소 ---------- */
  const resultCard = (r, who) => {
    const [label, hint] = statusOf(r);
    const msg = h('p', { class: 'x-err', role: 'alert' });
    const actions = h('div', { class: 'btns' });
    const askCancel = () => {
      actions.replaceChildren(
        h('span', { class: 'x-ask' }, '이 예약을 취소할까요?'),
        h('button', { class: 'btn btn-berry', type: 'button', onclick: doCancel }, '네, 취소할게요'),
        h('button', { class: 'btn btn-line', type: 'button', onclick: resetActions }, '아니요'));
    };
    const resetActions = () => {
      fill(actions,
        r.cancellable
          ? h('button', { class: 'btn btn-line', type: 'button', onclick: askCancel }, '예약 취소하기')
          : (r.status === 'new' || r.status === 'confirmed') && h('span', { class: 'small' }, (r.paid || r.payClaimed)
            ? `입금하신 예약은 환불 안내를 위해 전화(${cfg.tel})로 취소해 주세요.`
            : `직접 취소할 수 있는 기간이 지났어요. 바꾸거나 취소하려면 전화(${cfg.tel})로 문의해 주세요.`));
    };
    const doCancel = async () => {
      actions.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const res = await post('/api/xmas/cancel', { ...who, code: r.code });
      if (res.ok && res.reservation) return card.replaceWith(resultCard(res.reservation, who));
      msg.textContent = res.message || '취소하지 못했어요. 전화로 문의해 주세요.';
      resetActions();
    };
    resetActions();
    const payState = r.status === 'new' && r.payMode === 'transfer' ? (r.paid ? ' is-paid' : r.payClaimed ? ' is-claimed' : ' is-unpaid') : '';
    const card = h('article', { class: 'x-result is-' + r.status + payState },
      h('header', null,
        h('span', { class: 'x-badge' }, label),
        h('span', { class: 'x-code' }, r.code)),
      h('h3', null, `${longDate(r.date)} ${longTime(r.time)}`),
      h('p', null, `${itemsText(r)} · ${won(r.amount)}`),
      r.memo && h('p', { class: 'small' }, `요청사항: ${r.memo}`),
      hint && h('p', { class: 'small' }, hint),
      bankBox(r, who, next => card.replaceWith(resultCard(next, who))),
      actions, msg);
    return card;
  };

  let askedLookup = false;   // 손님이 직접 조회를 누른 뒤에는 자동으로 불러온 결과로 덮어쓰지 않아요
  const lookup = async ev => {
    ev.preventDefault();
    askedLookup = true;
    const f = els.lookup.elements;
    const who = { name: f.name.value.trim(), phone: digits(f.phone.value) };
    els.lookupErr.textContent = '';
    if (!who.name || !validPhone(who.phone)) {
      els.lookupErr.textContent = '예약할 때 적은 이름과 휴대전화 번호를 넣어 주세요.';
      return;
    }
    els.lookupBtn.disabled = true;
    els.lookupBtn.textContent = '찾고 있어요…';
    const res = await post('/api/xmas/lookup', who);
    els.lookupBtn.disabled = false;
    els.lookupBtn.textContent = '예약 조회하기';
    if (!res.ok) {
      els.lookupErr.textContent = res.message || '조회하지 못했어요. 잠시 뒤에 다시 시도해 주세요.';
      return;
    }
    if (!res.reservations.length) {
      els.results.replaceChildren(h('p', { class: 'x-empty' }, '이 이름과 번호로 들어온 예약이 없어요. 적은 내용을 다시 확인하거나 전화로 문의해 주세요.'));
      return;
    }
    els.results.replaceChildren(...res.reservations.map(r => resultCard(r, who)));
  };

  /* 이 기기에서 예약한 적이 있으면 따로 찾지 않아도 예약 상황을 먼저 보여 줍니다 */
  const showMine = async () => {
    const me = readMe();
    if (!me) return;
    const f = els.lookup.elements;
    if (!f.name.value) f.name.value = me.name;
    if (!f.phone.value) f.phone.value = prettyPhone(me.phone);
    if (!cfg.ready) return;
    const res = await post('/api/xmas/lookup', me);
    if (!res.ok || !res.reservations.length || !els.done.hidden || askedLookup) return;
    els.results.replaceChildren(...res.reservations.map(r => resultCard(r, me)));
    const active = res.reservations.filter(r => r.status === 'new' || r.status === 'confirmed');
    if (!active.length) return;
    const r = active[0];
    fill(els.mine,
      h('div', { class: 'x-mine-txt' },
        h('b', null, `${me.name}님, 예약하신 케이크가 있어요`),
        h('span', null, `${longDate(r.date)} ${longTime(r.time)} · ${statusOf(r)[0]}${active.length > 1 ? ` 외 ${active.length - 1}건` : ''}`)),
      h('a', { class: 'btn btn-line', href: '#lookup' }, '내 예약 보기'));
    els.mine.hidden = false;
  };

  /* ---------- 시작 ---------- */
  const phoneInputs = [els.form.elements.phone, els.lookup.elements.phone];
  phoneInputs.forEach(inp => inp.addEventListener('input', () => { inp.value = prettyPhone(inp.value); }));
  els.form.addEventListener('input', () => { if (cfg) { showErr(''); renderSummary(); } });
  els.form.addEventListener('change', () => { if (cfg) renderSummary(); });
  els.form.addEventListener('submit', submit);
  /* 이름이나 연락처를 적기 시작하면 '정보 입력'으로 셉니다 */
  ['name', 'phone'].forEach(n => { const el = els.form.elements[n]; if (el) el.addEventListener('input', () => tr('form'), { once: true }); });
  /* 이름을 적고 '다음'을 누르면 연락처 칸으로 */
  els.form.elements.name.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); els.form.elements.phone.focus(); }
  });
  /* 휴대폰 아래 고정 버튼: 남은 항목이 있으면 그 자리로 안내하고, 다 채웠으면 바로 신청합니다 */
  els.stickyBtn.addEventListener('click', () => {
    const miss = nextMissing();
    if (miss && miss[0] !== 'agree') {
      showErr('');
      renderSummary();
      const input = miss[0] === 'name' || miss[0] === 'phone';
      goTo(miss[3], input ? 'center' : 'start');
      if (input) miss[3].focus({ preventScroll: true });
      return;
    }
    if (els.form.requestSubmit) els.form.requestSubmit(); else els.submit.click();
  });
  els.lookup.addEventListener('submit', lookup);
  if ('IntersectionObserver' in window) {
    const submitWatcher = new IntersectionObserver(entries => { els.sticky.classList.toggle('is-away', entries[0].isIntersecting); });
    submitWatcher.observe(els.submit);
  }

  window.DMB.xmas.then(c => {
    cfg = c;
    renderHero();
    renderCakes();
    renderReserve();
    applyHints();
    showMine();
  });
}
