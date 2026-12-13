// sec-http: client IP behind proxies, login limiter, sessions after a password
// change, scrypt back-pressure, busy database, duplicate answers, limiter memory.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { startApp, register, login, publishQuiz, current, answerFor, PASSWORD } from './_helpers.js';
import { clientIp, proxyHops, isDbBusy, HttpError } from '../server/http.js';
import { RateLimiter, Semaphore, scryptGate } from '../server/security.js';

let t;
before(async () => {
  t = await startApp();
});
after(async () => {
  await t.close();
});

const fakeReq = (xff, remote = '127.0.0.9') => ({ socket: { remoteAddress: remote }, headers: xff === undefined ? {} : { 'x-forwarded-for': xff } });

test('S3: the client IP comes from the right end of X-Forwarded-For', () => {
  assert.equal(proxyHops(true), 1);
  assert.equal(proxyHops('1'), 1);
  assert.equal(proxyHops('true'), 1);
  assert.equal(proxyHops('2'), 2);
  assert.equal(proxyHops(3), 3);
  for (const v of [false, undefined, null, '', '0', 'false', 'yes', '-1']) assert.equal(proxyHops(v), 0, String(v));

  // no trusted proxy: the header is ignored
  assert.equal(clientIp(fakeReq('6.6.6.6'), 0), '127.0.0.9');
  // one hop: the entry our proxy appended, not what the client put in front of it
  assert.equal(clientIp(fakeReq('6.6.6.6, 1.2.3.4'), 1), '1.2.3.4');
  assert.equal(clientIp(fakeReq('1.2.3.4'), 1), '1.2.3.4');
  // two hops: the outer proxy wrote the second entry from the right
  assert.equal(clientIp(fakeReq('6.6.6.6, 1.2.3.4, 10.0.0.2'), 2), '1.2.3.4');
  assert.equal(clientIp(fakeReq('1.2.3.4'), 2), '1.2.3.4', 'fewer entries than hops: the leftmost one');
  assert.equal(clientIp(fakeReq(undefined), 1), '127.0.0.9', 'no header: the socket address');
  assert.equal(clientIp(fakeReq(' , '), 1), '127.0.0.9');
  assert.equal(clientIp(fakeReq('x'.repeat(500)), 1), '127.0.0.9', 'absurd values are not used as an address');
});

test('S3: a client cannot dodge the per-IP login limit by prepending addresses', async () => {
  const c = t.client();
  await c.page('/giris');
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    const r = await c.post('/api/auth/login', { nick: `hayalet ${i}`, password: 'yanlis-sifre' }, { headers: { 'x-forwarded-for': `1.2.3.${i}, 10.250.0.1` } });
    statuses.push(r.status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses[10], 429, 'the 11th attempt from the same real address is limited');
});

test('S3: rate-limit keys have a fixed size', () => {
  const rl = new RateLimiter(() => 0);
  const long = 'login-acct:' + 'ş'.repeat(64 * 1024);
  assert.equal(rl.allow(long, 2, 1000), true);
  assert.equal(rl.allow(long, 2, 1000), true);
  assert.equal(rl.allow(long, 2, 1000), false, 'a hashed key is still one bucket');
  assert.equal(rl.count(long), 3);
  for (const k of rl.hits.keys()) assert.ok(k.length <= 128, `stored key of ${k.length} chars`);
  assert.equal(rl.allow('kisa:1', 1, 1000), true);
  assert.ok(rl.hits.has('kisa:1'), 'short keys are kept as they are');
});

test('S5: failed logins are counted per account, whatever the spelling', async () => {
  const owner = t.client();
  await register(t, owner, 'pirinc');
  await owner.post('/api/auth/logout', {});

  const a = t.client();
  await a.page('/giris');
  for (let i = 0; i < 6; i++) {
    // 'pIrinc' resolves to the same account (capital I may be i), so it shares the bucket
    const r = await a.post('/api/auth/login', { nick: i % 2 ? 'pIrinc' : 'pirinc', password: `yanlis-${i}` });
    assert.equal(r.status, 401, r.text);
  }
  const blocked = await a.post('/api/auth/login', { nick: 'PİRİNC', password: PASSWORD });
  assert.equal(blocked.status, 429, 'this IP used up its failures for the account, even the right password waits');
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);

  // the owner, somewhere else, still gets in: the full bucket does not lock them out
  const o2 = t.client();
  const ok = await login(o2, 'pirinc');
  assert.equal(ok.status, 200, ok.text);

  // a new attacker address gets one try while the account bucket is full, then waits
  const b = t.client();
  await b.page('/giris');
  assert.equal((await b.post('/api/auth/login', { nick: 'pirinc', password: 'yanlis-b1' })).status, 401);
  assert.equal((await b.post('/api/auth/login', { nick: 'pirinc', password: 'yanlis-b2' })).status, 429);
  assert.equal((await b.post('/api/auth/login', { nick: 'pirinc', password: PASSWORD })).status, 429);

  // windows end
  t.tick(10 * 60e3 + 1000);
  const again = await a.post('/api/auth/login', { nick: 'pirinc', password: PASSWORD });
  assert.equal(again.status, 200, again.text);
});

test('S5: successful logins do not count against the account', async () => {
  const c = t.client();
  await register(t, c, 'sadik kullanici');
  await c.post('/api/auth/logout', {});
  for (let i = 0; i < 10; i++) {
    const r = await login(c, 'sadik kullanici');
    assert.equal(r.status, 200, `login ${i + 1}: ${r.text}`);
    await c.post('/api/auth/logout', {});
  }
  assert.equal((await login(c, 'sadik kullanici')).status, 429, 'the per-IP budget of 10 per 10 minutes still applies');
  t.tick(10 * 60e3 + 1000);
  await c.page('/giris');
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { nick: 'sadik kullanici', password: 'yanlis' })).status, 401);
  assert.equal((await login(c, 'sadik kullanici')).status, 200, 'five failures leave room for the right password');
});

test('S9: changing the password ends every other session, the current one stays', async () => {
  const c1 = t.client();
  await register(t, c1, 'sifre degistiren');
  const c2 = t.client();
  assert.equal((await login(c2, 'sifre degistiren')).status, 200);
  assert.equal((await c2.get('/panel')).status, 200);

  const r = await c1.post('/api/auth/password', { old: PASSWORD, new: 'yepyeni-sifre-1' });
  assert.equal(r.status, 200, r.text);
  assert.equal((await c1.get('/panel')).status, 200, 'the session that changed it stays');
  const gone = await c2.get('/panel');
  assert.notEqual(gone.status, 200);
  assert.match(gone.location || '', /^\/giris/);
  await c2.page('/giris');
  assert.equal((await c2.post('/api/auth/password', { old: 'yepyeni-sifre-1', new: 'baska-sifre-22' })).status, 401);
  const u = t.app.auth.userByNick('sifre degistiren');
  assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', u.id).n, 1);

  const c3 = t.client();
  assert.equal((await login(c3, 'sifre degistiren')).status, 401, 'old password');
  assert.equal((await login(c3, 'sifre degistiren', 'yepyeni-sifre-1')).status, 200);
});

test('P2: scrypt runs behind a bounded semaphore', async () => {
  const pool = Math.max(1, Math.floor(Number(process.env.UV_THREADPOOL_SIZE)) || 4);
  assert.equal(scryptGate.max, pool);
  assert.equal(scryptGate.maxQueue, pool * 4);

  const s = new Semaphore(2, 2);
  let running = 0;
  let peak = 0;
  const gates = [];
  const job = () =>
    s.run(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => gates.push(resolve));
      running--;
      return 'tamam';
    });
  const jobs = [job(), job(), job(), job()];
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(s.active, 2);
  assert.equal(s.queue.length, 2);
  await assert.rejects(job(), (e) => e instanceof HttpError && e.status === 503 && e.extra.retryAfter > 0);
  while (gates.length || running) {
    gates.splice(0).forEach((g) => g());
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(await Promise.all(jobs), ['tamam', 'tamam', 'tamam', 'tamam']);
  assert.equal(peak, 2);
  assert.equal(s.active, 0);
  // a failing job frees its slot too
  await assert.rejects(s.run(async () => Promise.reject(new Error('patladi'))));
  assert.equal(s.active, 0);
});

test('P2: beyond the scrypt queue, login answers 503 with Retry-After', async () => {
  const c = t.client();
  await c.page('/giris');
  const saved = { active: scryptGate.active, maxQueue: scryptGate.maxQueue };
  scryptGate.active = scryptGate.max; // pretend every thread is busy
  scryptGate.maxQueue = 0;
  let r;
  try {
    r = await c.post('/api/auth/login', { nick: 'kimse yok', password: 'yanlis-sifre' });
  } finally {
    Object.assign(scryptGate, saved);
  }
  assert.equal(r.status, 503, r.text);
  assert.ok(Number(r.headers.get('retry-after')) > 0);
  assert.match(r.json.error, /yoğun/);
  // unknown nicks still cost a hash once there is room
  const ok = await c.post('/api/auth/login', { nick: 'kimse yok', password: 'yanlis-sifre' });
  assert.equal(ok.status, 401);
});

test('P3: a locked database answers 503 quickly instead of a slow 500', async () => {
  for (const e of [{ errcode: 5 }, { errcode: 517 }, { errcode: 6 }, new Error('database is locked')]) assert.equal(isDbBusy(e), true);
  for (const e of [null, undefined, 'x', { errcode: 19 }, new Error('UNIQUE constraint failed')]) assert.equal(isDbBusy(e), false);
  assert.equal(t.app.db.get('PRAGMA busy_timeout').timeout, 100);

  const c = t.client();
  await register(t, c, 'kilitli');
  await c.post('/api/auth/logout', {});
  await c.page('/giris');
  const other = new DatabaseSync(t.cfg.dbFile);
  other.exec('BEGIN IMMEDIATE');
  let r;
  const t0 = Date.now();
  try {
    r = await c.post('/api/auth/login', { nick: 'kilitli', password: PASSWORD });
  } finally {
    other.exec('ROLLBACK');
    other.close();
  }
  assert.equal(r.status, 503, r.text);
  assert.equal(r.headers.get('retry-after'), '1');
  assert.match(r.json.error, /tekrar dene/);
  assert.ok(Date.now() - t0 < 2000, 'no multi-second freeze');
  const ok = await c.post('/api/auth/login', { nick: 'kilitli', password: PASSWORD });
  assert.equal(ok.status, 200, ok.text);
});

test('P4: a duplicate answer is flagged with dup: true', async () => {
  const owner = t.client();
  await register(t, owner, 'soru sahibi');
  const quiz = await publishQuiz(owner);
  const c = t.client();
  await register(t, c, 'cift tiklayan');
  await c.page(`/t/${quiz.slug}`);
  const s = await c.post('/api/attempts', { slug: quiz.slug });
  assert.equal(s.status, 200, s.text);
  const id = s.json.id;

  let st = await current(c, id);
  t.tick(1500);
  const q = st.question;
  const [r1, r2] = await Promise.all([
    c.post(`/api/attempts/${id}/answer`, { qid: q.id, value: answerFor(q, 'good'), blur: 0 }),
    c.post(`/api/attempts/${id}/answer`, { qid: q.id, value: answerFor(q, 'bad'), blur: 0 }),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal([r1, r2].filter((r) => r.json.dup === true).length, 1, 'exactly one of the two was the duplicate');
  assert.equal(r1.json.index, r2.json.index);

  st = await current(c, id);
  const again = await c.post(`/api/attempts/${id}/answer`, { qid: q.id, value: answerFor(q, 'bad'), blur: 0 });
  assert.equal(again.status, 200);
  assert.equal(again.json.dup, true);
  assert.equal(again.json.index, st.index, 'nothing moved');
  t.tick(1500);
  const next = await c.post(`/api/attempts/${id}/answer`, { qid: st.question.id, value: answerFor(st.question, 'good'), blur: 0 });
  assert.equal(next.status, 200, next.text);
  assert.equal(next.json.dup, undefined, 'a fresh answer is not flagged');
});

test('P5: the rate limiter keeps a bounded number of keys, oldest out first', () => {
  assert.equal(new RateLimiter().maxKeys, 50_000);
  let now = 0;
  const rl = new RateLimiter(() => now, { maxKeys: 100 });
  for (let i = 0; i < 150; i++) rl.allow(`ip:${i}`, 5, 60e3);
  assert.equal(rl.hits.size, 100);
  assert.equal(rl.count('ip:0'), 0, 'the oldest key went');
  assert.equal(rl.count('ip:49'), 0);
  assert.equal(rl.count('ip:50'), 1);
  assert.equal(rl.count('ip:149'), 1);

  // a key whose window restarts counts as new again
  now = 61e3;
  rl.allow('ip:50', 5, 60e3);
  for (let i = 150; i < 249; i++) rl.allow(`ip:${i}`, 5, 60e3);
  assert.ok(rl.hits.size <= 100);
  assert.equal(rl.count('ip:50'), 1, 'the renewed key outlived older ones');
  assert.equal(rl.count('ip:51'), 0);
});

test('S5: parallel guesses cannot slip past the login buckets', async () => {
  const owner = t.client();
  await register(t, owner, 'paralel');
  await owner.post('/api/auth/logout', {});

  const a = t.client();
  await a.page('/giris');
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => a.post('/api/auth/login', { nick: 'paralel', password: `yanlis-${i}` })));
  assert.deepEqual(burst.map((r) => r.status).sort(), [401, 401, 401, 401, 401, 401, 429, 429], 'six failures per (IP, account), in flight or not');

  // the account bucket is full now: a fresh address gets exactly one guess, even in parallel
  const b = t.client();
  await b.page('/giris');
  const burst2 = await Promise.all(Array.from({ length: 4 }, (_, i) => b.post('/api/auth/login', { nick: 'paralel', password: `yanlis-b${i}` })));
  assert.deepEqual(burst2.map((r) => r.status).sort(), [401, 429, 429, 429]);

  const o2 = t.client();
  assert.equal((await login(o2, 'paralel')).status, 200, 'the owner still gets in from elsewhere');
});
