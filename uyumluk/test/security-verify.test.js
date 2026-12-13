// Nick canonicalisation, the admin queue gate, open-verification caps, ekşi
// challenge handling and what an account deletion leaves behind.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, login, publishQuiz, solve, PASSWORD } from './_helpers.js';
import { entryPage } from './_fixtures.js';
import { normalizeNick, isValidNick, nickKey, hmac } from '../server/security.js';
import { nickSlug, makeEksiClient, isHardChallenge } from '../server/eksi.js';
import { makeVerify } from '../server/services/verify.js';

const EKSI = 'https://eksisozluk.com';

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

async function start(t, c, nick, password = PASSWORD) {
  await c.page('/kayit');
  const r = await c.post('/api/verify/start', { nick, password, adult: true });
  t.tick(5000);
  return r;
}

async function check(t, c, body) {
  t.tick(5000);
  const r = await c.post('/api/verify/check', body);
  assert.equal(r.status, 200, r.text);
  return r.json;
}

// ---------------------------------------------------------------------------
// S1: one canonical nick form

test('canonical nick: spaces and hyphens fold, lookalike letters are refused', () => {
  for (const n of ['ali veli', 'ali-veli', 'ali  veli', 'Ali--Veli', ' ali - veli ']) assert.equal(normalizeNick(n), 'ali veli', n);
  assert.equal(nickKey('s', 'ali-veli'), nickKey('s', 'ali veli'));
  assert.equal(normalizeNick('Hede-Hödö'), 'hede hödö');
  for (const ok of ['ali veli', 'ali-veli', 'şğüçöı', 'kâğıt', "dr. o'neil_2"]) assert.ok(isValidNick(ok), ok);
  for (const bad of ['аli', 'ａli', 'aliο', 'a😀', 'x'.repeat(61), '-', '']) assert.ok(!isValidNick(bad), bad);
  assert.equal(normalizeNick(normalizeNick('ＡLİ-veli')), normalizeNick('ＡLİ-veli'), 'idempotent');
});

test("'ali veli', 'ali-veli' and 'ali  veli' are one account with one attempt per quiz", async () => {
  const t = await startApp();
  try {
    const owner = t.client();
    await register(t, owner, 'sahibi');
    const quiz = await publishQuiz(owner);

    const a = t.client();
    await register(t, a, 'ali veli');
    await solve(t, a, quiz.slug, 'bad');
    const first = t.app.db.get("SELECT id FROM users WHERE nick = 'ali veli'");

    for (const variant of ['ali-veli', 'ali  veli', 'Ali-Veli']) {
      const c = t.client();
      await register(t, c, variant); // proves the same nick again: same account (a password reset)
      const s = await c.post('/api/attempts', { slug: quiz.slug });
      assert.equal(s.status, 200, s.text);
      assert.equal(s.json.status, 'done', `${variant}: no second attempt`);
      assert.equal((await login(t.client(), variant)).status, 200);
    }
    assert.equal(t.app.db.get("SELECT COUNT(*) AS c FROM users WHERE nick_key = ?", nickKey(t.cfg.secret, 'ali veli')).c, 1);
    assert.equal(t.app.db.get("SELECT COUNT(*) AS c FROM users WHERE nick LIKE 'ali%'").c, 1);
    assert.equal(t.app.db.get('SELECT COUNT(*) AS c FROM attempts WHERE quiz_id = ?', quiz.id).c, 1);
    assert.equal(t.app.db.get("SELECT nick FROM users WHERE id = ?", first.id).nick, 'ali veli');
    const v = t.app.db.all("SELECT nick, nick_key FROM verifications WHERE nick LIKE 'ali%'");
    assert.ok(v.length >= 4 && v.every((r) => r.nick === 'ali veli' && r.nick_key === nickKey(t.cfg.secret, 'ali veli')), JSON.stringify(v));
  } finally {
    await t.close();
  }
});

test('a cyrillic or fullwidth lookalike is refused with a clear message', async () => {
  const t = await startApp();
  try {
    const c = t.client();
    for (const nick of ['аli', 'ａli']) {
      const r = await start(t, c, nick);
      assert.equal(r.status, 400, nick);
      assert.match(r.json.error, /kiril|tam genişlik/);
    }
    const r = await start(t, c, 'Ilık');
    assert.match(r.json.error, /küçük harfle/, 'capital I is still refused');
  } finally {
    await t.close();
  }
});

test('migration 3: existing users and open verifications are re-keyed; collisions keep the older key', async () => {
  const t = await startApp();
  try {
    const db = t.app.db;
    const legacy = (n) => hmac(t.cfg.secret, `nick:${n}`); // the old key: hyphen kept
    db.run("INSERT INTO users(nick_key, nick, pass_hash, verified_at, verify_method, created_at) VALUES (?, 'ali veli', 'x', 1, 'cli', 1)", legacy('ali veli'));
    db.run("INSERT INTO users(nick_key, nick, pass_hash, verified_at, verify_method, created_at) VALUES (?, 'ali-veli', 'y', 2, 'cli', 2)", legacy('ali-veli'));
    db.run("INSERT INTO users(nick_key, nick, pass_hash, verified_at, verify_method, created_at) VALUES (?, 'tek-başına', 'z', 3, 'cli', 3)", legacy('tek-başına'));
    db.run("INSERT INTO verifications(id, nick_key, nick, code, pass_hash, purpose, status, created_at, expires_at) VALUES ('v-old', ?, 'tire-li', 'c', 'h', 'register', 'open', 1, ?)", legacy('tire-li'), t.clock.t + 1e6);
    db.run("UPDATE meta SET value = 'pending' WHERE key = 'nick_rekey'");
    makeVerify({ cfg: t.cfg, db, auth: t.app.auth }); // runs the re-key on start

    const key = nickKey(t.cfg.secret, 'ali veli');
    const older = db.get("SELECT * FROM users WHERE pass_hash = 'x'");
    const newer = db.get("SELECT * FROM users WHERE pass_hash = 'y'");
    assert.equal(older.nick_key, key);
    assert.notEqual(newer.nick_key, key);
    assert.ok(newer.nick_key.startsWith(key), 'suffixed, still unique');
    assert.equal(db.get("SELECT nick_key, nick FROM users WHERE pass_hash = 'z'").nick_key, nickKey(t.cfg.secret, 'tek başına'));
    assert.equal(db.get("SELECT nick FROM users WHERE pass_hash = 'z'").nick, 'tek başına');
    const audit = db.get("SELECT detail FROM audit WHERE action = 'rekey_collision'");
    assert.deepEqual(JSON.parse(audit.detail), { kept: older.id, renamed: newer.id });
    const v = db.get("SELECT nick, nick_key FROM verifications WHERE id = 'v-old'");
    assert.deepEqual({ ...v }, { nick: 'tire li', nick_key: nickKey(t.cfg.secret, 'tire li') });
    assert.equal(db.get("SELECT value FROM meta WHERE key = 'nick_rekey'").value, 'done');
    assert.equal(db.get('SELECT COUNT(*) AS c FROM users').c, 3, 'nothing deleted');
  } finally {
    await t.close();
  }
});

// ---------------------------------------------------------------------------
// S2, S4, S8 against a mocked ekşi

let t;
let eksi;
let admin;
before(async () => {
  eksi = fakeEksi();
  t = await startApp({ EKSI_VERIFY: 'auto', ADMIN_NICKS: 'baş-moderatör' }, { fetch: eksi.fetch });
  admin = t.client();
  const r = await start(t, admin, 'baş moderatör');
  assert.equal(r.status, 200, r.text);
  eksi.pages.set(`${EKSI}/entry/9000`, { body: entryPage({ id: 9000, author: 'baş moderatör', content: `kod: ${r.json.verification.code}` }) });
  assert.equal((await check(t, admin, { method: 'entry', entry: '9000' })).ok, true);
  await admin.page('/admin');
});
after(() => t.close());

test('queue is refused after wrong_author (or without a failed check on our side)', async () => {
  const c = t.client();
  const r = await start(t, c, 'kurban');
  assert.equal(r.status, 200);
  assert.equal((await c.post('/api/verify/queue', { method: 'entry', entry: '9101' })).status, 403, 'no check yet');
  eksi.pages.set(`${EKSI}/entry/9101`, { body: entryPage({ id: 9101, author: 'saldırgan', content: r.json.verification.code }) });
  const k = await check(t, c, { method: 'entry', entry: '9101' });
  assert.equal(k.canQueue, false);
  const q = await c.post('/api/verify/queue', { method: 'entry', entry: '9101' });
  assert.equal(q.status, 403);
  assert.match(q.json.error, /admin onayına/);
  assert.equal(t.app.db.get("SELECT status FROM verifications WHERE id = ?", c.cookie('uy_vf')).status, 'open');

  // an entry without the code is the user's own problem too; a bio without it may be ours
  eksi.pages.set(`${EKSI}/entry/9102`, { body: entryPage({ id: 9102, author: 'kurban', content: 'kod yok' }) });
  assert.equal((await check(t, c, { method: 'entry', entry: '9102' })).canQueue, false);
  assert.equal((await c.post('/api/verify/queue', { method: 'entry', entry: '9102' })).status, 403);
});

test('queue after an unreachable ekşi works; the admin sees purpose and reason and must confirm the author nick', async () => {
  const c = t.client();
  const r = await start(t, c, 'şans-sız');
  assert.equal(r.status, 200);
  eksi.pages.set(`${EKSI}/entry/9201`, new TypeError('fetch failed'));
  assert.equal((await check(t, c, { method: 'entry', entry: '9201' })).canQueue, true);
  assert.equal((await c.post('/api/verify/queue', { method: 'entry', entry: '9201' })).status, 200);

  const page = await admin.page('/admin');
  assert.match(page.text, /@şans sız/);
  assert.match(page.text, /kayıt/);
  assert.match(page.text, /ekşi&#39;ye ulaşılamadı|ekşi'ye ulaşılamadı/);

  const v = t.app.db.get("SELECT * FROM verifications WHERE id = ?", c.cookie('uy_vf'));
  assert.equal(v.nick, 'şans sız');
  assert.equal(v.note, 'unreachable:entry');
  const verify = t.app.verify;
  const actor = { id: t.app.db.get("SELECT id FROM users WHERE nick = 'baş moderatör'").id };
  assert.throws(() => verify.approve(v.id, actor, 'başkası'), /reddet/);
  assert.throws(() => verify.approve(v.id, actor, 'šans sız'), (e) => e.status === 400);
  const userId = verify.approve(v.id, actor, 'Şans-Sız');
  const u = t.app.db.get('SELECT * FROM users WHERE id = ?', userId);
  assert.equal(u.nick, 'şans sız');
  assert.equal(u.nick_key, nickKey(t.cfg.secret, 'şans sız'));
  const a = t.app.db.get("SELECT detail FROM audit WHERE action = 'approve_verification' ORDER BY id DESC LIMIT 1");
  assert.equal(a.detail, `user:${userId}`, 'no plain nick in the audit log');
  assert.equal((await login(t.client(), 'şans sız')).status, 200);
});

test('a stranger cannot block the owner with open verifications', async () => {
  for (let i = 0; i < 6; i++) assert.equal((await start(t, t.client(), 'mağdur', 'yabanci-sifre')).status, 200);
  const owner = t.client();
  const r = await start(t, owner, 'mağdur');
  assert.equal(r.status, 200, r.text);
  const open = t.app.db.get("SELECT COUNT(*) AS c FROM verifications WHERE nick = 'mağdur' AND status = 'open' AND expires_at > ?", t.clock.t).c;
  assert.ok(open <= 5, `open: ${open}`);
  eksi.pages.set(`${EKSI}/entry/9301`, { body: entryPage({ id: 9301, author: 'mağdur', content: r.json.verification.code }) });
  assert.equal((await check(t, owner, { method: 'entry', entry: '9301' })).ok, true);
});

test('deleting an account blanks its verifications and leaves no nick in the audit log', async () => {
  const c = t.client();
  const r = await start(t, c, 'silinecek');
  eksi.pages.set(`${EKSI}/entry/9401`, { body: entryPage({ id: 9401, author: 'silinecek', content: r.json.verification.code }) });
  assert.equal((await check(t, c, { method: 'entry', entry: '9401' })).ok, true);
  await c.page('/panel');
  await start(t, t.client(), 'silinecek'); // a leftover open one
  assert.equal((await c.post('/api/auth/delete', { confirm: 'silinecek' })).status, 200);
  const rows = t.app.db.all('SELECT nick, typed_nick, pass_hash, code, evidence FROM verifications WHERE nick_key = ?', nickKey(t.cfg.secret, 'silinecek'));
  assert.ok(rows.length >= 2);
  for (const v of rows) assert.deepEqual({ ...v }, { nick: '', typed_nick: null, pass_hash: '', code: '', evidence: null });
  assert.equal(t.app.db.get("SELECT COUNT(*) AS c FROM audit WHERE detail LIKE '%silinecek%'").c, 0);
  // the key stays: the nick comes back as the same (deleted) account, not a fresh one
  assert.equal(t.app.db.get('SELECT COUNT(*) AS c FROM users WHERE nick_key = ?', nickKey(t.cfg.secret, 'silinecek')).c, 1);
});

// ---------------------------------------------------------------------------
// S7: only real challenges pause ekşi fetching

test('bio slugs only keep letters, digits and hyphens', () => {
  assert.equal(nickSlug("a' union select 1"), 'a-union-select-1');
  assert.equal(nickSlug('dr. hede_hödö'), 'dr-hedehödö');
  assert.equal(nickSlug('Hede  Hödö'), 'hede-hödö');
});

test('a bare 403/429/503 fails one check; challenges and Retry-After pause everyone', async () => {
  const H = (o) => new Headers(o);
  assert.ok(!isHardChallenge(403, H({}), 'forbidden'));
  assert.ok(!isHardChallenge(429, H({}), ''));
  assert.ok(isHardChallenge(429, H({ 'retry-after': '120' }), ''));
  assert.ok(isHardChallenge(503, H({ 'retry-after': '120' }), ''));
  assert.ok(isHardChallenge(403, H({ 'cf-mitigated': 'challenge' }), ''));
  assert.ok(isHardChallenge(403, H({}), '<title>Just a moment...</title>'));

  let clock = 1e6;
  const answers = new Map();
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const a = answers.get(url) || { status: 200, body: entryPage({ id: 1, author: 'x', content: 'y' }) };
    return new Response(a.body ?? '', { status: a.status, headers: { 'content-type': 'text/html', ...(a.headers || {}) } });
  };
  const logs = [];
  const cfg = { eksiBaseUrls: [EKSI], eksiTimeoutMs: 2000, eksiMinGapMs: 0, eksiUserAgent: 'test', fetch, now: () => clock, log: (...a) => logs.push(a) };
  const client = makeEksiClient(cfg);
  answers.set(`${EKSI}/biri/kotu`, { status: 403, body: 'forbidden' });
  const r1 = await client.verifyOwnership({ nick: 'kotu', code: 'c', method: 'bio' });
  assert.equal(r1.ok, false);
  assert.equal(client.status().pausedUntil, 0, 'no global pause on a bare 403');
  const before = calls.length;
  await client.verifyOwnership({ nick: 'x', code: 'c', method: 'entry', entryRef: '1' });
  assert.equal(calls.length, before + 1, 'the next user still gets a real check');

  answers.set(`${EKSI}/entry/2`, { status: 429, headers: { 'retry-after': '120' } });
  await client.verifyOwnership({ nick: 'x', code: 'c', method: 'entry', entryRef: '2' });
  assert.ok(client.status().pausedUntil >= clock + 120e3);
  const paused = calls.length;
  assert.equal((await client.verifyOwnership({ nick: 'x', code: 'c', method: 'entry', entryRef: '1' })).reason, 'unreachable');
  assert.equal(calls.length, paused, 'paused');
  clock += 16 * 60e3;
});
