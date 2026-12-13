// Nick verification against a mocked ekşi (EKSI_VERIFY=auto and manual).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, login, PASSWORD } from './_helpers.js';
import { entryPage, profilePage } from './_fixtures.js';

const EKSI = 'https://eksisozluk.com';

/** Mutable fake ekşi: url -> { status, body, headers } | Error */
function fakeEksi() {
  const pages = new Map();
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    const r = pages.get(String(url));
    if (!r) return new Response('yok', { status: 404, headers: { 'content-type': 'text/html' } });
    if (r instanceof Error) throw r;
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: { 'content-type': 'text/html; charset=utf-8', ...(r.headers || {}) } });
  };
  return { pages, calls, fetch };
}

async function startVerification(t, c, nick, password = PASSWORD) {
  await c.page('/kayit');
  const r = await c.post('/api/verify/start', { nick, password, adult: true });
  assert.equal(r.status, 200, r.text);
  t.tick(5000);
  return r.json.verification;
}

async function check(t, c, body) {
  t.tick(5000);
  const r = await c.post('/api/verify/check', body);
  assert.equal(r.status, 200, r.text);
  return r.json;
}

let t;
let eksi;
before(async () => {
  eksi = fakeEksi();
  t = await startApp({ EKSI_VERIFY: 'auto', ADMIN_NICKS: 'moderatör' }, { fetch: eksi.fetch });
});
after(() => t.close());

test('entry method: the nick is taken as ekşi prints it', async () => {
  const c = t.client();
  const v = await startVerification(t, c, 'Hede-Hödö');
  assert.equal(v.nick, 'hede-hödö');
  assert.deepEqual(v.methods, ['entry', 'bio']);
  eksi.pages.set(`${EKSI}/entry/777`, { body: entryPage({ id: 777, author: 'hede hödö', content: `pena hakkında bir şeyler.<br><br>edit: ${v.code}` }) });
  const r = await check(t, c, { method: 'entry', entry: 'https://eksisozluk.com/entry/777?ref=x' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(eksi.calls.at(-1), `${EKSI}/entry/777`, 'only the entry number is used to build the url');
  const u = t.app.db.get("SELECT * FROM users WHERE verify_method = 'entry'");
  assert.equal(u.nick, 'hede hödö');
  const ver = t.app.db.get('SELECT * FROM verifications WHERE code = ?', v.code);
  assert.equal(ver.status, 'done');
  assert.equal(ver.evidence, `${EKSI}/entry/777`);
  await c.page('/panel');
  await c.post('/api/auth/logout');
  assert.equal((await login(t.client(), 'hede hödö')).status, 200);
});

test('entry method: someone else\'s entry, a missing code or a code in the comments fail', async () => {
  const c = t.client();
  const v = await startVerification(t, c, 'sahtekar');
  eksi.pages.set(`${EKSI}/entry/1001`, { body: entryPage({ id: 1001, author: 'ssg', content: `edit: ${v.code}` }) });
  let r = await check(t, c, { method: 'entry', entry: '1001' });
  assert.equal(r.ok, false);
  assert.match(r.message, /senin nickinle yazılmamış/);
  assert.equal(r.canQueue, false);
  assert.equal(r.reason, undefined, 'internal reason codes are not sent');

  eksi.pages.set(`${EKSI}/entry/1002`, {
    body: entryPage({ id: 1002, author: 'sahtekar', content: 'kod yok burada', extra: `<li data-id="9" data-author="sahtekar"><div class="content">${v.code}</div></li>` }),
  });
  r = await check(t, c, { method: 'entry', entry: '1002' });
  assert.equal(r.ok, false);
  assert.match(r.message, /kodu entry'nde göremedim/);
  assert.equal(r.canQueue, false);

  r = await check(t, c, { method: 'entry', entry: '424242' });
  assert.equal(r.ok, false);
  assert.match(r.message, /böyle bir sayfa yok/);
  assert.equal(t.app.db.get("SELECT COUNT(*) AS c FROM users WHERE nick = 'sahtekar'").c, 0);
});

test('bio method', async () => {
  const c = t.client();
  const v = await startVerification(t, c, 'biyografici');
  eksi.pages.set(`${EKSI}/biri/biyografici`, { body: profilePage({ nick: 'biyografici', bio: `merhaba. ${v.code}` }) });
  const r = await check(t, c, { method: 'bio' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(t.app.db.get('SELECT verify_method FROM users WHERE nick = ?', 'biyografici').verify_method, 'bio');
});

test('checks are throttled and capped', async () => {
  const c = t.client();
  const v = await startVerification(t, c, 'sabirsiz');
  eksi.pages.set(`${EKSI}/entry/2001`, { body: entryPage({ id: 2001, author: 'sabirsiz', content: 'henüz kod yok' }) });
  assert.equal((await check(t, c, { method: 'entry', entry: '2001' })).ok, false);
  const fast = await c.post('/api/verify/check', { method: 'entry', entry: '2001' });
  assert.equal(fast.status, 429, 'a second check right away is refused');
  for (let i = 0; i < 11; i++) await check(t, c, { method: 'entry', entry: '2001' });
  t.tick(5000);
  const capped = await c.post('/api/verify/check', { method: 'entry', entry: '2001' });
  assert.equal(capped.status, 429);
  assert.match(capped.json.error, /çok fazla deneme/);
  assert.ok(v.code);
});

test('ekşi unreachable: queue for an admin, who approves', async () => {
  // the admin registers first (through ekşi, like everyone)
  const admin = t.client();
  const av = await startVerification(t, admin, 'moderatör');
  eksi.pages.set(`${EKSI}/entry/3000`, { body: entryPage({ id: 3000, author: 'moderatör', content: `kod: ${av.code}` }) });
  assert.equal((await check(t, admin, { method: 'entry', entry: '3000' })).ok, true);
  await admin.page('/admin');

  const c = t.client();
  const v = await startVerification(t, c, 'şanssız');
  eksi.pages.set(`${EKSI}/entry/3001`, new TypeError('fetch failed'));
  const r = await check(t, c, { method: 'entry', entry: '3001' });
  assert.equal(r.ok, false);
  assert.match(r.message, /ulaşamıyorum/);
  assert.equal(r.canQueue, true);
  const q = await c.post('/api/verify/queue', { method: 'entry', entry: 'eksisozluk.com/entry/3001' });
  assert.equal(q.status, 200, q.text);
  assert.equal(q.json.verification.status, 'queued');
  assert.equal((await c.get('/api/verify')).json.verification.status, 'queued');

  const page = await admin.page('/admin');
  assert.match(page.text, /şanssız/);
  assert.match(page.text, new RegExp(v.code));
  const ver = t.app.db.get('SELECT id, evidence FROM verifications WHERE code = ?', v.code);
  assert.equal(ver.evidence, `${EKSI}/entry/3001`);
  const stranger = t.client();
  await stranger.page('/');
  assert.equal((await stranger.post(`/api/admin/verifications/${ver.id}/approve`)).status, 404);
  // the admin types the author nick read on the evidence page; it must match the claimed nick
  assert.equal((await admin.post(`/api/admin/verifications/${ver.id}/approve`, { nick: 'başka biri' })).status, 400);
  assert.equal((await admin.post(`/api/admin/verifications/${ver.id}/approve`, { nick: 'Şanssız' })).status, 200);
  assert.equal((await admin.post(`/api/admin/verifications/${ver.id}/approve`)).status, 404, 'only once');
  assert.equal((await login(t.client(), 'şanssız')).status, 200);
});

test('admin can reject a queued verification', async () => {
  const admin = t.client();
  await login(admin, 'moderatör');
  const c = t.client();
  const v = await startVerification(t, c, 'reddedilen');
  eksi.pages.set(`${EKSI}/entry/3002`, new TypeError('fetch failed'));
  await check(t, c, { method: 'entry', entry: '3002' });
  await c.post('/api/verify/queue', { method: 'entry', entry: '3002' });
  const ver = t.app.db.get('SELECT id FROM verifications WHERE code = ?', v.code);
  assert.equal((await admin.post(`/api/admin/verifications/${ver.id}/reject`, { note: 'kod yoktu' })).status, 200);
  assert.equal((await login(t.client(), 'reddedilen')).status, 401);
});

test('a bot wall pauses fetching instead of hammering ekşi', async () => {
  const c = t.client();
  await startVerification(t, c, 'duvarci');
  eksi.pages.set(`${EKSI}/entry/4001`, { status: 403, headers: { 'cf-mitigated': 'challenge' }, body: '<html><title>Just a moment...</title></html>' });
  const before = eksi.calls.length;
  const r1 = await check(t, c, { method: 'entry', entry: '4001' });
  assert.equal(r1.ok, false);
  assert.equal(r1.canQueue, true);
  assert.equal(eksi.calls.length, before + 1);
  const r2 = await check(t, c, { method: 'entry', entry: '4001' });
  assert.equal(r2.ok, false);
  assert.equal(eksi.calls.length, before + 1, 'no request while paused');
  assert.ok(t.logs.some((l) => /pausing verification fetches/.test(l.join(' '))));
  t.tick(16 * 60e3); // the pause is over (and so is this code: start again)
});

test('manual mode: every verification goes to the admin', async () => {
  const m = await startApp({ EKSI_VERIFY: 'manual' }, { fetch: async () => assert.fail('manual mode must not fetch') });
  try {
    const c = m.client();
    await startVerification(m, c, 'elleonay');
    const r = await check(m, c, { method: 'entry', entry: '5001' });
    assert.equal(r.ok, false);
    assert.equal(r.canQueue, true);
    assert.equal((await c.post('/api/verify/queue', { method: 'bio' })).status, 200);
  } finally {
    await m.close();
  }
});

test('EKSI_METHODS limits the methods', async () => {
  const m = await startApp({ EKSI_VERIFY: 'auto', EKSI_METHODS: 'entry' }, { fetch: eksi.fetch });
  try {
    const c = m.client();
    const v = await startVerification(m, c, 'tekyol');
    assert.deepEqual(v.methods, ['entry']);
    m.tick(5000);
    assert.equal((await c.post('/api/verify/check', { method: 'bio' })).status, 400);
  } finally {
    await m.close();
  }
});

test('capital ASCII I is refused at registration', async () => {
  const c = t.client();
  await c.page('/kayit');
  const r = await c.post('/api/verify/start', { nick: 'Ilık', password: PASSWORD, adult: true });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /küçük harfle/);
});
