/* 디어 마이 베이커리 — 공통 스크립트 */
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* 영업시간 설정: 바뀌면 여기만 고치세요 (0=일요일 … 6=토요일) */
  const HOURS = { open: 8, close: 20, closedDays: [0] };

  /* ---------- 언어 ----------
     한국어 페이지는 그대로, /en /zh /ja 페이지는 아래 문구로 바뀝니다. */
  const LANG = (document.documentElement.lang || 'ko').slice(0, 2);
  const PRE = ['en', 'zh', 'ja'].includes(LANG) ? '/' + LANG : '';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const I18N = {
    ko: {
      day: ['일', '월', '화', '수', '목', '금', '토'],
      md: (m, d, w) => `${m}.${d}(${w})`,
      md2: (m, d, w) => `${m}월 ${d}일(${w})`,
      bar: { before: s => `${s}부터 예약을 받아요`, open: s => `지금 예약 받아요 · ${s}까지`, pickup: s => `예약은 마감됐어요 · 픽업은 ${s}까지` },
      barCta: { before: '미리 보기', open: '예약하기', pickup: '예약 조회' },
      range: { now: s => `지금 – ${s}`, span: (a, b) => `${a} – ${b}` },
      pay: { transfer: h => `예약 후 ${h}시간 안에 계좌이체`, store: '픽업할 때 매장에서 결제' },
      status: {
        before: (s, n) => n > 0 ? `${s}부터 예약을 받아요 · ${n}일 남았어요` : `${s}부터 예약을 받아요`,
        open: n => n > 0 ? `지금 예약을 받고 있어요 · 마감까지 ${n}일` : '지금 예약을 받고 있어요 · 오늘 마감해요',
        pickup: s => `사전예약은 마감됐어요 · 픽업은 ${s}까지`,
      },
      go: { open: '지금 예약하기', pickup: '내 예약 확인하기', before: '사전예약 안내 보기' },
      date: { eve: '이브', xmas: '성탄절', left: n => `${n}개 남음`, closed: '휴무', full: '마감', wClosed: '쉬는 날', wOpen: '예약 가능', wFull: '예약 마감' },
      film: { pause: '일시정지', play: '재생', soundOn: '소리 켜기', soundOff: '소리 끄기' },
      menu: { open: '메뉴 열기', close: '메뉴 닫기' },
      hours: {
        soon: '곧 마감해요 · 저녁 8시까지', open: '지금 영업 중 · 저녁 8시까지', morning: '오늘 아침 8시에 문을 열어요',
        tomorrow: '내일', dayName: w => I18N.ko.day[w] + '요일',
        rest: l => `오늘은 쉬는 날이에요 · ${l} 아침 8시에 만나요`, done: l => `오늘 영업은 끝났어요 · ${l} 아침 8시에 만나요`,
      },
      copied: '주소를 복사했어요', linkCopied: '주소를 복사했어요', copyFail: '길게 눌러 직접 복사해 주세요', shareFail: '주소를 복사하지 못했어요',
    },
    en: {
      day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      md: (m, d, w) => `${MON[m - 1]} ${d} (${w})`,
      md2: (m, d, w) => `${w}, ${MON[m - 1]} ${d}`,
      bar: { before: s => `Booking opens ${s}`, open: s => `Now taking bookings · until ${s}`, pickup: s => `Booking closed · pickup until ${s}` },
      barCta: { before: 'Details', open: 'Book now', pickup: 'My booking' },
      range: { now: s => `Now – ${s}`, span: (a, b) => `${a} – ${b}` },
      pay: { transfer: h => `Bank transfer within ${h} hours of booking`, store: 'Pay in store at pickup' },
      status: {
        before: (s, n) => n > 0 ? `Booking opens ${s} · in ${n} day${n > 1 ? 's' : ''}` : `Booking opens ${s}`,
        open: n => n > 0 ? `Now taking bookings · ${n} day${n > 1 ? 's' : ''} left` : 'Now taking bookings · last day today',
        pickup: s => `Booking closed · pickup until ${s}`,
      },
      go: { open: 'Book a cake', pickup: 'Check my booking', before: 'See the details' },
      date: { eve: 'Eve', xmas: 'Xmas', left: n => `${n} left`, closed: 'Closed', full: 'Full', wClosed: 'closed', wOpen: 'available', wFull: 'fully booked' },
      film: { pause: 'Pause', play: 'Play', soundOn: 'Sound on', soundOff: 'Sound off' },
      menu: { open: 'Open menu', close: 'Close menu' },
      hours: {
        soon: 'Closing soon · open until 8 pm', open: 'Open now · until 8 pm', morning: 'Opens today at 8 am',
        tomorrow: 'tomorrow', dayName: w => 'on ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][w],
        rest: l => `Closed today · back ${l} at 8 am`, done: l => `Closed for today · back ${l} at 8 am`,
      },
      copied: 'Address copied', linkCopied: 'Link copied', copyFail: 'Press and hold to copy', shareFail: 'Could not copy the link',
    },
    zh: {
      day: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
      md: (m, d, w) => `${m}月${d}日(${w})`,
      md2: (m, d, w) => `${m}月${d}日(${w})`,
      bar: { before: s => `${s}起接受预订`, open: s => `正在接受预订 · 截至${s}`, pickup: s => `预订已截止 · 取货至${s}` },
      barCta: { before: '了解详情', open: '立即预订', pickup: '查询预订' },
      range: { now: s => `即日起 – ${s}`, span: (a, b) => `${a} – ${b}` },
      pay: { transfer: h => `预订后${h}小时内银行转账`, store: '取货时在店内付款' },
      status: {
        before: (s, n) => n > 0 ? `${s}起接受预订 · 还有${n}天` : `${s}起接受预订`,
        open: n => n > 0 ? `正在接受预订 · 距截止还有${n}天` : '正在接受预订 · 今天截止',
        pickup: s => `预订已截止 · 取货至${s}`,
      },
      go: { open: '预订蛋糕', pickup: '查询我的预订', before: '查看详情' },
      date: { eve: '平安夜', xmas: '圣诞节', left: n => `剩${n}个`, closed: '休息', full: '已满', wClosed: '店休', wOpen: '可预订', wFull: '已约满' },
      film: { pause: '暂停', play: '播放', soundOn: '打开声音', soundOff: '关闭声音' },
      menu: { open: '打开菜单', close: '关闭菜单' },
      hours: {
        soon: '即将打烊 · 营业到晚上8点', open: '营业中 · 营业到晚上8点', morning: '今天早上8点开门',
        tomorrow: '明天', dayName: w => I18N.zh.day[w],
        rest: l => `今天休息 · ${l}早上8点见`, done: l => `今天已打烊 · ${l}早上8点见`,
      },
      copied: '地址已复制', linkCopied: '链接已复制', copyFail: '请长按手动复制', shareFail: '链接复制失败',
    },
    ja: {
      day: ['日', '月', '火', '水', '木', '金', '土'],
      md: (m, d, w) => `${m}月${d}日(${w})`,
      md2: (m, d, w) => `${m}月${d}日(${w})`,
      bar: { before: s => `${s}から予約受付`, open: s => `予約受付中 · ${s}まで`, pickup: s => `予約受付は終了 · 受け取りは${s}まで` },
      barCta: { before: '詳しく見る', open: '予約する', pickup: '予約の確認' },
      range: { now: s => `受付中 – ${s}`, span: (a, b) => `${a} – ${b}` },
      pay: { transfer: h => `予約後${h}時間以内に銀行振込`, store: '受け取り時に店頭でお支払い' },
      status: {
        before: (s, n) => n > 0 ? `${s}から予約受付 · あと${n}日` : `${s}から予約受付`,
        open: n => n > 0 ? `予約受付中 · 締め切りまで${n}日` : '予約受付中 · 本日締め切り',
        pickup: s => `予約受付は終了 · 受け取りは${s}まで`,
      },
      go: { open: 'ケーキを予約する', pickup: '予約を確認する', before: '詳しく見る' },
      date: { eve: 'イブ', xmas: 'X’mas', left: n => `残り${n}`, closed: '定休', full: '受付終了', wClosed: '定休日', wOpen: '予約できます', wFull: '予約終了' },
      film: { pause: '一時停止', play: '再生', soundOn: '音を出す', soundOff: '音を消す' },
      menu: { open: 'メニューを開く', close: 'メニューを閉じる' },
      hours: {
        soon: 'まもなく閉店 · 20時まで', open: '営業中 · 20時まで', morning: '本日は8時に開店します',
        tomorrow: '明日', dayName: w => I18N.ja.day[w] + '曜日',
        rest: l => `本日は定休日 · ${l}の8時に開店します`, done: l => `本日の営業は終了しました · ${l}の8時に開店します`,
      },
      copied: '住所をコピーしました', linkCopied: 'リンクをコピーしました', copyFail: '長押ししてコピーしてください', shareFail: 'リンクをコピーできませんでした',
    },
  };
  const T = I18N[LANG] || I18N.ko;
  const DAY = T.day;

  /* ---------- 크리스마스 사전예약: 상단 띠·메뉴·메인 안내를 기간에 맞춰 바꿉니다 ----------
     기간을 바꿀 때는 관리자 화면(/admin) 설정에서 바꾸면 됩니다.
     아래 값은 예약 서버에 연결되지 않을 때 쓰는 기본값입니다. */
  const XMAS_DEFAULT = { reserveStart: '2026-12-02', reserveEnd: '2026-12-20', pickupStart: '2026-12-18', pickupEnd: '2026-12-27', payMode: 'transfer', payHours: 24, bank: '신한은행 110-527-802731 이승준(디어마이베이커리)' };
  const kstDate = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const md = d => {
    const [y, m, dd] = d.split('-').map(Number);
    return T.md(m, dd, DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]);
  };
  /* 외국어 페이지에서 예약 화면(한국어)으로 갈 때는 언어를 붙여 안내 문구가 함께 보이게 해요 */
  const formUrl = (hash, date) => {
    const q = [date ? `date=${date}` : '', PRE ? `lang=${LANG}` : ''].filter(Boolean).join('&');
    return '/xmas' + (q ? '?' + q : '') + hash;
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
    if (!on) {
      /* 행사가 끝나 안내를 숨길 때는 그 안의 영상도 받지 않게 멈춥니다 */
      $$('[data-xmas-on] video').forEach(v => { v.removeAttribute('autoplay'); v.pause(); });
      return;
    }
    const e = c.event;
    const when = { before: md(e.reserveStart), open: md(e.reserveEnd), pickup: md(e.pickupEnd) }[c.phase];
    const href = PRE
      ? { before: PRE + '/xmas', open: PRE + '/xmas', pickup: formUrl('#lookup') }[c.phase]
      : { before: '/xmas', open: '/xmas#reserve', pickup: '/xmas#lookup' }[c.phase];
    const text = [T.bar[c.phase](when), T.barCta[c.phase], href];
    $$('[data-xmas-bar-text]').forEach(el => { el.textContent = text[0]; });
    $$('[data-xmas-bar-cta]').forEach(el => { el.textContent = text[1]; });
    $$('a.xbar').forEach(el => { el.setAttribute('href', text[2]); });
    $$('[data-xmas-reserve]').forEach(el => { el.textContent = c.phase === 'open' ? T.range.now(md(e.reserveEnd)) : T.range.span(md(e.reserveStart), md(e.reserveEnd)); });
    $$('[data-xmas-pickup]').forEach(el => { el.textContent = T.range.span(md(e.pickupStart), md(e.pickupEnd)); });
    $$('[data-xmas-pay]').forEach(el => { el.textContent = e.payMode === 'transfer' ? T.pay.transfer(e.payHours || 24) : T.pay.store; });
    /* 케이크 가격은 관리자 화면 설정값을 따라요 */
    const cake = (c.products || [])[0];
    if (cake && cake.price > 0) {
      const n = Number(cake.price).toLocaleString('en-US');
      const fmt = { won: n + '원', krw: '₩' + n, zh: n + '韩元', ja: n + 'ウォン' };
      $$('[data-xmas-price]').forEach(el => { el.textContent = fmt[el.dataset.xmasPrice] || n; });
    }
  };
  /* 메인 화면 맨 위 안내 문구: 예약 시작까지 며칠, 마감까지 며칠 */
  const daysBetween = (a, b) => Math.round((Date.UTC(...b.split('-').map((n, i) => i === 1 ? n - 1 : +n)) - Date.UTC(...a.split('-').map((n, i) => i === 1 ? n - 1 : +n))) / 864e5);
  const statusText = c => {
    const e = c.event, t = c.today || kstDate();
    if (c.phase === 'before') return T.status.before(md(e.reserveStart), daysBetween(t, e.reserveStart));
    if (c.phase === 'open') return T.status.open(daysBetween(t, e.reserveEnd));
    if (c.phase === 'pickup') return T.status.pickup(md(e.pickupEnd));
    return '';
  };
  const applyStatus = c => {
    $$('[data-xmas-status]').forEach(el => {
      el.textContent = statusText(c);
      el.className = 'x-status is-' + c.phase;
    });
    $$('[data-xmas-go]').forEach(el => {
      el.textContent = T.go[c.phase] || T.go.before;
      el.setAttribute('href', PRE
        ? (c.phase === 'pickup' ? formUrl('#lookup') : PRE + '/xmas#book')
        : (c.phase === 'pickup' ? '/xmas#lookup' : c.phase === 'open' ? '/xmas#reserve' : '/xmas'));
    });
  };
  /* 픽업 날짜 한 칸에 들어갈 내용. 메인 화면과 예약 페이지가 같은 모양을 씁니다. */
  const dateInfo = d => {
    const [y, m, dd] = d.date.split('-').map(Number);
    const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
    const ok = d.state === 'open' || d.state === 'few';
    const D = T.date;
    const isXmasDay = m === 12 && dd === 25;
    const special = m === 12 && dd === 24 ? D.eve : isXmasDay ? D.xmas : '';
    const label = d.state === 'few' ? D.left(d.left) : d.state === 'closed' ? D.closed : ok ? special : D.full;
    const word = d.state === 'few' ? D.left(d.left) : d.state === 'closed' ? D.wClosed : ok ? D.wOpen : D.wFull;
    return {
      m, d: dd, w, ok, label,
      aria: `${T.md2(m, dd, DAY[w])}, ${word}`,
      cls: 'x-date' + (d.state === 'few' ? ' is-few' : '') + (w === 0 || isXmasDay ? ' is-red' : '') + (ok ? '' : ' is-off'),
    };
  };
  const dateCell = (tag, d, info) => {
    const el = document.createElement(tag);
    el.className = info.cls;
    el.setAttribute('aria-label', info.aria);
    [['span', 'x-wd', DAY[info.w]], ['b', '', info.d], ['span', 'x-left', info.label]].forEach(([t, cls, text]) => {
      const part = document.createElement(t);
      if (cls) part.className = cls;
      part.textContent = text;
      el.append(part);
    });
    return el;
  };
  /* 메인 화면: 받을 날짜를 누르면 그 날짜가 골라진 채로 예약 화면이 열립니다 */
  const applyPick = c => {
    $$('[data-xmas-pick]').forEach(box => {
      const list = $('[data-xmas-dates]', box);
      const usable = (c.dates || []).filter(d => d.state === 'open' || d.state === 'few');
      const show = !!list && c.ready && c.phase === 'open' && usable.length > 0;
      box.hidden = !show;
      if (!show) return;
      list.replaceChildren(...c.dates.map(d => {
        const info = dateInfo(d);
        const cell = dateCell(info.ok ? 'a' : 'span', d, info);
        if (info.ok) cell.setAttribute('href', formUrl('#reserve', d.date));
        else cell.setAttribute('aria-disabled', 'true');
        return cell;
      }));
      list.style.setProperty('--n', c.dates.length);
    });
  };
  /* ---------- 방문 통계 (관리자 화면 KPI) ----------
     페이지를 열 때와 연락·지도·예약 버튼을 누를 때 짧게 알려요. 이름·연락처는 보내지 않고,
     같은 방문자를 하루 한 번만 세려고 이 기기에 무작위 번호 하나만 저장해요.
     관리자 화면에 로그인한 기기(사장님 기기)는 세지 않아요. */
  const track = (() => {
    const off = () => {};
    let vid = '';
    let isNew = 0;
    let start = 0;
    try {
      if (navigator.webdriver || localStorage.getItem('dmb-staff') === '1') return off;
      vid = localStorage.getItem('dmb-vid') || '';
      if (!/^[a-f0-9]{16}$/.test(vid)) {
        vid = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('dmb-vid', vid);
        isNew = 1;
      }
      if (!sessionStorage.getItem('dmb-sid')) { sessionStorage.setItem('dmb-sid', '1'); start = 1; }
    } catch (e) { return off; }
    const send = data => {
      const body = JSON.stringify(Object.assign({ v: vid, p: location.pathname }, data));
      try { if (navigator.sendBeacon && navigator.sendBeacon('/api/t', new Blob([body], { type: 'text/plain' }))) return; } catch (e) { /* 아래로 */ }
      try { fetch('/api/t', { method: 'POST', body, keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'text/plain' } }).catch(() => {}); } catch (e) { /* 무시 */ }
    };
    let utm = '';
    try { utm = new URLSearchParams(location.search).get('utm_source') || ''; } catch (e) { /* 무시 */ }
    send({ t: 'pv', n: isNew, s: start, r: start ? document.referrer.slice(0, 300) : '', u: start ? utm.slice(0, 40) : '' });
    const seen = {};
    return (name, once) => {
      if (once && seen[name]) return;
      seen[name] = 1;
      send({ t: 'ev', e: name });
    };
  })();
  /* 연락·지도·인스타그램 링크는 눌렀을 때 한 번씩 셉니다 */
  document.addEventListener('click', ev => {
    const el = ev.target.closest && ev.target.closest('a[href], [data-track]');
    if (!el) return;
    const href = el.getAttribute('href') || '';
    let name = el.dataset.track || '';
    if (!name) {
      if (href.startsWith('tel:')) name = 'tel';
      else if (/pf\.kakao\.com/.test(href)) name = 'kakao';
      else if (/instagram\.com/.test(href)) name = 'insta';
      else if (/map\.naver\.com|naver\.me/.test(href)) name = 'map_naver';
      else if (/map\.kakao\.com|kko\.to/.test(href)) name = 'map_kakao';
      else if (/maps\.google\.|google\.[a-z.]+\/maps|maps\.app\.goo\.gl/.test(href)) name = 'map_google';
      else if (el.closest('[data-xmas-pick]') && el.matches('a')) name = 'xmas_date';
      else if (el.closest('details.lang') && el.matches('a')) name = 'lang';
    }
    if (name) track(name);
  }, true);

  const isXmasPage = !!document.getElementById('xmasPage');
  /* 날짜별 남은 수량은 자주 바뀌어서, 메인 화면과 예약 페이지는 늘 새로 받아 옵니다 */
  const xmasReady = loadXmas(isXmasPage || !!$('[data-xmas-pick]'));
  xmasReady.then(c => { applyXmas(c); applyStatus(c); applyPick(c); });
  window.DMB = { xmas: xmasReady, reloadXmas: () => loadXmas(true).then(c => { applyXmas(c); return c; }), md, dateInfo, dateCell, lang: LANG, track };

  /* ---------- 홍보 영상 ----------
     화면에 보이면 소리 없이 바로 재생하고, 화면에서 벗어나면 멈춥니다.
     절전 모드처럼 자동 재생이 막힌 기기에서는 손님이 화면을 처음 건드릴 때 시작해요.
     손님이 직접 멈춘 뒤에는 다시 재생을 누를 때까지 그대로 둡니다. */
  $$('[data-film]').forEach(box => {
    const film = $('video', box), playBtn = $('[data-film-play]', box), soundBtn = $('[data-film-sound]', box);
    if (!film || !playBtn || !soundBtn) return;
    let held = false;    // 손님이 직접 멈춤
    let inView = !('IntersectionObserver' in window);   // 화면에 보이는지 (보이기 시작하면 아래 관찰자가 알려 줘요)
    film.muted = true;
    film.defaultMuted = true;
    film.playsInline = true;
    film.removeAttribute('controls');
    box.classList.add('is-custom');
    const sync = () => {
      const on = !film.paused;
      playBtn.dataset.state = on ? 'playing' : 'paused';
      playBtn.lastElementChild.textContent = on ? T.film.pause : T.film.play;
      soundBtn.dataset.state = film.muted ? 'muted' : 'sound';
      soundBtn.lastElementChild.textContent = film.muted ? T.film.soundOn : T.film.soundOff;
    };
    const shown = () => !box.closest('[hidden]') && document.visibilityState !== 'hidden';
    const start = () => {
      if (held || !inView || !shown() || !film.paused) return;
      const p = film.play();
      if (p && p.catch) p.catch(sync);
    };
    ['play', 'playing', 'pause', 'volumechange'].forEach(ev => film.addEventListener(ev, sync));
    playBtn.addEventListener('click', () => {
      if (film.paused) { held = false; start(); } else { held = true; film.pause(); }
    });
    soundBtn.dataset.track = 'sound';
    soundBtn.addEventListener('click', () => {
      film.muted = !film.muted;
      if (!film.muted && film.paused) { held = false; start(); }
    });
    film.addEventListener('click', () => playBtn.click());
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => {
        inView = e.isIntersecting;
        if (inView) start(); else if (!film.paused) film.pause();
      }, { threshold: 0.2 }).observe(film);
    }
    /* 자동 재생이 막혔을 때: 화면을 건드리는 첫 동작에 맞춰 다시 시도 */
    const kickEvents = ['pointerup', 'touchend', 'click', 'keydown'];
    const kick = () => start();
    kickEvents.forEach(ev => window.addEventListener(ev, kick, { passive: true }));
    film.addEventListener('playing', () => kickEvents.forEach(ev => window.removeEventListener(ev, kick)), { once: true });
    film.addEventListener('canplay', start);
    document.addEventListener('visibilitychange', start);
    window.addEventListener('pageshow', start);
    start();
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
    menuBtn.textContent = open ? T.menu.close : T.menu.open;
    document.body.classList.toggle('nav-open', open);
  };
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  }

  // 언어 고르기: 바깥을 누르거나 Esc를 누르면 닫혀요
  $$('details.lang').forEach(box => {
    document.addEventListener('click', e => { if (box.open && !box.contains(e.target)) box.open = false; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && box.open) { box.open = false; $('summary', box).focus(); } });
  });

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
      return { open: true, text: left <= 1 ? T.hours.soon : T.hours.open };
    }
    if (workday && h < HOURS.open) return { open: false, text: T.hours.morning };
    let nd = (d + 1) % 7;
    let label = T.hours.tomorrow;
    while (HOURS.closedDays.includes(nd)) { nd = (nd + 1) % 7; label = T.hours.dayName(nd); }
    if (!workday) return { open: false, text: T.hours.rest(label) };
    return { open: false, text: T.hours.done(label) };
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
      btn.textContent = ok ? T.copied : T.copyFail;
      setTimeout(() => { btn.textContent = label; }, 2200);
    });
  });

  // 공유하기: 휴대폰에서는 공유 창(카카오톡 등)을 열고, 안 되는 기기에서는 주소를 복사해요
  $$('[data-share]').forEach(btn => {
    btn.dataset.track = 'share';
    const label = btn.textContent;
    btn.hidden = false;
    btn.addEventListener('click', async () => {
      const data = { title: btn.dataset.shareTitle || document.title, url: btn.dataset.shareUrl || location.href };
      if (navigator.share) {
        try { await navigator.share(data); } catch (e) { /* 손님이 공유 창을 닫은 경우 */ }
        return;
      }
      btn.textContent = (await copy(data.url)) ? T.linkCopied : T.shareFail;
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

    /* 문의 보내기: 홈페이지에서 바로 매장으로 보내요 (매장 메일로 알림이 가요) */
    const sendBtn = $('#sendMsg');
    const agree = $('#f-agree');
    if (sendBtn) {
      const need = [['name', '성함을'], ['tel', '연락처를']];
      const mark = el => {
        el.setAttribute('aria-invalid', 'true');
        el.focus();
        el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true });
      };
      let busy = false;
      sendBtn.addEventListener('click', async () => {
        if (busy) return;
        const v = render();
        const miss = need.find(([k]) => !v[k]);
        if (miss) { toast.textContent = `${miss[1]} 적어 주세요.`; return mark(form.elements[miss[0]]); }
        if (!/^0\d{8,10}$/.test(v.tel.replace(/\D/g, ''))) { toast.textContent = '연락처를 정확히 적어 주세요. 답을 드릴 번호예요.'; return mark(form.elements.tel); }
        if (!v.items && !v.note) { toast.textContent = '품목과 수량이나 요청사항을 적어 주세요.'; return mark(form.elements.items); }
        if (agree && !agree.checked) { toast.textContent = '개인정보 수집·이용에 동의해 주세요.'; return agree.focus(); }
        busy = true;
        sendBtn.disabled = true;
        sendBtn.textContent = '보내는 중…';
        toast.textContent = '';
        let res = null;
        try {
          const r = await fetch('/api/inquiry', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ name: v.name, phone: v.tel, kind: v.kind, date: v.date, time: v.time, items: v.items, note: v.note, agree: true, website: (form.elements.website || {}).value || '' }),
          });
          res = await r.json().catch(() => null);
        } catch (e) { res = null; }
        busy = false;
        sendBtn.disabled = false;
        sendBtn.textContent = '문의 보내기';
        if (!res || !res.ok) {
          toast.textContent = (res && res.message) || '보내지 못했어요. 인터넷 연결을 확인하거나, 메시지를 복사해 카카오톡으로 보내 주세요.';
          if (res && res.code === 'phone') mark(form.elements.tel);
          if (res && res.code === 'name') mark(form.elements.name);
          return;
        }
        /* 보낸 뒤에는 품목·요청사항만 비우고, 성함·연락처는 다음 문의를 위해 남겨 둬요 */
        ['items', 'note'].forEach(k => { form.elements[k].value = ''; });
        if (agree) agree.checked = false;
        render();
        msg.textContent = `문의를 보냈어요.\n\n매장에서 확인하는 대로 적어 주신 번호(${v.tel})로 연락드릴게요. 영업시간이 끝난 뒤에 보낸 문의는 다음 영업일에 연락드려요.\n\n급한 예약은 전화 031-8073-8855로 주세요.`;
        msg.classList.add('is-sent');
        toast.textContent = '문의를 보냈어요.';
        const restore = () => { msg.classList.remove('is-sent'); render(); };
        form.addEventListener('input', restore, { once: true });
      });
    }

    copyBtn.dataset.track = 'copy_msg';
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
