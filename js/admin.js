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

  const S = { cfg: null, rows: [], times: [], today: '', phase: '', tel: '', tab: location.hash === '#inquiries' ? 'inq' : 'list', date: 'all', status: 'active', q: '', inq: [], inqFilter: 'new', notify: null };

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
    const tabs = [['list', '예약 목록'], ['inq', '문의', newInq], ['dates', '날짜별 현황'], ['settings', '설정']];
    const tabBar = h('div', { class: 'a-tabs', role: 'tablist' }, tabs.map(([id, label, badge]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': S.tab === id ? 'true' : 'false', class: S.tab === id ? 'is-on' : '', onclick: () => { S.tab = id; viewDash(); } },
        label, badge ? h('span', { class: 'a-badge', 'aria-label': `확인 전 ${badge}건` }, badge) : null)));

    const head = h('div', { class: 'a-top' },
      h('div', null,
        h('h1', null, S.cfg.title),
        h('p', { class: 'a-sub' }, `사전예약 ${md(S.cfg.reserveStart)} – ${md(S.cfg.reserveEnd)} · 픽업 ${md(S.cfg.pickupStart)} – ${md(S.cfg.pickupEnd)}`)),
      h('span', { class: 'a-phase is-' + S.phase }, PHASE[S.phase]));

    const body = S.tab === 'list' ? tabList() : S.tab === 'inq' ? tabInquiries() : S.tab === 'dates' ? tabDates() : tabSettings();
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
        field('사진 주소', pin('image', { maxlength: 200, placeholder: '/images/xmas/cake-top.jpg' }), '홈페이지에 올라가 있는 사진의 주소예요. 비워 두면 그림이 나와요.'),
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
