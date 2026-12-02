/*
 * 디어 마이 베이커리 — 알림 메일 보내기 (Cloudflare Worker: dearmybakery-mail)
 *
 * 홈페이지(Pages)의 _worker.js가 서비스 바인딩(MAILER)으로만 부르는 작은 Worker입니다.
 * 인터넷 주소(workers.dev)는 꺼 두었고, 다른 곳에서 들어온 요청은 404로 돌려보냅니다.
 *
 * 받는 주소는 Cloudflare Email Routing의 '확인된 주소(Destination addresses)'여야 합니다.
 * 확인 전인 주소는 그 주소만 실패로 기록되고, 나머지 주소에는 그대로 보냅니다.
 */

const FROM = { email: 'noreply@dearmybakery.shop', name: '디어 마이 베이커리' };
const isEmail = (v) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v);
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    /* 서비스 바인딩으로 들어온 요청만 받아요 (홈페이지에서 정한 내부 주소) */
    if (url.hostname !== 'mailer.internal') return new Response('Not found', { status: 404 });
    if (request.method !== 'POST' || url.pathname !== '/send') return json({ ok: false, error: 'not_found' }, 404);
    if (!env.EMAIL) return json({ ok: false, error: 'no_email_binding', results: [] }, 500);

    let m;
    try {
      m = await request.json();
    } catch {
      return json({ ok: false, error: 'bad_json', results: [] }, 400);
    }
    const to = [...new Set((Array.isArray(m.to) ? m.to : [m.to]).filter(isEmail).map((v) => v.toLowerCase()))].slice(0, 10);
    const subject = String(m.subject || '').slice(0, 200);
    const text = String(m.text || '').slice(0, 20000);
    const html = String(m.html || '').slice(0, 100000);
    if (!to.length || !subject || (!text && !html)) return json({ ok: false, error: 'bad_message', results: [] }, 400);

    /* 주소마다 따로 보내서, 한 주소가 확인 전이어도 다른 주소에는 메일이 가게 합니다 */
    const results = [];
    for (const addr of to) {
      try {
        const sent = await env.EMAIL.send({ to: addr, from: FROM, subject, text: text || undefined, html: html || undefined });
        results.push({ to: addr, ok: true, id: (sent && sent.messageId) || '' });
      } catch (e) {
        results.push({ to: addr, ok: false, code: (e && e.code) || '', error: String((e && e.message) || e).slice(0, 200) });
        console.error('send failed', addr, e && e.code, e && e.message);
      }
    }
    return json({ ok: results.some((r) => r.ok), results });
  },
};
