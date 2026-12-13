// HTTP-level tests: pages, headers, csrf, accounts.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, login, publishQuiz, sampleQuiz, PASSWORD } from './_helpers.js';

let t;
before(async () => {
  t = await startApp({ ADMIN_NICKS: 'adminci' });
});
after(() => t.close());

test('public pages render with security headers', async () => {
  const c = t.client();
  for (const url of ['/', '/giris', '/kayit', '/kesfet', '/nasil']) {
    const r = await c.page(url);
    assert.equal(r.status, 200, url);
    assert.match(r.headers.get('content-type'), /text\/html/);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.text, /<meta name="csrf" content="[0-9a-f]{40}">/);
    // no inline scripts or inline style attributes (CSP would block them anyway)
    assert.doesNotMatch(r.text, /<script(?![^>]*\b(?:src=|type="application\/json"))[^>]*>/i, `${url}: inline script`);
    assert.doesNotMatch(r.text, /\sstyle="/i, `${url}: inline style`);
  }
  assert.equal((await c.get('/healthz')).text, 'ok');
  assert.match((await c.get('/robots.txt')).text, /Disallow: \/s\//);
});

test('404s, 405s and redirects', async () => {
  const c = t.client();
  assert.equal((await c.get('/yok-boyle-bir-sayfa')).status, 404);
  assert.equal((await c.get('/t/aaaaaaa')).status, 404);
  assert.equal((await c.get('/s/zzzzzzzz')).status, 404);
  assert.equal((await c.get('/u/kimse-yok')).status, 404);
  assert.equal((await c.get('/admin')).status, 404, 'admin is hidden from guests');
  const p = await c.get('/panel');
  assert.equal(p.status, 303);
  assert.equal(p.location, '/giris?next=%2Fpanel');
  const api = await c.get('/api/attempts/1');
  assert.equal(api.status, 401);
  assert.equal(api.json.error, 'önce giriş yap');
  await c.page('/');
  assert.equal((await c.put('/api/attempts', {})).status, 405);
});

test('static files: served with mime types, no traversal', async () => {
  const c = t.client();
  const css = await c.get('/static/css/app.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const sh = await c.get('/shared/scoring.js');
  assert.equal(sh.status, 200);
  assert.match(sh.headers.get('content-type'), /javascript/);
  for (const bad of ['/static/../server/config.js', '/static/%2e%2e/server/config.js', '/static/..%2fserver%2fconfig.js', '/shared/../server/security.js', '/static/.hidden.js', '/static/js/builder.js%00.css']) {
    const r = await c.get(bad);
    assert.notEqual(r.status, 200, bad);
    assert.doesNotMatch(r.text, /loadOrCreateSecret|hashPassword/, bad);
  }
  const etag = css.headers.get('etag');
  assert.equal((await c.get('/static/css/app.css', { headers: { 'if-none-match': etag } })).status, 304);
});

test('csrf: writes need the token and a same-origin Origin', async () => {
  const c = t.client();
  await c.page('/kayit');
  const body = { nick: 'csrfci', password: PASSWORD, adult: true };
  const noToken = await c.post('/api/verify/start', body, { headers: { 'x-csrf-token': null } });
  assert.equal(noToken.status, 403);
  const wrong = await c.post('/api/verify/start', body, { headers: { 'x-csrf-token': 'a'.repeat(40) } });
  assert.equal(wrong.status, 403);
  const evil = await c.post('/api/verify/start', body, { headers: { origin: 'https://evil.example' } });
  assert.equal(evil.status, 403);
  assert.equal(evil.json.error, 'izin verilmeyen kaynak');
  const evilRef = await c.post('/api/verify/start', body, { headers: { origin: null, referer: 'https://evil.example/x' } });
  assert.equal(evilRef.status, 403);
  // a token from another browser does not work either
  const other = t.client();
  await other.page('/kayit');
  const stolen = await c.post('/api/verify/start', body, { headers: { 'x-csrf-token': other.csrf } });
  assert.equal(stolen.status, 403);
  const ok = await c.post('/api/verify/start', body);
  assert.equal(ok.status, 200, ok.text);
  assert.match(ok.json.verification.code, /^uyumluk-[2-9a-hjkmnp-z]{6}$/);
});

test('bad input: json errors, size limits, content types', async () => {
  const c = t.client();
  await c.page('/kayit');
  assert.equal((await c.req('POST', '/api/verify/start', { rawBody: '{nope' })).status, 400);
  assert.equal((await c.req('POST', '/api/verify/start', { rawBody: 'x=1', contentType: 'text/plain' })).status, 415);
  assert.equal((await c.req('POST', '/api/verify/start', { rawBody: JSON.stringify({ pad: 'x'.repeat(70 * 1024) }) })).status, 413);
});

test('registration: validation and the code flow (dev mode)', async () => {
  const c = t.client();
  await c.page('/kayit');
  const bad = async (body, status, re) => {
    const r = await c.post('/api/verify/start', body);
    assert.equal(r.status, status, r.text);
    if (re) assert.match(r.json.error, re);
  };
  await bad({ nick: '<script>', password: PASSWORD, adult: true }, 400, /nick/);
  await bad({ nick: 'a'.repeat(61), password: PASSWORD, adult: true }, 400, /nick/);
  await bad({ nick: 'hede', password: 'kısa', adult: true }, 400, /şifre/);
  await bad({ nick: 'hede', password: PASSWORD }, 400, /18/);
  await bad({ nick: 'hede', password: PASSWORD, adult: 'true' }, 400, /18/);

  const v = await register(t, c, 'Hede  Hödö');
  assert.equal(v.nick, 'hede hödö');
  assert.equal(v.purpose, 'register');
  assert.ok(!c.cookie('uy_vf'), 'verification cookie cleared after success');
  const panel = await c.page('/panel');
  assert.equal(panel.status, 200);
  assert.match(panel.text, /hede hödö/);
  // a logged-in user is sent away from /kayit
  assert.equal((await c.get('/kayit')).status, 303);
});

test('check needs an open verification and an entry link', async () => {
  const c = t.client();
  await c.page('/kayit');
  assert.equal((await c.post('/api/verify/check', { method: 'entry', entry: '123' })).status, 404);
  await c.post('/api/verify/start', { nick: 'linksiz', password: PASSWORD, adult: true });
  t.tick(5000);
  const r = await c.post('/api/verify/check', { method: 'entry', entry: 'https://evil.example/entry/1' });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /entry linkini anlayamadım/);
  const m = await c.post('/api/verify/check', { method: 'telepati', entry: '1' });
  assert.equal(m.status, 400);
  // expired codes are refused
  t.tick(61 * 60e3);
  const e = await c.post('/api/verify/check', { method: 'entry', entry: '1' });
  assert.equal(e.status, 410);
});

test('login, wrong password, logout, password change', async () => {
  const c = t.client();
  await register(t, c, 'girisci');
  const out = await c.post('/api/auth/logout');
  assert.equal(out.status, 200);
  assert.ok(!c.cookie('uy_sid'));
  assert.equal((await c.get('/panel')).status, 303);

  const wrong = await login(c, 'girisci', 'yanlis-sifre');
  assert.equal(wrong.status, 401);
  const nobody = await login(c, 'hic-olmayan', PASSWORD);
  assert.equal(nobody.status, 401);
  assert.equal(nobody.json.error, wrong.json.error, 'same message for unknown nick and wrong password');

  const ok = await login(c, '  GIRISCI ', PASSWORD); // capital ASCII I read as i, spaces trimmed
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.next, '/panel');
  const evilNext = await (async () => {
    const d = t.client();
    await d.page('/giris');
    return d.post('/api/auth/login', { nick: 'girisci', password: PASSWORD, next: '//evil.example/x' });
  })();
  assert.equal(evilNext.json.next, '/panel', 'open redirect blocked');

  const ch = await c.post('/api/auth/password', { old: 'yanlis', new: 'yeni-sifre-123' });
  assert.equal(ch.status, 400);
  const ch2 = await c.post('/api/auth/password', { old: PASSWORD, new: 'yeni-sifre-123' });
  assert.equal(ch2.status, 200);
  await c.post('/api/auth/logout');
  assert.equal((await login(c, 'girisci', PASSWORD)).status, 401);
  assert.equal((await login(c, 'girisci', 'yeni-sifre-123')).status, 200);
});

test('login is rate limited per nick', async () => {
  const c = t.client();
  await register(t, c, 'hedef');
  const d = t.client();
  await d.page('/giris');
  let last;
  for (let i = 0; i < 7; i++) last = await d.post('/api/auth/login', { nick: 'hedef', password: `deneme-${i}-xx` });
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
  t.tick(11 * 60e3);
});

test('re-verifying a nick resets the password and logs out old sessions', async () => {
  const a = t.client();
  await register(t, a, 'unutkan');
  const b = t.client();
  const v = await register(t, b, 'unutkan', 'baska-sifre-1');
  assert.equal(v.purpose, 'reset');
  assert.equal((await a.get('/panel')).status, 303, 'old session is gone');
  assert.equal((await login(t.client(), 'unutkan', PASSWORD)).status, 401);
  assert.equal((await login(t.client(), 'unutkan', 'baska-sifre-1')).status, 200);
});

test('the quiz title is escaped everywhere', async () => {
  const c = t.client();
  await register(t, c, 'xssci');
  const q = await publishQuiz(c, sampleQuiz());
  const guest = t.client();
  for (const url of [`/t/${q.slug}`, '/u/xssci', `/panel/test/${q.id}`]) {
    const r = await (url.startsWith('/panel') ? c : guest).page(url);
    assert.equal(r.status, 200, url);
    assert.doesNotMatch(r.text, /<script>alert\(1\)<\/script>/, url);
  }
  assert.match((await guest.page(`/t/${q.slug}`)).text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('quiz drafts: owner only, limits, publish validation', async () => {
  const c = t.client();
  await register(t, c, 'yazar1');
  const other = t.client();
  await register(t, other, 'meraklı');

  const r = await c.post('/api/quizzes', { starter: true });
  assert.equal(r.status, 200);
  const page = await c.page(`/panel/test/${r.json.id}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /yazar1 ile uyumlu musun/);

  assert.equal((await other.page(`/panel/test/${r.json.id}`)).status, 404);
  assert.equal((await other.put(`/api/quizzes/${r.json.id}`, { draft: { title: 'ele geçirdim' } })).status, 404);
  assert.equal((await other.post(`/api/quizzes/${r.json.id}/publish`, {})).status, 404);
  assert.equal((await other.post(`/api/quizzes/${r.json.id}/status`, { status: 'deleted' })).status, 404);

  const empty = await c.post(`/api/quizzes/${r.json.id}/publish`, { draft: { title: 'x', questions: [] } });
  assert.equal(empty.status, 422);
  assert.ok(empty.json.errors.length >= 2);

  const save = await c.put(`/api/quizzes/${r.json.id}`, { draft: sampleQuiz() });
  assert.equal(save.status, 200);
  assert.equal(save.json.questions, 5);
  const pub = await c.post(`/api/quizzes/${r.json.id}/publish`, {});
  assert.equal(pub.status, 200, pub.text);
  assert.equal(pub.json.num, 1);
  assert.equal(pub.json.status, 'open');
  assert.equal(pub.json.url, `${t.base}/t/${pub.json.slug}`);

  const closed = await c.post(`/api/quizzes/${r.json.id}/status`, { status: 'closed' });
  assert.equal(closed.json.status, 'closed');
  const start = await other.post('/api/attempts', { slug: pub.json.slug });
  assert.equal(start.status, 403, 'closed quizzes take no new solvers');
  await c.post(`/api/quizzes/${r.json.id}/status`, { status: 'open' });
  assert.equal((await c.post(`/api/quizzes/${r.json.id}/status`, { status: 'hacked' })).status, 400);
  await c.post(`/api/quizzes/${r.json.id}/status`, { status: 'deleted' });
  assert.equal((await t.client().get(`/t/${pub.json.slug}`)).status, 404);
});

test('admin pages: only for ADMIN_NICKS', async () => {
  const c = t.client();
  await register(t, c, 'sıradan');
  assert.equal((await c.get('/admin')).status, 404);
  assert.equal((await c.post('/api/admin/users/1/ban', { banned: true })).status, 404);
  const admin = t.client();
  await register(t, admin, 'adminci');
  const page = await admin.page('/admin');
  assert.equal(page.status, 200);
  assert.match(page.text, /sıradan/);
});

test('banned users lose their sessions and cannot log in or re-register', async () => {
  const admin = t.client();
  await login(admin, 'adminci');
  const c = t.client();
  await register(t, c, 'troll');
  const q = await publishQuiz(c);
  const id = t.app.db.get('SELECT id FROM users WHERE nick = ?', 'troll').id;
  assert.equal((await admin.post(`/api/admin/users/${id}/ban`, { banned: true })).status, 200);
  assert.equal((await c.get('/panel')).status, 303);
  assert.equal((await login(t.client(), 'troll')).status, 403);
  const again = t.client();
  await again.page('/kayit');
  assert.equal((await again.post('/api/verify/start', { nick: 'troll', password: PASSWORD, adult: true })).status, 403);
  const quiz = t.app.db.get('SELECT status, listed FROM quizzes WHERE id = ?', q.id);
  assert.equal(quiz.status, 'closed');
  assert.equal(quiz.listed, 0);
});
