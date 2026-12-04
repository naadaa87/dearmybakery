/* 디어 마이 베이커리 — 관리자 화면 */
{
  const $ = (s, r = document) => r.querySelector(s);

  /* 화면 조각을 만드는 도구. 손님이 적은 글은 항상 글자로만 넣습니다. */
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };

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
  const addDays = (d, n) => {
    const t = new Date(d + 'T00:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  const dateRange = (a, b) => {
    const out = [];
    for (let d = a; d <= b && out.length < 62; d = addDays(d, 1)) out.push(d);
    return out;
  };
  const prettyPhone = v => {
    const d = String(v || '').replace(/\D/g, '');
    if (d.length < 9) return d;
    if (d.length === 9) return d.slice(0, 2) + '-' + d.slice(2, 5) + '-' + d.slice(5);
    if (d.length === 10) return d.startsWith('02') ? d.slice(0, 2) + '-' + d.slice(2, 6) + '-' + d.slice(6) : d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  };
  const stamp = ms => {
    const t = new Date(ms + 9 * 3600e3);
    return `${t.getUTCMonth() + 1}.${t.getUTCDate()} ${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
  };
  const itemsText = r => r.items.map(i => `${i.name} × ${i.qty}`).join(', ');

  const STATUS = { new: '접수', confirmed: '확정', done: '픽업 완료', cancelled: '취소' };
  const PHASE = { off: '예약 받기 꺼짐', before: '오픈 전', open: '예약 받는 중', pickup: '예약 마감 · 픽업 진행', ended: '행사 종료' };

  const app = $('#app');
  const hdAct = $('#hdAct');
  const toastEl = $('#toast');
  let toastTimer;
  const toast = msg => {
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-on'), 2600);
  };

  const S = { cfg: null, rows: [], times: [], today: '', phase: '', tel: '', tab: location.hash === '#inquiries' ? 'inq' : location.hash === '#kpi' ? 'kpi' : location.hash === '#menu' ? 'menu' : 'list', menu: null, menuDraft: null, menuDirty: false, menuOpen: null, date: 'all', status: 'active', q: '', inq: [], inqFilter: 'new', notify: null };

  const api = async (method, path, body) => {
    let res;
    try {
      res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    } catch (e) {
      return { ok: false, code: 'network', message: '인터넷 연결을 확인하고 다시 시도해 주세요.' };
    }
    let data;
    try { data = await res.json(); } catch (e) { data = { ok: false, code: 'server', message: '잠시 문제가 생겼어요. 조금 뒤에 다시 시도해 주세요.' }; }
    if (res.status === 401 && data.code === 'unauthorized') viewLogin('로그인 시간이 지났어요. 다시 로그인해 주세요.');
    return data;
  };

  /* ---------- 첫 화면: 저장소 연결 전 / 비밀번호 만들기 / 로그인 ---------- */
  const card = (...kids) => h('section', { class: 'a-card a-narrow' }, ...kids);
  const show = (...nodes) => { app.replaceChildren(...nodes); window.scrollTo(0, 0); };

  const viewNoDb = () => {
    hdAct.hidden = true;
    show(card(
      h('h1', null, '예약 저장소를 아직 연결하지 않았어요'),
      h('p', null, '온라인 예약을 받으려면 Cloudflare에서 예약을 담아 둘 저장소(D1)를 한 번 연결해야 해요. 연결하기 전까지는 손님에게 “온라인 예약 준비 중”으로 보여요.'),
      h('ol', { class: 'a-steps' },
        h('li', null, 'Cloudflare 대시보드 → 저장소 및 데이터베이스 → D1에서 데이터베이스를 하나 만들어요. 이름은 dearmybakery로 하면 돼요.'),
        h('li', null, 'Workers & Pages → dearmybakery → 설정 → 바인딩에서 D1 데이터베이스를 추가하고, 변수 이름을 DB로 적어요.'),
        h('li', null, '배포 탭에서 가장 최근 배포를 다시 배포해요.'),
        h('li', null, '이 화면을 새로 고치면 관리자 비밀번호를 만드는 화면이 나와요.')),
      h('button', { class: 'a-btn', type: 'button', onclick: boot }, '다시 확인하기')));
  };

  const pwField = (id, label, auto) => h('label', { class: 'a-field', for: id }, h('span', null, label), h('input', { id, type: 'password', autocomplete: auto, maxlength: 100, required: true }));

  const viewSetup = () => {
    hdAct.hidden = true;
    const err = h('p', { class: 'a-err', role: 'alert' });
    const form = h('form', { class: 'a-form', novalidate: true, onsubmit: async ev => {
      ev.preventDefault();
      const a = $('#pw1').value, b = $('#pw2').value;
      if (a.length < 8) return void (err.textContent = '비밀번호는 8자 이상으로 정해 주세요.');
      if (a !== b) return void (err.textContent = '두 칸에 적은 비밀번호가 서로 달라요.');
      const res = await api('POST', '/api/admin/setup', { password: a });
      if (!res.ok) return void (err.textContent = res.message || '설정하지 못했어요.');
      toast('관리자 비밀번호를 만들었어요.');
      load();
    } },
      pwField('pw1', '새 비밀번호 (8자 이상)', 'new-password'),
      pwField('pw2', '한 번 더 입력', 'new-password'),
      err,
      h('button', { class: 'a-btn', type: 'submit' }, '비밀번호 만들고 시작하기'));
    show(card(
      h('h1', null, '관리자 비밀번호 만들기'),
      h('p', null, '처음 한 번만 하면 돼요. 이 비밀번호로 예약을 확인하고 설정을 바꿔요. 비밀번호를 만들어야 손님 예약도 받을 수 있어요.'),
      form));
    $('#pw1').focus();
  };

  const viewLogin = msg => {
    hdAct.hidden = true;
    const err = h('p', { class: 'a-err', role: 'alert' }, msg || '');
    const form = h('form', { class: 'a-form', novalidate: true, onsubmit: async ev => {
      ev.preventDefault();
      const res = await api('POST', '/api/admin/login', { password: $('#pw').value });
      if (!res.ok) return void (err.textContent = res.message || '로그인하지 못했어요.');
      load();
    } },
      pwField('pw', '관리자 비밀번호', 'current-password'),
      err,
      h('button', { class: 'a-btn', type: 'submit' }, '로그인'));
    show(card(h('h1', null, '관리자 로그인'), form));
    $('#pw').focus();
  };

  /* ---------- 데이터 ---------- */
  const active = r => r.status !== 'cancelled';
  const transfer = () => S.cfg && S.cfg.payMode === 'transfer';
  const needsPayCheck = r => transfer() && active(r) && r.payClaimedAt && !r.paid;
  const load = async quiet => {
    const res = await api('GET', '/api/admin/overview');
    if (!res.ok) {
      if (res.code !== 'unauthorized' && !quiet) toast(res.message || '불러오지 못했어요.');
      return false;
    }
    try { if (localStorage.getItem('dmb-staff') === null) localStorage.setItem('dmb-staff', '1'); } catch (e) { /* 무시 */ }
    const before = S.rows.length;
    const inqBefore = S.inq.length;
    Object.assign(S, { cfg: res.config, rows: res.reservations, times: res.times, today: res.today, phase: res.phase, tel: res.tel, inq: res.inquiries || [], notify: res.notify || null });
    if (res.purged) toast(`보관 기간이 지난 예약 ${res.purged}건의 이름과 연락처를 지웠어요.`);
    if (quiet && S.rows.length > before) toast(`새 예약이 ${S.rows.length - before}건 들어왔어요.`);
    else if (quiet && S.inq.length > inqBefore) toast(`새 문의가 ${S.inq.length - inqBefore}건 들어왔어요.`);
    viewDash();
    return true;
  };
  const replaceRow = r => {
    const i = S.rows.findIndex(x => x.id === r.id);
    if (i >= 0) S.rows[i] = r; else S.rows.push(r);
    S.rows.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.id - b.id);
  };

  /* ---------- 대시보드 ---------- */
  const viewDash = () => {
    hdAct.hidden = false;
    const rows = S.rows.filter(active);
    const sum = (list, f) => list.reduce((s, r) => s + f(r), 0);
    const todayRows = rows.filter(r => r.date === S.today);
    const tile = (label, value, sub, onclick) => h(onclick ? 'button' : 'div', { class: 'a-tile', type: onclick ? 'button' : null, onclick }, h('span', null, label), h('b', null, value), h('small', null, sub));
    const tiles = h('div', { class: 'a-tiles' },
      tile('받은 예약', `${rows.length}건`, `케이크 ${sum(rows, r => r.qty)}개`),
      tile('확인할 예약', `${rows.filter(r => r.status === 'new').length}건`, transfer() ? `입금 알림 ${rows.filter(needsPayCheck).length}건` : '눌러서 모아 보기', () => { Object.assign(S, { tab: 'list', status: 'new', date: 'all', q: '' }); viewDash(); }),
      tile('오늘 픽업', `${todayRows.length}건`, `케이크 ${sum(todayRows, r => r.qty)}개`, () => { Object.assign(S, { tab: 'list', status: 'active', date: S.today, q: '' }); viewDash(); }),
      tile('예약 금액', won(sum(rows, r => r.amount)), `결제 완료 ${rows.filter(r => r.paid).length}건`));

    const newInq = S.inq.filter(q => q.status === 'new').length;
    const tabs = [['list', '예약 목록'], ['inq', '문의', newInq], ['dates', '날짜별 현황'], ['menu', '메뉴'], ['kpi', 'KPI'], ['settings', '설정']];
    const tabBar = h('div', { class: 'a-tabs', role: 'tablist' }, tabs.map(([id, label, badge]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': S.tab === id ? 'true' : 'false', class: S.tab === id ? 'is-on' : '', onclick: () => {
        if (S.tab === 'menu' && id !== 'menu' && S.menuDirty && !window.confirm('저장하지 않은 메뉴 변경이 있어요. 저장하지 않고 다른 탭으로 갈까요?')) return;
        S.tab = id;
        viewDash();
      } },
        label, badge ? h('span', { class: 'a-badge', 'aria-label': `확인 전 ${badge}건` }, badge) : null)));

    const head = h('div', { class: 'a-top' },
      h('div', null,
        h('h1', null, S.cfg.title),
        h('p', { class: 'a-sub' }, `사전예약 ${md(S.cfg.reserveStart)} – ${md(S.cfg.reserveEnd)} · 픽업 ${md(S.cfg.pickupStart)} – ${md(S.cfg.pickupEnd)}`)),
      h('span', { class: 'a-phase is-' + S.phase }, PHASE[S.phase]));

    const body = S.tab === 'list' ? tabList() : S.tab === 'inq' ? tabInquiries() : S.tab === 'dates' ? tabDates() : S.tab === 'kpi' ? tabKpi() : S.tab === 'menu' ? tabMenu() : tabSettings();
    const y = window.scrollY;
    app.replaceChildren(head, tiles, tabBar, body);
    window.scrollTo(0, y);
  };

  /* ----- 예약 목록 ----- */
  const filtered = () => {
    const q = S.q.trim().toLowerCase().replace(/[\s-]/g, '');
    return S.rows.filter(r => {
      if (S.date !== 'all' && r.date !== S.date) return false;
      if (S.status === 'claim') { if (!needsPayCheck(r)) return false; }
      else if (S.status === 'active' ? !(r.status === 'new' || r.status === 'confirmed') : S.status !== 'all' && r.status !== S.status) return false;
      if (q && !(r.name.replace(/\s/g, '').toLowerCase().includes(q) || r.phone.includes(q) || r.code.toLowerCase().includes(q))) return false;
      return true;
    });
  };

  const smsLink = r => {
    const text = `[디어 마이 베이커리] ${r.name}님, 크리스마스 케이크 예약이 확정됐어요.\n픽업: ${longDate(r.date)} ${longTime(r.time)}\n${itemsText(r)} / ${won(r.amount)}\n문의 ${S.tel}`;
    return `sms:${r.phone}?&body=${encodeURIComponent(text)}`;
  };

  const rowCard = r => {
    const patch = async (body, okMsg) => {
      const res = await api('PATCH', `/api/admin/reservations/${r.id}`, body);
      if (!res.ok) { toast(res.message || '바꾸지 못했어요.'); return viewDash(); }
      replaceRow(res.reservation);
      toast(okMsg);
      viewDash();
    };
    const statusSel = h('select', { class: 'a-status is-' + r.status, 'aria-label': '예약 상태', onchange: ev => patch({ status: ev.target.value }, `${r.name}님 예약을 ‘${STATUS[ev.target.value]}’(으)로 바꿨어요.`) },
      Object.entries(STATUS).map(([v, label]) => h('option', { value: v, selected: r.status === v }, label)));
    return h('article', { class: 'a-rsv is-' + r.status },
      h('div', { class: 'a-rsv-main' },
        h('div', { class: 'a-rsv-top' },
          h('b', { class: 'a-time' }, r.time),
          h('span', { class: 'a-name' }, r.name),
          r.phone && h('a', { class: 'a-phone', href: `tel:${r.phone}` }, prettyPhone(r.phone)),
          h('span', { class: 'a-code' }, r.code),
          r.source === 'manual' && h('span', { class: 'a-tag' }, '직접 입력'),
          transfer() && active(r) && r.status !== 'done' && (r.paid ? h('span', { class: 'a-tag is-paid' }, '입금 확인')
            : r.payClaimedAt ? h('span', { class: 'a-tag is-claim' }, `입금했다고 알림 · ${stamp(r.payClaimedAt)}`)
            : h('span', { class: 'a-tag is-wait' }, '입금 대기'))),
        h('p', { class: 'a-items' }, itemsText(r), h('b', null, won(r.amount))),
        r.memo && h('p', { class: 'a-memo' }, h('span', null, '요청'), r.memo),
        r.adminNote && h('p', { class: 'a-memo is-note' }, h('span', null, '메모'), r.adminNote),
        h('p', { class: 'a-meta' }, `${stamp(r.createdAt)} 접수`)),
      h('div', { class: 'a-rsv-act' },
        statusSel,
        h('label', { class: 'a-check' }, h('input', { type: 'checkbox', checked: r.paid, onchange: ev => {
          const on = ev.target.checked;
          /* 계좌이체로 받을 때는 입금을 확인하면 예약도 함께 확정합니다 */
          if (on && transfer() && r.status === 'new') return patch({ paid: true, status: 'confirmed' }, '입금을 확인하고 예약을 확정했어요.');
          patch({ paid: on }, on ? '결제 완료로 표시했어요.' : '결제 표시를 지웠어요.');
        } }), transfer() ? '입금 확인' : '결제 완료'),
        r.phone && h('a', { class: 'a-btn ghost small', href: smsLink(r) }, '확정 문자'),
        h('button', { class: 'a-btn ghost small', type: 'button', onclick: () => openEditor(r) }, '수정')));
  };

  const tabList = () => {
    const pickupDates = [...new Set([...dateRange(S.cfg.pickupStart, S.cfg.pickupEnd), ...S.rows.map(r => r.date)])].sort();
    const count = d => S.rows.filter(r => r.date === d && active(r)).length;
    const dateSel = h('select', { 'aria-label': '픽업 날짜', onchange: ev => { S.date = ev.target.value; viewDash(); } },
      h('option', { value: 'all', selected: S.date === 'all' }, '모든 날짜'),
      pickupDates.map(d => h('option', { value: d, selected: S.date === d }, `${md(d)}${d === S.today ? ' 오늘' : ''} · ${count(d)}건`)));
    const chips = [['active', '진행 중'], ...(transfer() ? [['claim', '입금 확인 필요']] : []), ['new', '접수'], ['confirmed', '확정'], ['done', '픽업 완료'], ['cancelled', '취소'], ['all', '전체']];
    const search = h('input', { type: 'search', placeholder: '이름, 연락처, 예약번호 검색', value: S.q, 'aria-label': '예약 검색', oninput: ev => { S.q = ev.target.value; renderRows(); } });
    const rowsBox = h('div', { class: 'a-rows' });
    const countEl = h('p', { class: 'a-count' });
    const renderRows = () => {
      const l = filtered();
      countEl.textContent = `${l.length}건 · 케이크 ${l.filter(active).reduce((s, r) => s + r.qty, 0)}개`;
      if (!l.length) return rowsBox.replaceChildren(h('p', { class: 'a-empty' }, S.rows.length ? '조건에 맞는 예약이 없어요.' : '아직 들어온 예약이 없어요. 예약이 들어오면 여기에 보여요.'));
      const groups = [];
      for (const r of l) {
        const g = groups[groups.length - 1];
        if (g && g.date === r.date) g.rows.push(r); else groups.push({ date: r.date, rows: [r] });
      }
      rowsBox.replaceChildren(...groups.map(g => h('section', { class: 'a-group' },
        h('h2', null, longDate(g.date), g.date === S.today && h('span', { class: 'a-tag is-today' }, '오늘'),
          h('small', null, `${g.rows.length}건 · 케이크 ${g.rows.filter(active).reduce((s, r) => s + r.qty, 0)}개`)),
        g.rows.map(rowCard))));
    };
    renderRows();
    return h('section', { class: 'a-panel' },
      h('div', { class: 'a-tools' },
        search, dateSel,
        h('div', { class: 'a-tools-btns' },
          h('button', { class: 'a-btn', type: 'button', onclick: () => openEditor(null) }, '예약 추가'),
          h('button', { class: 'a-btn ghost', type: 'button', onclick: () => exportCsv(filtered()) }, '엑셀용 파일 저장'),
          h('button', { class: 'a-btn ghost', type: 'button', onclick: () => window.print() }, '인쇄'))),
      h('div', { class: 'a-chips', role: 'group', 'aria-label': '상태별 보기' }, chips.map(([v, label]) =>
        h('button', { type: 'button', class: S.status === v ? 'is-on' : '', 'aria-pressed': S.status === v ? 'true' : 'false', onclick: () => { S.status = v; viewDash(); } }, label))),
      countEl, rowsBox);
  };

  /* ----- 홈페이지 문의 ----- */
  const tabInquiries = () => {
    const list = S.inq.filter(q => S.inqFilter === 'all' || q.status === S.inqFilter);
    const chips = [['new', '확인 전'], ['done', '답변 완료'], ['all', '전체']];
    const inqCard = q => {
      const patch = async (body, okMsg) => {
        const res = await api('PATCH', `/api/admin/inquiries/${q.id}`, body);
        if (!res.ok) return toast(res.message || '바꾸지 못했어요.');
        Object.assign(q, res.inquiry);
        toast(okMsg);
        viewDash();
      };
      const delBox = h('span', { class: 'a-inq-del' });
      const resetDel = () => delBox.replaceChildren(h('button', { class: 'a-btn ghost small danger', type: 'button', onclick: () => delBox.replaceChildren(
        h('span', null, '지울까요?'),
        h('button', { class: 'a-btn small danger', type: 'button', onclick: async () => {
          const res = await api('DELETE', `/api/admin/inquiries/${q.id}`);
          if (!res.ok) return toast(res.message || '지우지 못했어요.');
          S.inq = S.inq.filter(x => x.id !== q.id);
          toast('문의를 지웠어요.');
          viewDash();
        } }, '지우기'),
        h('button', { class: 'a-btn ghost small', type: 'button', onclick: resetDel }, '그대로 두기')) }, '지우기'));
      resetDel();
      const when = [q.date && longDate(q.date), q.time && longTime(q.time)].filter(Boolean).join(' ');
      const sms = `sms:${q.phone}?&body=${encodeURIComponent(`[디어 마이 베이커리] ${q.name}님, 문의 주셔서 고맙습니다.\n`)}`;
      return h('article', { class: 'a-rsv a-inq is-' + q.status },
        h('div', { class: 'a-rsv-main' },
          h('div', { class: 'a-rsv-top' },
            h('span', { class: 'a-tag' + (q.status === 'new' ? ' is-claim' : '') }, q.kind),
            h('span', { class: 'a-name' }, q.name),
            q.phone && h('a', { class: 'a-phone', href: `tel:${q.phone}` }, prettyPhone(q.phone)),
            q.status === 'done' && h('span', { class: 'a-tag is-paid' }, '답변 완료')),
          when && h('p', { class: 'a-memo' }, h('span', null, '희망'), when),
          q.items && h('p', { class: 'a-memo' }, h('span', null, '품목'), q.items),
          q.note && h('p', { class: 'a-memo' }, h('span', null, '요청'), q.note),
          h('p', { class: 'a-meta' }, `${stamp(q.createdAt)} 접수`)),
        h('div', { class: 'a-rsv-act' },
          q.status === 'new'
            ? h('button', { class: 'a-btn small', type: 'button', onclick: () => patch({ status: 'done' }, `${q.name}님 문의를 답변 완료로 표시했어요.`) }, '답변 완료')
            : h('button', { class: 'a-btn ghost small', type: 'button', onclick: () => patch({ status: 'new' }, '확인 전으로 돌렸어요.') }, '확인 전으로'),
          q.phone && h('a', { class: 'a-btn ghost small', href: sms }, '문자 보내기'),
          delBox));
    };
    return h('section', { class: 'a-panel' },
      h('p', { class: 'a-sub' }, '주문 문의 페이지에서 손님이 보낸 문의예요. 연락처로 답한 뒤 ‘답변 완료’를 눌러 두세요. 문의는 받은 날부터 90일 뒤에 지워져요.'),
      h('div', { class: 'a-chips', role: 'group', 'aria-label': '문의 상태별 보기' }, chips.map(([v, label]) =>
        h('button', { type: 'button', class: S.inqFilter === v ? 'is-on' : '', 'aria-pressed': S.inqFilter === v ? 'true' : 'false', onclick: () => { S.inqFilter = v; viewDash(); } }, label))),
      h('p', { class: 'a-count' }, `${list.length}건`),
      h('div', { class: 'a-rows' }, list.length ? list.map(inqCard)
        : h('p', { class: 'a-empty' }, S.inq.length ? '조건에 맞는 문의가 없어요.' : '아직 들어온 문의가 없어요. 손님이 주문 문의 페이지에서 보내면 여기에 보여요.')));
  };

  /* ----- 알림 메일 (설정 탭) ----- */
  const MAIL_KIND = { reserve: '새 예약', paid: '입금 알림', cancel: '예약 취소', inquiry: '문의', test: '테스트' };
  const mailReason = code => (/RECIPIENT_(PLAN_RESTRICTED|NOT_ALLOWED)/.test(code) ? '확인 메일을 아직 누르지 않은 주소예요'
    : /SENDER|DOMAIN|NOT_READY|NOT_CONFIGURED/.test(code) ? '보내는 주소 설정이 아직 끝나지 않았어요'
    : /LIMIT/.test(code) ? '보낼 수 있는 양을 넘었어요' : code ? `보내지 못했어요 (${code})` : '보내지 못했어요');
  const mailError = e => (e === 'no_mailer' ? '메일 보내는 기능이 아직 연결되지 않았어요' : e === 'no_recipient' ? '받을 주소가 없어요' : '보내지 못했어요');
  const notifyBox = () => {
    const n = S.notify || { ready: false, to: [], log: [] };
    const problem = !n.ready ? '메일 보내는 기능이 아직 연결되지 않았어요. 연결되면 여기에 받는 주소가 보여요.' : !n.to.length ? '받을 메일 주소가 아직 등록되지 않았어요.' : '';
    const testBtn = h('button', { class: 'a-btn ghost', type: 'button', disabled: !!problem, onclick: async () => {
      testBtn.disabled = true;
      testBtn.textContent = '보내는 중…';
      const res = await api('POST', '/api/admin/notify-test', {});
      if (!res.ok) { testBtn.disabled = false; testBtn.textContent = '테스트 메일 보내기'; return toast(res.message || '보내지 못했어요.'); }
      S.notify = res.notify;
      toast(res.result && res.result.ok ? '테스트 메일을 보냈어요. 메일함을 확인해 보세요.' : '테스트 메일을 보내지 못했어요. 아래 기록을 확인해 주세요.');
      viewDash();
    } }, '테스트 메일 보내기');
    const log = (n.log || []).slice(0, 6);
    return h('fieldset', { class: 'a-set a-notify' }, h('legend', null, '알림 메일'),
      h('p', null, '새 예약, 손님의 입금 알림, 손님이 직접 한 취소, 홈페이지 문의가 들어오면 아래 주소로 메일을 보내요.'),
      problem ? h('p', { class: 'a-err' }, problem) : h('ul', { class: 'a-mails' }, n.to.map(t => h('li', null, t))),
      h('p', { class: 'a-sub' }, '받는 주소를 바꾸거나 더하려면 Cloudflare에서 그 주소의 확인 메일을 한 번 눌러야 해요.'),
      h('div', null, testBtn),
      log.length ? h('div', { class: 'a-maillog' }, h('p', { class: 'a-sub' }, '최근에 보낸 알림'),
        h('ul', null, log.map(l => h('li', null,
          h('span', { class: 'a-tag' + (l.ok ? ' is-paid' : ' is-claim') }, l.ok ? '보냄' : '못 보냄'),
          h('span', null, ` ${stamp(l.at)} · ${MAIL_KIND[l.kind] || l.kind}`),
          (l.results || []).filter(r => !r.ok).map(r => h('small', null, `${r.to}: ${mailReason(r.code)}`)),
          !(l.results || []).length && !l.ok && h('small', null, mailError(l.error)))))) : null);
  };

  /* ----- KPI (홈페이지 성과) ----- */
  const K = { preset: '7', from: '', to: '', data: null, metric: 'visitors', busy: false, err: '' };
  const num = n => Number(n || 0).toLocaleString('ko-KR');
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const SRC_LABEL = { naver: '네이버 검색', navermap: '네이버 지도', google: '구글 검색', googlemap: '구글 지도', kakao: '카카오톡', kakaomap: '카카오맵', daum: '다음', instagram: '인스타그램', threads: '스레드', facebook: '페이스북', youtube: '유튜브', daangn: '당근', bing: '빙', ai: 'AI 검색 (ChatGPT 등)', direct: '주소 입력·즐겨찾기', etc: '그 밖의 사이트' };
  const PAGE_LABEL = { '/': '메인', '/xmas': '크리스마스 예약', '/menu': '메뉴', '/order': '케이크·답례품', '/story': '이야기', '/visit': '오시는 길', '/faq': '자주 묻는 질문', '/news': '소식', '/privacy': '개인정보처리방침', other: '그 밖의 주소' };
  const LANG_NAME = { en: 'English', zh: '中文', ja: '日本語' };
  const SUB_NAME = { '': '홈', menu: '메뉴', visit: '오시는 길', xmas: '크리스마스' };
  const pageLabel = p => {
    if (PAGE_LABEL[p]) return PAGE_LABEL[p];
    const m = p.match(/^\/(en|zh|ja)\/(.*)$/);
    return m ? `${LANG_NAME[m[1]]} ${SUB_NAME[m[2]] || m[2]}` : p;
  };
  const DEV_LABEL = { mobile: '휴대폰', desktop: '컴퓨터', tablet: '태블릿' };
  const ACT_LABEL = { tel: '전화 걸기', kakao: '카카오톡 문의', insta: '인스타그램 열기', map_naver: '네이버 지도 열기', map_kakao: '카카오맵 열기', map_google: '구글 지도 열기', share: '공유하기', copy_msg: '문의 메시지 복사', inquiry: '홈페이지로 문의 보내기', lookup: '예약 조회', cancel: '손님이 직접 취소', paid_claim: '입금했어요 누름', lang: '언어 바꾸기', sound: '영상 소리 켜기·끄기', xmas_date: '메인에서 픽업 날짜 누름' };
  const FUNNEL_LABEL = { visit: '홈페이지 방문', xmas: '예약 페이지 봄', pick: '픽업 날짜 고름', form: '이름·연락처 적기 시작', submit: '예약 신청 버튼 누름', reserved: '예약 접수', claimed: '입금했어요 누름', paid: '입금 확인', done: '픽업 완료' };
  const METRICS = [
    ['visitors', '방문자', n => `${num(n)}명`],
    ['pageviews', '페이지뷰', n => `${num(n)}회`],
    ['reservations', '예약 신청', n => `${num(n)}건`],
    ['cakes', '케이크', n => `${num(n)}개`],
    ['amount', '예약 금액', won],
    ['inquiries', '문의', n => `${num(n)}건`],
    ['contacts', '전화·카톡', n => `${num(n)}번`],
  ];

  const kpiRange = preset => {
    const t = S.today;
    if (preset === 'today') return [t, t];
    if (preset === 'yday') return [addDays(t, -1), addDays(t, -1)];
    if (preset === '30') return [addDays(t, -29), t];
    if (preset === 'event') return [S.cfg.reserveStart < t ? S.cfg.reserveStart : t, S.cfg.pickupEnd < t ? S.cfg.pickupEnd : t];
    if (preset === 'custom') return [K.from || addDays(t, -6), K.to || t];
    return [addDays(t, -6), t];
  };
  const loadKpi = async () => {
    const [from, to] = kpiRange(K.preset);
    K.from = from; K.to = to; K.busy = true; K.err = '';
    if (S.tab === 'kpi') viewDash();
    const res = await api('GET', `/api/admin/kpi?from=${from}&to=${to}`);
    K.busy = false;
    if (res.ok) K.data = res; else K.err = res.message || 'KPI를 불러오지 못했어요.';
    if (S.tab === 'kpi') viewDash();
  };

  /* 막대 크기·위치는 화면 보안 설정(CSP) 때문에 style 속성 대신 CSS 변수로 넣어요 */
  const vars = (el, o) => { for (const [k, v] of Object.entries(o)) el.style.setProperty(k, v); return el; };
  /* 0은 막대를 그리지 않고, 아주 작은 값도 보이게 2px은 남겨요 */
  const barW = r => (r > 0 ? `max(2px, ${Math.min(1, r) * 100}%)` : '0px');
  /* 막대에 마우스를 올리거나 키보드로 고르면 값이 보이는 말풍선 */
  const tipEl = h('div', { class: 'a-tip', role: 'tooltip', hidden: true });
  document.body.append(tipEl);
  const showTip = (el, text) => {
    tipEl.textContent = text;
    tipEl.hidden = false;
    const r = el.getBoundingClientRect();
    const w = tipEl.offsetWidth;
    const x = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
    const y = r.top + window.scrollY - tipEl.offsetHeight - 8;
    vars(tipEl, { left: `${x + window.scrollX}px`, top: `${Math.max(window.scrollY + 4, y)}px` });
  };
  const hideTip = () => { tipEl.hidden = true; };
  const tipOn = (el, text) => {
    el.setAttribute('aria-label', text.replace(/\n/g, ' · '));
    el.addEventListener('pointerenter', () => showTip(el, text));
    el.addEventListener('focus', () => showTip(el, text));
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('blur', hideTip);
    return el;
  };
  const niceMax = v => {
    if (v <= 4) return Math.max(1, v);
    const p = 10 ** Math.floor(Math.log10(v));
    const steps = [1, 2, 2.5, 5, 10];
    for (const s of steps) if (v <= s * p) return s * p;
    return 10 * p;
  };
  const compact = n => (n >= 1e8 ? `${Math.round(n / 1e7) / 10}억` : n >= 1e4 ? `${Math.round(n / 1e3) / 10}만` : num(n));

  /* 세로 막대 (날마다·시간대) — 한 화면에 한 가지 숫자만 */
  const columns = ({ items, fmt, label, peak, xLabel }) => {
    const max = Math.max(0, ...items.map(i => i.v));
    const top = niceMax(max);
    if (!max) return h('p', { class: 'a-kpi-empty' }, '이 기간에는 아직 숫자가 없어요.');
    const plot = h('div', { class: 'a-cols-plot' });
    /* 눈금은 0·가운데·위 (가운데가 정수가 아니면 0과 위만) */
    (Number.isInteger(top / 2) ? [0, 0.5, 1] : [0, 1]).forEach(f => plot.append(vars(h('span', { class: 'a-grid-line', 'aria-hidden': 'true' }, h('em', null, compact(top * f))), { '--y': `${f * 100}%` })));
    const bars = h('div', { class: 'a-cols-bars' });
    const peakIdx = peak ? items.findIndex(i => i.v === max && max > 0) : -1;
    items.forEach((it, i) => {
      const bar = h('button', { type: 'button', class: 'a-col' + (peak ? (i === peakIdx ? ' is-peak' : ' is-soft') : '') });
      vars(bar, { '--h': `${top ? (it.v / top) * 100 : 0}%` });
      tipOn(bar, `${it.v ? fmt(it.v) : fmt(0)}\n${label(it)}`);
      if (it.v === max && max > 0 && i === (peak ? peakIdx : items.map(x => x.v).lastIndexOf(max))) bar.append(h('span', { class: 'a-col-val' }, fmt(it.v)));
      bars.append(bar);
    });
    plot.append(bars);
    const axis = h('div', { class: 'a-cols-x', 'aria-hidden': 'true' }, items.map((it, i) => { const t = xLabel(it, i, items.length); return h('span', null, t && h('em', null, t)); }));
    return vars(h('div', { class: 'a-cols' }, plot, axis), { '--n': items.length });
  };

  /* 가로 막대 순위 (경로·페이지·행동 등) — 한 가지 색, 큰 것부터 */
  const hbars = (rows, { total, unit = '', limit = 10, empty = '아직 모인 숫자가 없어요.' } = {}) => {
    const list = rows.filter(r => r.count > 0).slice(0, limit);
    if (!list.length) return h('p', { class: 'a-kpi-empty' }, empty);
    const max = list[0].count;
    return h('ol', { class: 'a-hbars' }, list.map(r => {
      const share = total ? ` · ${pct(r.count, total)}%` : '';
      const bar = vars(h('span', { class: 'a-hbar' }), { '--w': barW(r.count / max) });
      return h('li', null, h('span', { class: 'a-hbar-name' }, r.label), h('span', { class: 'a-hbar-track' }, bar), h('b', { class: 'a-hbar-val' }, `${num(r.count)}${unit}`, h('small', null, share)));
    }));
  };

  /* 앞 기간과 비교: 위로 가면 좋은 숫자들이라 ▲는 초록, ▼는 빨강 (화살표와 글자로도 알 수 있게) */
  const deltaEl = (cur, prev, prevName, fmt = num, points = false) => {
    if (!prev && !cur) return h('small', { class: 'a-delta' }, `${prevName}에도 없었어요`);
    if (!prev) return h('small', { class: 'a-delta is-up' }, `▲ ${prevName}에는 없었어요`);
    const d = points ? Math.round((cur - prev) * 10) / 10 : Math.round(((cur - prev) / prev) * 100);
    if (d === 0) return h('small', { class: 'a-delta' }, `${prevName}과 같아요 (${fmt(prev)})`);
    if (!points && d > 300) return h('small', { class: 'a-delta is-up' }, `▲ 크게 늘었어요 · ${prevName} ${fmt(prev)}`);
    return h('small', { class: 'a-delta ' + (d > 0 ? 'is-up' : 'is-down') }, `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}${points ? '%p' : '%'} · ${prevName} ${fmt(prev)}`);
  };

  const kpiCard = (title, sub, ...kids) => h('section', { class: 'a-kcard' }, h('h2', null, title), sub && h('p', { class: 'a-kcard-sub' }, sub), ...kids);

  const kpiCsv = () => {
    const d = K.data;
    if (!d) return;
    const cell = v => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""')}"`;
    const head = ['날짜', '방문자', '페이지뷰', '방문 횟수', '예약 신청', '케이크', '예약 금액', '문의', '전화·카톡'];
    const lines = d.series.map(r => [r.day, r.visitors, r.pageviews, r.sessions, r.reservations, r.cakes, r.amount, r.inquiries, r.contacts].map(cell).join(','));
    const blob = new Blob(['﻿' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `디어마이베이커리_KPI_${d.from}_${d.to}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const staffOn = () => { try { return localStorage.getItem('dmb-staff') === '1'; } catch (e) { return false; } };

  const tabKpi = () => {
    if (!K.data && !K.busy && !K.err) { loadKpi(); }
    const d = K.data;
    const presets = [['today', '오늘'], ['yday', '어제'], ['7', '최근 7일'], ['30', '최근 30일'], ['event', '예약 기간'], ['custom', '직접 고르기']];
    const fromIn = h('input', { type: 'date', value: K.from, max: S.today, 'aria-label': '시작 날짜' });
    const toIn = h('input', { type: 'date', value: K.to, max: S.today, 'aria-label': '끝 날짜' });
    const custom = h('form', { class: 'a-kpi-custom', hidden: K.preset !== 'custom', onsubmit: ev => { ev.preventDefault(); K.from = fromIn.value; K.to = toIn.value; if (K.from > K.to) [K.from, K.to] = [K.to, K.from]; loadKpi(); } },
      fromIn, h('span', null, '~'), toIn, h('button', { class: 'a-btn small', type: 'submit' }, '보기'));
    const filters = h('div', { class: 'a-kpi-filters' },
      h('div', { class: 'a-chips', role: 'group', 'aria-label': '기간' }, presets.map(([v, label]) =>
        h('button', { type: 'button', class: K.preset === v ? 'is-on' : '', 'aria-pressed': K.preset === v ? 'true' : 'false', onclick: () => { K.preset = v; if (v === 'custom') { [K.from, K.to] = kpiRange('7'); viewDash(); } else loadKpi(); } }, label))),
      custom,
      h('div', { class: 'a-kpi-btns' },
        h('button', { class: 'a-btn ghost small', type: 'button', onclick: loadKpi }, '새로고침'),
        h('button', { class: 'a-btn ghost small', type: 'button', disabled: !d, onclick: kpiCsv }, '엑셀용 파일 저장')));

    const head = h('div', { class: 'a-kpi-head' },
      h('p', { class: 'a-sub' }, d ? `${longDate(d.from)}${d.from !== d.to ? ` ~ ${longDate(d.to)}` : ''} · ${d.days}일` : '불러오는 중이에요…',
        d && d.since ? ` · 방문 통계는 ${longDate(d.since)}부터 모였어요` : d ? ' · 방문 통계는 이제 막 모으기 시작했어요' : ''),
      K.err && h('p', { class: 'a-err' }, K.err));

    if (!d) return h('section', { class: 'a-panel a-kpi' + (K.busy ? ' is-busy' : '') }, filters, head);

    const s = d.summary;
    const p = d.prev;
    const prevName = d.days === 1 ? (K.preset === 'today' ? '어제' : '전날') : `앞 ${d.days}일`;
    const tile = (label, value, cur, prev, note, fmt, points) => h('div', { class: 'a-ktile' }, h('span', null, label), h('b', null, value), deltaEl(cur, prev, prevName, fmt, points), note && h('small', { class: 'a-ktile-note' }, note));
    const conv = pct(s.reservations, s.xmasVisitors);
    const convPrev = pct(p.reservations, p.xmasVisitors);
    const tiles = h('div', { class: 'a-ktiles' },
      tile('방문자', `${num(s.visitors)}명`, s.visitors, p.visitors, `처음 온 분 ${num(s.newVisitors)}명`, n => `${num(n)}명`),
      tile('페이지뷰', `${num(s.pageviews)}회`, s.pageviews, p.pageviews, s.visitors ? `한 분이 평균 ${Math.round((s.pageviews / s.visitors) * 10) / 10}쪽` : '', n => `${num(n)}회`),
      tile('예약 신청', `${num(s.reservations)}건`, s.reservations, p.reservations, `케이크 ${num(s.cakes)}개 (취소 뺀 수)`, n => `${num(n)}건`),
      tile('예약 금액', won(s.amount), s.amount, p.amount, '취소한 예약은 빼고 더해요', won),
      tile('예약 전환율', `${conv}%`, conv, convPrev, `예약 페이지 방문자 ${num(s.xmasVisitors)}명 중`, n => `${n}%`, true),
      tile('홈페이지 문의', `${num(s.inquiries)}건`, s.inquiries, p.inquiries, '주문 문의 페이지에서 보낸 문의', n => `${num(n)}건`),
      tile('전화·카톡 연결', `${num(s.contacts)}번`, s.contacts, p.contacts, `지도 열기 ${num(s.mapClicks)}번`, n => `${num(n)}번`),
      tile('예약 조회', `${num(s.lookups)}번`, s.lookups, p.lookups, '손님이 내 예약을 확인한 횟수', n => `${num(n)}번`));

    /* 날마다 */
    let trend = null;
    if (d.days > 1) {
      const m = METRICS.find(x => x[0] === K.metric) || METRICS[0];
      const table = h('details', { class: 'a-kpi-table' }, h('summary', null, '표로 보기'),
        h('div', { class: 'a-scroll' }, h('table', { class: 'a-ktable' },
          h('thead', null, h('tr', null, ['날짜', ...METRICS.map(x => x[1])].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', null, d.series.slice().reverse().map(r => h('tr', null, h('th', { scope: 'row' }, md(r.day)), METRICS.map(x => h('td', null, x[2](r[x[0]])))))))));
      trend = kpiCard('날마다 보기', '보고 싶은 숫자를 골라 주세요. 막대에 손가락이나 마우스를 올리면 그날 숫자가 보여요.',
        h('div', { class: 'a-chips', role: 'group', 'aria-label': '보여 줄 숫자' }, METRICS.map(([k, label]) =>
          h('button', { type: 'button', class: K.metric === k ? 'is-on' : '', 'aria-pressed': K.metric === k ? 'true' : 'false', onclick: () => { K.metric = k; viewDash(); } }, label))),
        columns({
          items: d.series.map(r => ({ v: r[m[0]], day: r.day })),
          fmt: m[2],
          label: it => `${longDate(it.day)} ${m[1]}`,
          /* 날짜 글자는 처음·끝과 일주일(긴 기간은 2주·한 달)마다만 — 끝 글자와 겹치면 빼요 */
          xLabel: (it, i, n) => {
            const step = n <= 10 ? 1 : n <= 45 ? 7 : n <= 120 ? 14 : 30;
            const show = i === 0 || i === n - 1 || (i % step === 0 && n - 1 - i >= Math.max(2, step / 2));
            return show ? md(it.day).replace(/\(.\)/, '') : '';
          },
        }),
        table);
    }

    /* 예약까지 가는 길 */
    const steps = d.funnel.filter(f => d.ops.transfer || f.key !== 'claimed');
    const groupRows = list => {
      const max = Math.max(1, ...list.map(f => f.count));
      return list.map((f, i) => {
        const prevStep = i ? list[i - 1] : null;
        const rate = prevStep ? (prevStep.count ? `${pct(f.count, prevStep.count)}%` : '–') : '';
        const label = f.key === 'paid' && !d.ops.transfer ? '결제 완료' : FUNNEL_LABEL[f.key];
        return h('li', null,
          h('span', { class: 'a-fn-name' }, label),
          h('span', { class: 'a-hbar-track' }, vars(h('span', { class: 'a-hbar' }), { '--w': barW(f.count / max) })),
          h('b', { class: 'a-hbar-val' }, `${num(f.count)}${f.unit === 'people' ? '명' : '건'}`, rate && h('small', null, ` · 앞 단계의 ${rate}`)));
      });
    };
    const funnel = kpiCard('예약까지 가는 길', '어느 단계에서 손님이 많이 멈추는지 보여 줘요. 위 다섯 단계는 사람 수(같은 날 같은 사람은 한 번), 아래는 예약 건수예요.',
      h('h3', { class: 'a-fn-h' }, '홈페이지에서'),
      h('ol', { class: 'a-hbars a-funnel' }, groupRows(steps.filter(f => f.unit === 'people'))),
      h('h3', { class: 'a-fn-h' }, '예약한 뒤'),
      h('ol', { class: 'a-hbars a-funnel' }, groupRows(steps.filter(f => f.unit === 'orders'))));

    /* 경로·페이지·기기·언어·시간대·행동 */
    const sesTotal = d.sources.reduce((a, r) => a + r.count, 0);
    const pvTotal = d.pages.reduce((a, r) => a + r.count, 0);
    const langs = {};
    d.pages.forEach(r => { const m2 = r.path.match(/^\/(en|zh|ja)\//); const k = m2 ? m2[1] : 'ko'; langs[k] = (langs[k] || 0) + r.count; });
    const langRows = Object.entries(langs).map(([k, c]) => ({ label: k === 'ko' ? '한국어' : LANG_NAME[k], count: c })).sort((a, b) => b.count - a.count);
    const devTotal = d.devices.reduce((a, r) => a + r.count, 0);
    const peakHour = d.hours.indexOf(Math.max(...d.hours));
    const hourName = i => `${i < 12 ? '오전' : '오후'} ${i % 12 || 12}시`;
    const actions = d.actions.filter(r => ACT_LABEL[r.key]).map(r => ({ label: ACT_LABEL[r.key], count: r.count }));

    const grid = h('div', { class: 'a-kgrid' },
      kpiCard('어디서 들어왔나요', `방문 ${num(sesTotal)}번 기준. 네이버 지도·카카오맵에서 홈페이지를 눌러 온 분도 따로 보여요.`,
        hbars(d.sources.map(r => ({ label: SRC_LABEL[r.key] || r.key, count: r.count })), { total: sesTotal, unit: '번' })),
      kpiCard('많이 본 페이지', `페이지뷰 ${num(pvTotal)}회 기준`,
        hbars(d.pages.map(r => ({ label: pageLabel(r.path), count: r.count })), { total: pvTotal, unit: '회' })),
      kpiCard('몇 시에 많이 보나요', d.hours.some(Boolean) ? `가장 많이 본 시간은 ${hourName(peakHour)}대예요. 한국 시간 기준.` : '한국 시간 기준',
        d.hours.some(Boolean) ? columns({ items: d.hours.map((v, i) => ({ v, i })), fmt: n => `${num(n)}회`, label: it => `${hourName(it.i)}대 페이지뷰`, peak: true, xLabel: (it, i) => (i % 6 === 0 ? `${i}시` : '') }) : h('p', { class: 'a-kpi-empty' }, '아직 모인 숫자가 없어요.')),
      kpiCard('손님이 누른 것', '전화·카톡·지도처럼 가게로 이어지는 행동이에요.',
        hbars(actions, { unit: '번', limit: 15 })),
      kpiCard('어떤 기기로 보나요', `방문 ${num(devTotal)}번 기준`,
        hbars(d.devices.map(r => ({ label: DEV_LABEL[r.key] || r.key, count: r.count })), { total: devTotal, unit: '번' })),
      kpiCard('어느 언어 페이지를 보나요', '페이지뷰 기준. 외국어 페이지는 English·中文·日本語예요.',
        hbars(langRows, { total: pvTotal, unit: '회' })));

    /* 크리스마스 예약 운영 — 기간과 상관없이 행사 전체 */
    const o = d.ops;
    const optile = (label, value, note, warn) => h('div', { class: 'a-ktile' + (warn ? ' is-warn' : '') }, h('span', null, label), h('b', null, value), note && h('small', { class: 'a-ktile-note' }, note));
    const capRows = o.capacity.map(c => {
      const full = c.limit > 0 && c.qty >= c.limit;
      const ratio = c.limit > 0 ? Math.min(1, c.qty / c.limit) : 0;
      return h('li', { class: c.closed ? 'is-closed' : '' },
        h('span', { class: 'a-hbar-name' }, md(c.day), c.day === S.today && h('span', { class: 'a-tag is-today' }, '오늘')),
        h('span', { class: 'a-hbar-track is-meter' }, vars(h('span', { class: 'a-hbar' }), { '--w': barW(ratio) })),
        h('b', { class: 'a-hbar-val' }, c.closed ? '쉬는 날' : c.limit > 0 ? `${num(c.qty)} / ${num(c.limit)}개` : `${num(c.qty)}개`,
          h('small', null, c.closed ? '' : c.limit > 0 ? (full ? ' · 마감' : ` · ${Math.round(ratio * 100)}%`) : ' · 한도 없음')));
    });
    const ops = kpiCard('크리스마스 예약 운영', '고른 기간과 상관없이 행사 전체 숫자예요. 전화로 받아 직접 넣은 예약도 함께 셉니다.',
      h('div', { class: 'a-ktiles is-ops' },
        optile('진행 중인 예약', `${num(o.live)}건`, `케이크 ${num(o.cakes)}개 · ${won(o.amount)}`),
        o.transfer && optile('입금 확인할 것', `${num(o.claimWait)}건`, '손님이 입금했다고 알린 예약', o.claimWait > 0),
        o.transfer && optile('입금 기한 지남', `${num(o.overdue)}건`, `입금 전 예약 ${num(o.waitPay)}건 중`, o.overdue > 0),
        optile('취소율', `${pct(o.cancelled, o.total)}%`, `${num(o.total)}건 중 ${num(o.cancelled)}건 취소`),
        optile('한 번에 평균', `${Math.round(o.avgQty * 10) / 10}개`, '예약 한 건의 케이크 수'),
        optile('예약~픽업 평균', `${Math.round(o.avgLead * 10) / 10}일`, '예약하고 며칠 뒤에 찾아가는지')),
      h('div', { class: 'a-kgrid is-ops' },
        h('div', null, h('h3', { class: 'a-fn-h' }, '픽업 날짜별 예약률'), h('ol', { class: 'a-hbars a-meter' }, capRows)),
        h('div', null, h('h3', { class: 'a-fn-h' }, '많이 고른 픽업 시간'),
          hbars(o.times.map(t => ({ label: longTime(t.time), count: t.qty })), { unit: '개', limit: 6, empty: '아직 예약이 없어요.' }))));

    const help = h('details', { class: 'a-kpi-help' }, h('summary', null, '숫자는 이렇게 셉니다'),
      h('ul', null,
        h('li', null, '방문자: 같은 기기는 하루에 한 번만 세요. 여러 날을 고르면 기간 안에서 한 번만 셉니다.'),
        h('li', null, '페이지뷰: 페이지를 연 횟수예요. 같은 페이지를 다시 열어도 셉니다.'),
        h('li', null, '방문 횟수: 브라우저를 새로 열어 들어온 횟수예요. 들어온 경로와 기기는 이것으로 셉니다.'),
        h('li', null, '예약 전환율: 홈페이지로 들어온 예약 신청 건수 ÷ 예약 페이지를 본 방문자 수예요.'),
        h('li', null, '앞 기간과 비교: 고른 기간 바로 앞의 같은 길이 기간과 견줘요. 최근 7일이면 그 앞 7일이에요.'),
        h('li', null, '검색 로봇과 이 관리자 화면에 로그인한 기기는 세지 않아요. 이름·연락처는 통계에 쓰지 않아요.')),
      h('label', { class: 'a-check is-box' }, h('input', { type: 'checkbox', checked: staffOn(), onchange: ev => {
        try { localStorage.setItem('dmb-staff', ev.target.checked ? '1' : '0'); } catch (e) { /* 무시 */ }
        toast(ev.target.checked ? '이 기기에서 본 홈페이지는 이제 통계에서 빠져요.' : '이 기기에서 본 홈페이지도 이제 통계에 들어가요.');
      } }), '이 기기에서 본 홈페이지는 통계에서 빼기 (사장님·직원 기기는 켜 두세요)'));

    return h('section', { class: 'a-panel a-kpi' + (K.busy ? ' is-busy' : '') }, filters, head, tiles, trend, funnel, grid, ops, help);
  };

  const exportCsv = list => {
    if (!list.length) return toast('저장할 예약이 없어요.');
    const cell = v => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const head = ['예약번호', '상태', '픽업 날짜', '픽업 시간', '이름', '연락처', '케이크', '수량', '금액', '결제', '입금 알림', '요청사항', '매장 메모', '접수 경로', '접수 시각'];
    const lines = list.map(r => [r.code, STATUS[r.status], r.date, r.time, r.name, prettyPhone(r.phone), itemsText(r), r.qty, r.amount, r.paid ? '완료' : '', r.payClaimedAt ? stamp(r.payClaimedAt) : '', r.memo, r.adminNote, r.source === 'manual' ? '직접 입력' : '온라인', stamp(r.createdAt)].map(cell).join(','));
    const blob = new Blob(['﻿' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `디어마이베이커리_예약_${S.today}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  /* ----- 예약 추가·수정 창 ----- */
  const openEditor = r => {
    const isNew = !r;
    const products = isNew ? S.cfg.products : [...r.items, ...S.cfg.products.filter(p => !r.items.some(i => i.id === p.id))];
    const qtyOf = id => (isNew ? 0 : (r.items.find(i => i.id === id) || {}).qty || 0);
    const times = [...new Set([...S.times, ...(isNew ? [] : [r.time])])].sort();
    const err = h('p', { class: 'a-err', role: 'alert' });
    const f = {
      name: h('input', { value: isNew ? '' : r.name, maxlength: 20, autocomplete: 'off' }),
      phone: h('input', { value: isNew ? '' : prettyPhone(r.phone), type: 'tel', inputmode: 'tel', maxlength: 13, autocomplete: 'off', placeholder: '없으면 비워 두세요' }),
      date: h('input', { type: 'date', value: isNew ? (S.date !== 'all' ? S.date : S.cfg.pickupStart) : r.date }),
      time: h('select', null, times.map(t => h('option', { value: t, selected: !isNew && r.time === t }, t))),
      memo: h('textarea', { maxlength: 200, rows: 2 }, isNew ? '' : r.memo),
      note: h('textarea', { maxlength: 300, rows: 2 }, isNew ? '' : r.adminNote),
      status: h('select', null, Object.entries(STATUS).map(([v, label]) => h('option', { value: v, selected: (isNew ? 'confirmed' : r.status) === v }, label))),
      paid: h('input', { type: 'checkbox', checked: !isNew && r.paid }),
      qty: products.map(p => ({ id: p.id, input: h('input', { type: 'number', min: 0, max: 99, inputmode: 'numeric', value: isNew && products.length === 1 ? 1 : qtyOf(p.id) }), p })),
    };
    const field = (label, control) => h('label', { class: 'a-field' }, h('span', null, label), control);
    const dlg = h('dialog', { class: 'a-dialog' });
    const close = () => { dlg.close(); dlg.remove(); };
    const save = async ev => {
      ev.preventDefault();
      const body = {
        name: f.name.value, phone: f.phone.value, date: f.date.value, time: f.time.value, memo: f.memo.value, adminNote: f.note.value,
        status: f.status.value, paid: f.paid.checked,
        items: f.qty.map(q => ({ id: q.id, qty: Number(q.input.value) || 0 })).filter(i => i.qty > 0),
      };
      const res = isNew ? await api('POST', '/api/admin/reservations', body) : await api('PATCH', `/api/admin/reservations/${r.id}`, body);
      if (!res.ok) return void (err.textContent = res.message || '저장하지 못했어요.');
      replaceRow(res.reservation);
      close();
      toast(isNew ? '예약을 추가했어요.' : '예약을 고쳤어요.');
      viewDash();
    };
    const delBox = h('div', { class: 'a-del' });
    const resetDel = () => delBox.replaceChildren(h('button', { class: 'a-btn danger ghost', type: 'button', onclick: () => delBox.replaceChildren(
      h('span', null, '완전히 지울까요? 되돌릴 수 없어요.'),
      h('button', { class: 'a-btn danger', type: 'button', onclick: async () => {
        const res = await api('DELETE', `/api/admin/reservations/${r.id}`);
        if (!res.ok) return void (err.textContent = res.message || '지우지 못했어요.');
        S.rows = S.rows.filter(x => x.id !== r.id);
        close();
        toast('예약을 지웠어요.');
        viewDash();
      } }, '네, 지울게요'),
      h('button', { class: 'a-btn ghost', type: 'button', onclick: resetDel }, '아니요')) }, '이 예약 지우기'));
    if (!isNew) resetDel();
    dlg.append(h('form', { class: 'a-form', novalidate: true, onsubmit: save },
      h('h2', null, isNew ? '예약 추가' : `예약 수정 · ${r.code}`),
      isNew && h('p', { class: 'a-sub' }, '전화나 매장에서 받은 예약을 직접 넣을 때 써요. 하루 한도와 상관없이 들어가요.'),
      h('div', { class: 'a-grid2' }, field('이름', f.name), field('연락처', f.phone)),
      h('div', { class: 'a-grid2' }, field('픽업 날짜', f.date), field('픽업 시간', f.time)),
      h('fieldset', { class: 'a-qty' }, h('legend', null, '케이크 수량'), f.qty.map(q => h('label', null, h('span', null, `${q.p.name} (${won(q.p.price)})`), q.input))),
      field('손님 요청사항', f.memo),
      field('매장 메모 (손님에게는 안 보여요)', f.note),
      h('div', { class: 'a-grid2' }, field('상태', f.status), h('label', { class: 'a-check is-box' }, f.paid, '결제 완료')),
      err,
      h('div', { class: 'a-dialog-act' },
        h('button', { class: 'a-btn', type: 'submit' }, '저장'),
        h('button', { class: 'a-btn ghost', type: 'button', onclick: close }, '닫기')),
      delBox));
    dlg.addEventListener('cancel', ev => { ev.preventDefault(); close(); });
    document.body.append(dlg);
    dlg.showModal();
  };

  /* ----- 날짜별 현황 ----- */
  const tabDates = () => {
    const draft = { closed: new Set(S.cfg.closedDates), limits: { ...S.cfg.dateLimits } };
    const dates = dateRange(S.cfg.pickupStart, S.cfg.pickupEnd);
    const rowsOf = d => S.rows.filter(r => r.date === d && active(r));
    const body = dates.map(d => {
      const rs = rowsOf(d);
      const qty = rs.reduce((s, r) => s + r.qty, 0);
      const limit = Object.prototype.hasOwnProperty.call(S.cfg.dateLimits, d) ? S.cfg.dateLimits[d] : S.cfg.dailyLimit;
      const bar = h('span', { class: 'a-bar' }, h('i'));
      bar.firstChild.style.width = (limit ? Math.min(100, Math.round((qty / limit) * 100)) : qty ? 100 : 0) + '%';
      if (limit && qty >= limit) bar.classList.add('is-full');
      const byTime = {};
      rs.forEach(r => { byTime[r.time] = (byTime[r.time] || 0) + r.qty; });
      const timeText = Object.keys(byTime).sort().map(t => `${t} ${byTime[t]}개`).join(' · ');
      const closed = h('input', { type: 'checkbox', checked: draft.closed.has(d), onchange: ev => { ev.target.checked ? draft.closed.add(d) : draft.closed.delete(d); } });
      const lim = h('input', { type: 'number', min: 0, max: 999, inputmode: 'numeric', placeholder: String(S.cfg.dailyLimit), value: Object.prototype.hasOwnProperty.call(draft.limits, d) ? draft.limits[d] : '', 'aria-label': `${md(d)} 한도`,
        oninput: ev => { if (ev.target.value === '') delete draft.limits[d]; else draft.limits[d] = Number(ev.target.value); } });
      return h('tr', { class: (d === S.today ? 'is-today ' : '') + (S.cfg.closedDates.includes(d) ? 'is-closed' : '') },
        h('th', { scope: 'row' }, md(d), d === S.today && h('span', { class: 'a-tag is-today' }, '오늘')),
        h('td', { class: 'a-cap' }, h('b', null, `${qty}개`), h('span', null, limit ? ` / ${limit}개` : ' / 제한 없음'), bar),
        h('td', { class: 'a-bytime' }, rs.length ? `${rs.length}건` : '예약 없음', timeText && h('small', null, timeText)),
        h('td', null, h('label', { class: 'a-check' }, closed, '쉬는 날')),
        h('td', null, h('label', { class: 'a-lim' }, h('span', null, '이 날 한도'), lim)),
        h('td', null, h('button', { class: 'a-btn ghost small', type: 'button', onclick: () => { Object.assign(S, { tab: 'list', date: d, status: 'active', q: '' }); viewDash(); } }, '목록 보기')));
    });
    const saveBtn = h('button', { class: 'a-btn', type: 'button', onclick: async () => {
      const res = await api('PUT', '/api/admin/settings', { config: { ...S.cfg, closedDates: [...draft.closed], dateLimits: draft.limits } });
      if (!res.ok) return toast(res.message || '저장하지 못했어요.');
      Object.assign(S, { cfg: res.config, times: res.times, phase: res.phase });
      toast('날짜별 설정을 저장했어요.');
      viewDash();
    } }, '쉬는 날·한도 저장');
    return h('section', { class: 'a-panel' },
      h('p', { class: 'a-sub' }, `하루 기본 한도는 ${S.cfg.dailyLimit ? S.cfg.dailyLimit + '개' : '제한 없음'}이에요. 날짜별 한도 칸을 비워 두면 기본 한도를 써요. ‘쉬는 날’로 표시한 날짜는 손님이 고를 수 없어요.`),
      h('div', { class: 'a-scroll' }, h('table', { class: 'a-table' },
        h('thead', null, h('tr', null, ['픽업 날짜', '예약 수량', '시간대', '쉬는 날', '이 날 한도', ''].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', null, body))),
      h('div', { class: 'a-save' }, saveBtn));
  };

  /* ----- 설정 ----- */
  const tabSettings = () => {
    const c = JSON.parse(JSON.stringify(S.cfg));
    const err = h('p', { class: 'a-err', role: 'alert' });
    const inp = (key, attrs) => h('input', { ...attrs, value: c[key], oninput: ev => { c[key] = attrs && attrs.type === 'number' ? Number(ev.target.value) : ev.target.value; } });
    const field = (label, control, hint) => h('label', { class: 'a-field' }, h('span', null, label), control, hint && h('small', null, hint));
    const group = (title, ...kids) => h('fieldset', { class: 'a-set' }, h('legend', null, title), ...kids);

    const prodBox = h('div', { class: 'a-prods' });
    const renderProds = () => prodBox.replaceChildren(...c.products.map((p, i) => {
      const pin = (key, attrs) => h('input', { ...attrs, value: p[key], oninput: ev => { p[key] = attrs && attrs.type === 'number' ? Number(ev.target.value) : ev.target.value; } });
      return h('div', { class: 'a-prod' },
        h('div', { class: 'a-grid2' }, field('이름', pin('name', { maxlength: 40 })), field('가격 (원)', pin('price', { type: 'number', min: 0, max: 1000000, step: 100, inputmode: 'numeric' }))),
        field('크기·구성', pin('spec', { maxlength: 60, placeholder: '예) 1호 · 지름 15cm' })),
        field('설명', h('textarea', { maxlength: 200, rows: 2, oninput: ev => { p.desc = ev.target.value; } }, p.desc)),
        h('div', { class: 'a-field' }, h('span', null, '사진'),
          h('div', { class: 'a-mi-photo' },
            p.image ? h('img', { src: p.image, alt: '', width: 120, height: 120 }) : h('span', { class: 'a-mi-noph big' }, '사진 없음'),
            h('div', { class: 'a-mi-photo-act' },
              photoButton(p.image ? '사진 바꾸기' : '사진 올리기', url => { p.image = url; renderProds(); toast('사진을 올렸어요. ‘설정 저장’을 눌러야 예약 페이지에 보여요.'); }),
              h('small', null, '가운데를 정사각형으로 잘라서 올려요.')))),
        h('div', { class: 'a-prod-act' },
          h('label', { class: 'a-check' }, h('input', { type: 'checkbox', checked: p.active, onchange: ev => { p.active = ev.target.checked; } }), '예약 받는 중'),
          c.products.length > 1 && h('button', { class: 'a-btn ghost small danger', type: 'button', onclick: () => { c.products.splice(i, 1); renderProds(); } }, '이 케이크 빼기')));
    }));
    renderProds();

    const save = async ev => {
      ev.preventDefault();
      err.textContent = '';
      if (c.reserveEnd < c.reserveStart || c.pickupEnd < c.pickupStart) return void (err.textContent = '기간의 끝나는 날이 시작하는 날보다 빨라요. 날짜를 다시 확인해 주세요.');
      if (c.products.some(p => !String(p.name).trim())) return void (err.textContent = '이름이 비어 있는 케이크가 있어요.');
      if (c.payMode === 'transfer' && !String(c.bankInfo).trim()) return void (err.textContent = '계좌이체로 받으려면 입금 계좌를 적어 주세요.');
      const res = await api('PUT', '/api/admin/settings', { config: c });
      if (!res.ok) return void (err.textContent = res.message || '저장하지 못했어요.');
      Object.assign(S, { cfg: res.config, times: res.times, phase: res.phase });
      toast('설정을 저장했어요.');
      viewDash();
    };

    const pwErr = h('p', { class: 'a-err', role: 'alert' });
    const pwForm = h('form', { class: 'a-form a-pwform', novalidate: true, onsubmit: async ev => {
      ev.preventDefault();
      const cur = $('#pwCur').value, a = $('#pwNew').value, b = $('#pwNew2').value;
      if (a.length < 8) return void (pwErr.textContent = '새 비밀번호는 8자 이상으로 정해 주세요.');
      if (a !== b) return void (pwErr.textContent = '새 비밀번호 두 칸이 서로 달라요.');
      const res = await api('POST', '/api/admin/password', { current: cur, next: a });
      if (!res.ok) return void (pwErr.textContent = res.message || '바꾸지 못했어요.');
      pwErr.textContent = '';
      ev.target.reset();
      toast('비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.');
    } },
      h('fieldset', { class: 'a-set' }, h('legend', null, '관리자 비밀번호 바꾸기'),
        h('div', { class: 'a-grid3' }, pwField('pwCur', '지금 비밀번호', 'current-password'), pwField('pwNew', '새 비밀번호', 'new-password'), pwField('pwNew2', '새 비밀번호 한 번 더', 'new-password')),
        pwErr,
        h('button', { class: 'a-btn ghost', type: 'submit' }, '비밀번호 바꾸기')));

    const form = h('form', { class: 'a-form', novalidate: true, onsubmit: save },
      group('예약 받기',
        h('label', { class: 'a-check is-box' }, h('input', { type: 'checkbox', checked: c.enabled, onchange: ev => { c.enabled = ev.target.checked; } }), '크리스마스 사전예약 사용하기 (끄면 상단 띠와 이벤트 메뉴도 사라져요)'),
        field('행사 이름', inp('title', { maxlength: 60 })),
        h('div', { class: 'a-grid2' }, field('사전예약 시작', inp('reserveStart', { type: 'date' })), field('사전예약 끝', inp('reserveEnd', { type: 'date' }))),
        h('div', { class: 'a-grid2' }, field('픽업 시작', inp('pickupStart', { type: 'date' })), field('픽업 끝', inp('pickupEnd', { type: 'date' })))),
      group('픽업 시간',
        h('div', { class: 'a-grid3' },
          field('가장 이른 시간', inp('timeStart', { type: 'time', step: 600 })),
          field('가장 늦은 시간', inp('timeEnd', { type: 'time', step: 600 })),
          field('간격', h('select', { onchange: ev => { c.timeStep = Number(ev.target.value); } }, [[30, '30분'], [60, '1시간'], [120, '2시간']].map(([v, label]) => h('option', { value: v, selected: c.timeStep === v }, label)))))),
      group('수량과 기한',
        h('div', { class: 'a-grid2' },
          field('하루 기본 한도 (개)', inp('dailyLimit', { type: 'number', min: 0, max: 999, inputmode: 'numeric' }), '0으로 두면 제한 없이 받아요. 날짜별 한도는 ‘날짜별 현황’에서 바꿔요.'),
          field('한 번에 예약할 수 있는 수량 (개)', inp('maxPerOrder', { type: 'number', min: 1, max: 20, inputmode: 'numeric' }))),
        h('div', { class: 'a-grid2' },
          field('예약 마감 (픽업 며칠 전까지)', inp('leadDays', { type: 'number', min: 0, max: 14, inputmode: 'numeric' }), '1이면 픽업 하루 전까지 예약할 수 있어요.'),
          field('손님이 직접 취소할 수 있는 기한 (픽업 며칠 전까지)', inp('cancelDays', { type: 'number', min: 0, max: 14, inputmode: 'numeric' })))),
      group('케이크', prodBox,
        h('button', { class: 'a-btn ghost', type: 'button', onclick: () => { c.products.push({ id: '', name: '', spec: '', desc: '', price: 0, image: '', active: true }); renderProds(); } }, '케이크 추가')),
      group('결제',
        h('div', { class: 'a-radios', role: 'radiogroup', 'aria-label': '결제 방식' },
          h('label', { class: 'a-check is-box' }, h('input', { type: 'radio', name: 'payMode', checked: c.payMode !== 'transfer', onchange: () => { c.payMode = 'onsite'; } }), '픽업할 때 매장에서 결제'),
          h('label', { class: 'a-check is-box' }, h('input', { type: 'radio', name: 'payMode', checked: c.payMode === 'transfer', onchange: () => { c.payMode = 'transfer'; } }), '계좌이체로 미리 입금 (손님이 입금했다고 알리면 매장에서 확인하고 확정)')),
        h('div', { class: 'a-grid2' },
          field('입금 계좌', h('input', { maxlength: 120, value: c.bankInfo, placeholder: '은행 · 계좌번호 · 예금주', autocomplete: 'off', oninput: ev => { c.bankInfo = ev.target.value; } }), '계좌이체를 고르면 예약을 마친 손님에게 보여요.'),
          field('입금 기한 (예약 뒤 몇 시간)', inp('payHours', { type: 'number', min: 1, max: 168, inputmode: 'numeric' }))),
        field('매장 결제 안내 문구', h('textarea', { maxlength: 300, rows: 2, oninput: ev => { c.payNote = ev.target.value; } }, c.payNote), '매장 결제일 때 예약 폼과 유의사항에 보여요.')),
      group('안내 문구',
        field('추가 공지 (선택)', h('textarea', { maxlength: 300, rows: 2, oninput: ev => { c.notice = ev.target.value; } }, c.notice), '예약 페이지 맨 아래에 보여요.')),
      group('개인정보',
        field('보관 기간 (픽업이 끝난 뒤 며칠)', inp('retentionDays', { type: 'number', min: 7, max: 365, inputmode: 'numeric' }), '이 기간이 지나면 예약의 이름과 연락처가 자동으로 지워져요. 손님 동의 문구에도 이 날짜가 들어가요.')),
      err,
      h('div', { class: 'a-save' }, h('button', { class: 'a-btn', type: 'submit' }, '설정 저장')));

    return h('section', { class: 'a-panel' }, form, notifyBox(), pwForm);
  };

  /* ---------- 메뉴 ---------- */
  /* 사진은 기기에서 정사각형(가로세로 900px)으로 줄인 뒤 올려요. 휴대폰 사진도 1MB 안쪽이 돼요. */
  const shrinkPhoto = async file => {
    let src = null;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { src = null; }
    if (!src) return file;
    const side = Math.min(src.width, src.height);
    const size = Math.min(900, side);
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, size, size);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86));
    return blob || file;
  };
  const uploadPhoto = async file => {
    if (!file || !/^image\//.test(file.type || 'image/')) return { ok: false, message: '사진 파일을 골라 주세요.' };
    const blob = await shrinkPhoto(file);
    if (blob.size > 1.5 * 1024 * 1024) return { ok: false, message: '사진이 너무 커요. 다른 사진으로 올려 주세요.' };
    try {
      const res = await fetch('/api/admin/media', { method: 'POST', headers: { 'content-type': blob.type || 'image/jpeg' }, body: blob, credentials: 'same-origin' });
      const data = await res.json();
      if (res.status === 401) viewLogin('로그인 시간이 지났어요. 다시 로그인해 주세요.');
      return data;
    } catch (e) {
      return { ok: false, message: '사진을 올리지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.' };
    }
  };
  /* 사진 고르기 버튼. 다 올리면 done(주소)을 불러요 */
  const photoButton = (label, done) => {
    const input = h('input', { type: 'file', accept: 'image/*', class: 'a-file', tabindex: '-1', 'aria-hidden': 'true', onchange: async ev => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      btn.disabled = true;
      btn.textContent = '올리는 중…';
      const res = await uploadPhoto(file);
      btn.disabled = false;
      btn.textContent = label;
      if (!res.ok) return void toast(res.message || '사진을 올리지 못했어요.');
      done(res.url);
    } });
    const btn = h('button', { class: 'a-btn ghost small', type: 'button', onclick: () => input.click() }, label);
    return h('span', { class: 'a-photo-btn' }, btn, input);
  };

  const BADGE = [['', '표시 없음'], ['sig', '시그니처'], ['new', 'NEW'], ['season', '시즌·예약'], ['limit', '수량 한정']];
  const clone = v => JSON.parse(JSON.stringify(v));
  const keyOf = () => 'k' + Math.random().toString(36).slice(2, 9);
  const setMenu = res => {
    S.menu = { saved: res.saved, updatedAt: res.updatedAt, cats: res.cats || (S.menu && S.menu.cats) || [] };
    S.menuDraft = clone(res.menu);
    S.menuDraft.cats.forEach(c => c.items.forEach(it => { it._k = keyOf(); }));
    S.menuDirty = false;
  };
  const loadMenu = async () => {
    const res = await api('GET', '/api/admin/menu');
    if (!res.ok) return void toast(res.message || '메뉴를 불러오지 못했어요.');
    setMenu(res);
    if (S.tab === 'menu') viewDash();
  };
  const dirty = () => { S.menuDirty = true; };
  window.addEventListener('beforeunload', ev => { if (S.menuDirty) { ev.preventDefault(); ev.returnValue = ''; } });

  const tabMenu = () => {
    if (!S.menuDraft) {
      loadMenu();
      return h('section', { class: 'a-panel' }, h('p', { class: 'a-loading' }, '메뉴를 불러오는 중이에요…'));
    }
    const draft = S.menuDraft;
    const meta = new Map(S.menu.cats.map(c => [c.id, c]));
    const open = S.menuOpen || (S.menuOpen = new Set());
    const err = h('p', { class: 'a-err', role: 'alert' });
    const rerender = () => viewDash();

    const itemCard = (cat, it, idx) => {
      const ask = it.price === null;
      const priceInput = h('input', { type: 'number', min: 0, max: 10000000, step: 100, inputmode: 'numeric', value: ask ? '' : it.price, disabled: ask, placeholder: ask ? '매장에서 안내' : '예) 3800',
        oninput: ev => { it.price = ev.target.value === '' ? 0 : Number(ev.target.value); dirty(); sumPrice.textContent = priceText(); } });
      const priceText = () => (it.price === null ? '가격은 매장에서' : won(it.price));
      const sumName = h('b', null, it.name || '새 메뉴');
      const sumPrice = h('span', { class: 'a-mi-price' }, priceText());
      const thumb = it.photo ? h('img', { src: it.photo, alt: '', width: 56, height: 56, loading: 'lazy' }) : h('span', { class: 'a-mi-noph' }, '사진 없음');
      const moveTo = h('select', { onchange: ev => {
        const to = draft.cats.find(c => c.id === ev.target.value);
        if (!to || to === cat) return;
        cat.items.splice(idx, 1);
        to.items.push(it);
        open.add(it._k);
        dirty();
        rerender();
        toast(`‘${it.name || '새 메뉴'}’를 ${meta.get(to.id).name}(으)로 옮겼어요.`);
      } }, draft.cats.map(c => h('option', { value: c.id, selected: c === cat }, meta.get(c.id).name)));
      const move = d => () => {
        const j = idx + d;
        if (j < 0 || j >= cat.items.length) return;
        [cat.items[idx], cat.items[j]] = [cat.items[j], cat.items[idx]];
        dirty();
        rerender();
      };
      return h('details', { class: 'a-mi' + (it.hidden ? ' is-hidden' : ''), open: open.has(it._k), ontoggle: ev => { if (ev.target.open) open.add(it._k); else open.delete(it._k); } },
        h('summary', null,
          h('span', { class: 'a-mi-thumb' }, thumb),
          h('span', { class: 'a-mi-sum' }, sumName, it.hidden ? h('span', { class: 'a-mi-tag' }, '숨김') : null, sumPrice)),
        h('div', { class: 'a-mi-body' },
          h('div', { class: 'a-mi-photo' },
            it.photo ? h('img', { src: it.photo, alt: '', width: 120, height: 120 }) : h('span', { class: 'a-mi-noph big' }, '사진 없음'),
            h('div', { class: 'a-mi-photo-act' },
              photoButton(it.photo ? '사진 바꾸기' : '사진 올리기', url => { it.photo = url; open.add(it._k); dirty(); rerender(); toast('사진을 올렸어요. ‘메뉴 저장’을 눌러야 홈페이지에 보여요.'); }),
              it.photo && h('button', { class: 'a-btn ghost small', type: 'button', onclick: () => { it.photo = ''; dirty(); rerender(); } }, '사진 빼기'),
              h('small', null, '가운데를 정사각형으로 잘라서 올려요.'))),
          h('div', { class: 'a-grid2' },
            h('label', { class: 'a-field' }, h('span', null, '이름'), h('input', { maxlength: 40, value: it.name, required: true, oninput: ev => { it.name = ev.target.value; sumName.textContent = it.name || '새 메뉴'; dirty(); } })),
            h('div', { class: 'a-field' }, h('span', null, '가격 (원)'), priceInput,
              h('label', { class: 'a-check' }, h('input', { type: 'checkbox', checked: ask, onchange: ev => {
                it.price = ev.target.checked ? null : 0;
                priceInput.disabled = ev.target.checked;
                priceInput.value = '';
                priceInput.placeholder = ev.target.checked ? '매장에서 안내' : '예) 3800';
                if (!ev.target.checked) priceInput.focus();
                sumPrice.textContent = priceText();
                dirty();
              } }), '가격은 매장에서 안내'))),
          h('label', { class: 'a-field' }, h('span', null, '설명'), h('textarea', { maxlength: 200, rows: 2, placeholder: '비워 두면 이름과 가격만 보여요.', oninput: ev => { it.desc = ev.target.value; dirty(); } }, it.desc)),
          h('div', { class: 'a-grid2' },
            h('label', { class: 'a-field' }, h('span', null, '이름 옆 표시'), h('select', { onchange: ev => { it.badge = ev.target.value; dirty(); } }, BADGE.map(([v, label]) => h('option', { value: v, selected: it.badge === v }, label)))),
            h('label', { class: 'a-field' }, h('span', null, '분류'), moveTo)),
          h('div', { class: 'a-mi-checks' },
            h('label', { class: 'a-check' }, h('input', { type: 'checkbox', checked: it.hidden, onchange: ev => { it.hidden = ev.target.checked; dirty(); rerender(); } }), '홈페이지에서 잠시 숨기기'),
            (cat.id === 'cake' || it.xmas) && h('label', { class: 'a-check' }, h('input', { type: 'checkbox', checked: it.xmas, onchange: ev => { it.xmas = ev.target.checked; dirty(); } }), '크리스마스 예약 안내 붙이기')),
          h('div', { class: 'a-mi-act' },
            h('div', null,
              h('button', { class: 'a-btn ghost small', type: 'button', disabled: idx === 0, onclick: move(-1) }, '위로'),
              h('button', { class: 'a-btn ghost small', type: 'button', disabled: idx === cat.items.length - 1, onclick: move(1) }, '아래로')),
            h('button', { class: 'a-btn ghost small danger', type: 'button', onclick: () => {
              if (!window.confirm(`‘${it.name || '새 메뉴'}’를 메뉴에서 뺄까요? 잠시 안 파는 메뉴라면 ‘숨기기’를 쓰면 나중에 다시 보이게 할 수 있어요.`)) return;
              cat.items.splice(idx, 1);
              dirty();
              rerender();
            } }, '메뉴 빼기'))));
    };

    const catBox = cat => {
      const m = meta.get(cat.id);
      return h('fieldset', { class: 'a-set a-mcat' },
        h('legend', null, m.name, h('small', null, ` ${cat.items.filter(i => !i.hidden).length}개 보이는 중`)),
        h('div', { class: 'a-mlist' }, cat.items.map((it, i) => itemCard(cat, it, i))),
        h('div', null, h('button', { class: 'a-btn ghost small', type: 'button', onclick: () => {
          const it = { id: '', name: '', price: 0, desc: '', badge: '', photo: '', hidden: false, xmas: false, _k: keyOf() };
          cat.items.push(it);
          open.add(it._k);
          dirty();
          rerender();
        } }, `${m.name}에 메뉴 추가`)),
        m.moreTitle && h('label', { class: 'a-field' }, h('span', null, `‘${m.moreTitle}’ 목록`),
          h('textarea', { rows: 2, maxlength: 600, placeholder: '쉼표(,)로 나눠 적어 주세요.', oninput: ev => { cat.more = ev.target.value.split(/[,，\n]/).map(s => s.trim()).filter(Boolean); dirty(); } }, cat.more.join(', ')),
          h('small', null, '사진 없이 이름만 작게 보여요. 비워 두면 이 목록이 사라져요.')));
    };

    const save = async ev => {
      ev.preventDefault();
      err.textContent = '';
      const bad = draft.cats.flatMap(c => c.items).find(it => !String(it.name).trim());
      if (bad) { open.add(bad._k); rerender(); return void toast('이름이 비어 있는 메뉴가 있어요. 이름을 적거나 메뉴를 빼 주세요.'); }
      const zero = draft.cats.flatMap(c => c.items).find(it => !it.hidden && it.price === 0);
      if (zero && !window.confirm(`‘${zero.name}’의 가격이 0원이에요. 그대로 저장할까요?`)) { open.add(zero._k); return void rerender(); }
      const res = await api('PUT', '/api/admin/menu', { menu: { cats: draft.cats.map(c => ({ id: c.id, more: c.more, items: c.items.map(({ _k, ...rest }) => rest) })) } });
      if (!res.ok) return void (err.textContent = res.message || '저장하지 못했어요.');
      const keep = draft.cats.flatMap(c => c.items.map(it => it._k));
      setMenu(res);
      /* 펼쳐 둔 메뉴는 저장한 뒤에도 펼쳐 둡니다 */
      const fresh = S.menuDraft.cats.flatMap(c => c.items);
      S.menuOpen = new Set(fresh.filter((it, i) => open.has(keep[i])).map(it => it._k));
      toast('메뉴를 저장했어요. 홈페이지 메뉴에 바로 보여요.');
      rerender();
    };
    const reset = async () => {
      if (!window.confirm('관리자 화면에서 바꾼 메뉴를 모두 지우고 처음 메뉴로 되돌릴까요? 올린 사진도 메뉴에서 빠져요.')) return;
      const res = await api('DELETE', '/api/admin/menu');
      if (!res.ok) return void toast(res.message || '되돌리지 못했어요.');
      setMenu(res);
      S.menuOpen = new Set();
      toast('처음 메뉴로 되돌렸어요.');
      rerender();
    };

    return h('section', { class: 'a-panel a-menu' },
      h('div', { class: 'a-menu-head' },
        h('div', null,
          h('h2', null, '홈페이지 메뉴'),
          h('p', null, '메뉴를 눌러 이름, 가격, 설명, 사진을 고치고 맨 아래 ‘메뉴 저장’을 누르면 메뉴 페이지(한국어·영어·중국어·일본어)와 메인 화면 대표 빵 가격에 바로 반영돼요.'),
          h('p', { class: 'a-sub' }, S.menu.saved ? `마지막 저장 ${stamp(S.menu.updatedAt)}` : '아직 처음 메뉴 그대로예요.', ' · 자주 묻는 질문이나 소식 글 속에 적힌 가격은 자동으로 바뀌지 않아요.')),
        h('a', { class: 'a-btn ghost', href: '/menu', target: '_blank', rel: 'noopener' }, '메뉴 페이지 보기')),
      h('form', { class: 'a-form', novalidate: true, onsubmit: save },
        draft.cats.map(catBox),
        err,
        h('div', { class: 'a-save a-menu-save' },
          S.menu.saved && h('button', { class: 'a-btn ghost', type: 'button', onclick: reset }, '처음 메뉴로 되돌리기'),
          h('button', { class: 'a-btn', type: 'submit' }, '메뉴 저장'))));
  };

  /* ---------- 시작 ---------- */
  const boot = async () => {
    const st = await api('GET', '/api/admin/state');
    if (!st.ok) return show(card(h('h1', null, '불러오지 못했어요'), h('p', null, st.message || '잠시 뒤에 다시 시도해 주세요.'), h('button', { class: 'a-btn', type: 'button', onclick: boot }, '다시 시도')));
    if (!st.db) return viewNoDb();
    if (!st.hasPassword) return viewSetup();
    if (!st.authed) return viewLogin();
    load();
  };

  $('#btnRefresh').addEventListener('click', async () => { if (await load()) toast('최신 내용으로 바꿨어요.'); });
  $('#btnLogout').addEventListener('click', async () => { await api('POST', '/api/admin/logout', {}); S.rows = []; viewLogin(); });
  /* 예약 목록을 보고 있을 때는 2분마다 새 예약을 확인합니다 */
  setInterval(() => {
    if (!hdAct.hidden && (S.tab === 'list' || S.tab === 'inq') && document.visibilityState === 'visible' && !document.querySelector('dialog[open]') && !S.q) load(true);
  }, 120000);
  boot();
}
