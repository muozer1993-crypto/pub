// Solving quizzes over HTTP: the anti-cheat guarantees.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, login, publishQuiz, sampleQuiz, solve, answerFor, current, keysDeep, SECRET_KEYS } from './_helpers.js';
import { scoreQuiz } from '../shared/scoring.js';
import { TIME_GRACE_MS } from '../shared/vibes.js';

let t;
let owner;
let quiz;
before(async () => {
  t = await startApp();
  owner = t.client();
  await register(t, owner, 'yazar');
  quiz = await publishQuiz(owner);
});
after(() => t.close());

const row = (id) => t.app.db.get('SELECT * FROM attempts WHERE id = ?', id);

test('the solver never receives scoring data', async () => {
  const c = t.client();
  await register(t, c, 'cozucu1');
  const pageHtml = [(await c.page(`/t/${quiz.slug}`)).text];
  const s = await c.post('/api/attempts', { slug: quiz.slug });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.json.url, `/t/${quiz.slug}/coz`);
  pageHtml.push((await c.page(`/t/${quiz.slug}/coz`)).text);
  for (const h of pageHtml) {
    assert.doesNotMatch(h, /lülülülülülü/, 'text answers stay on the server');
    assert.doesNotMatch(h, /gizli-mesaj-xyz/, 'secret text stays on the server');
    assert.doesNotMatch(h, /"vibe"|"importance"|"ideal"/);
  }
  let st = await current(c, s.json.id);
  const seenTypes = new Set();
  while (st.status === 'active') {
    const raw = JSON.stringify(st);
    for (const k of SECRET_KEYS) assert.ok(!keysDeep(st).has(k), `"${k}" leaked in ${raw}`);
    assert.doesNotMatch(raw, /lülülülülülü|gizli-mesaj-xyz/);
    assert.equal(st.total, 5);
    seenTypes.add(st.question.type);
    t.tick(1000);
    st = (await c.post(`/api/attempts/${s.json.id}/answer`, { qid: st.question.id, value: answerFor(st.question) })).json;
    if (st.status === 'active' && st.pending) {
      for (const k of SECRET_KEYS) assert.ok(!keysDeep(st).has(k), `"${k}" leaked in the pending state`);
      st = await current(c, s.json.id);
    }
  }
  assert.deepEqual([...seenTypes].sort(), ['multi', 'number', 'rank', 'single', 'text']);
  assert.equal(st.status, 'done');
  assert.match(st.code, /^[a-z0-9]{8}$/);
  assert.deepEqual(Object.keys(st).sort(), ['attemptId', 'code', 'status'], 'the final state carries no score breakdown');
});

test('the score is computed on the server from the stored answers', async () => {
  const c = t.client();
  await register(t, c, 'cozucu2');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'good');
  const a = row(attemptId);
  const v = t.app.quizzes.version(a.version_id);
  const expect = scoreQuiz(v.data, JSON.parse(a.answers));
  assert.equal(a.percent, expect.percent);
  assert.ok(a.percent >= 80, `good answers score high (got ${a.percent})`);
  assert.equal(a.code, code);

  const res = await c.page(`/s/${code}`);
  assert.equal(res.status, 200);
  assert.match(res.text, new RegExp(`%${a.percent}`));
  assert.match(res.text, /kilitli mesaj açıldı/);
  assert.match(res.text, /gizli-mesaj-xyz/, 'the solver unlocked the secret');
  const guest = await t.client().page(`/s/${code}`);
  assert.equal(guest.status, 200);
  assert.match(guest.text, new RegExp(`%${a.percent}`));
  assert.doesNotMatch(guest.text, /gizli-mesaj-xyz/, 'guests never see the secret');

  const bad = t.client();
  await register(t, bad, 'cozucu3');
  const b = await solve(t, bad, quiz.slug, 'bad');
  const br = row(b.attemptId);
  assert.ok(br.percent <= 10, `dealbreakers sink the score (got ${br.percent})`);
  assert.ok(br.deal >= 2);
  const page = await bad.page(`/s/${b.code}`);
  assert.match(page.text, /kilitli mesaj/);
  assert.doesNotMatch(page.text, /gizli-mesaj-xyz/);
});

test('one attempt per nick: no retakes, no re-answers', async () => {
  const c = t.client();
  await register(t, c, 'tekrarci');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'bad');
  const before = row(attemptId);

  const again = await c.post('/api/attempts', { slug: quiz.slug });
  assert.equal(again.status, 200);
  assert.equal(again.json.id, attemptId);
  assert.equal(again.json.status, 'done');
  assert.equal(again.json.url, `/s/${code}`);
  const play = await c.get(`/t/${quiz.slug}/coz`);
  assert.equal(play.status, 303);
  assert.equal(play.location, `/s/${code}`);
  assert.match((await c.page(`/t/${quiz.slug}`)).text, /tek hak vardı/);

  const v = t.app.quizzes.version(before.version_id);
  for (const q of v.data.questions) {
    const r = await c.post(`/api/attempts/${attemptId}/answer`, { qid: q.id, value: null });
    assert.equal(r.status, 200);
    assert.equal(r.json.stale, true);
  }
  const afterRow = row(attemptId);
  assert.equal(afterRow.answers, before.answers);
  assert.equal(afterRow.percent, before.percent);

  // logging in from another browser changes nothing
  const other = t.client();
  await login(other, 'tekrarci');
  assert.equal((await other.post('/api/attempts', { slug: quiz.slug })).json.status, 'done');
});

test('answers lock: no going back, no double answers, no skipping ahead', async () => {
  const c = t.client();
  await register(t, c, 'kilitci');
  const s = await c.post('/api/attempts', { slug: quiz.slug });
  const id = s.json.id;
  const first = (await c.get(`/api/attempts/${id}`)).json;
  assert.equal(first.index, 0);

  const v = t.app.quizzes.version(row(id).version_id);
  const later = v.data.questions.find((q) => q.id !== first.question.id);
  const skip = await c.post(`/api/attempts/${id}/answer`, { qid: later.id, value: 'x' });
  assert.equal(skip.status, 409);
  assert.equal(skip.json.stale, true);

  const invalid = await c.post(`/api/attempts/${id}/answer`, { qid: first.question.id, value: 'o_yokboyle' });
  assert.equal(invalid.status, 400);
  assert.equal((await c.get(`/api/attempts/${id}`)).json.index, 0, 'an invalid answer does not advance');

  const good = answerFor(first.question, 'good');
  const [r1, r2] = await Promise.all([
    c.post(`/api/attempts/${id}/answer`, { qid: first.question.id, value: good }),
    c.post(`/api/attempts/${id}/answer`, { qid: first.question.id, value: answerFor(first.question, 'bad') }),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r1.json.index, 1);
  assert.equal(r2.json.index, 1);
  const stored = JSON.parse(row(id).answers)[first.question.id];
  assert.deepEqual(stored.v, good, 'the first answer wins, the duplicate is ignored');

  const back = await c.post(`/api/attempts/${id}/answer`, { qid: first.question.id, value: answerFor(first.question, 'bad') });
  assert.equal(back.status, 200);
  assert.equal(back.json.index, 1);
  assert.deepEqual(JSON.parse(row(id).answers)[first.question.id].v, good, 'going back cannot change an answer');

  // someone else cannot touch this attempt
  const stranger = t.client();
  await register(t, stranger, 'yabanci');
  assert.equal((await stranger.get(`/api/attempts/${id}`)).status, 404);
  assert.equal((await stranger.post(`/api/attempts/${id}/answer`, { qid: first.question.id, value: good })).status, 404);
});

test('timers run on the server', async () => {
  const c = t.client();
  await register(t, c, 'saatci');
  const s = await c.post('/api/attempts', { slug: quiz.slug });
  const id = s.json.id;
  let st = await current(c, id);
  while (st.question.type !== 'text') {
    t.tick(1000);
    st = (await c.post(`/api/attempts/${id}/answer`, { qid: st.question.id, value: answerFor(st.question) })).json;
    if (st.pending) st = await current(c, id);
  }
  assert.equal(st.limitMs, 20000);
  assert.equal(st.remainingMs, 20000);
  t.tick(5000);
  const again = (await c.get(`/api/attempts/${id}`)).json;
  assert.equal(again.question.id, st.question.id, 'reloading serves the same question');
  assert.equal(again.remainingMs, 15000, 'reloading does not restart the clock');

  // answering after the limit (+ grace) counts as a timeout, even with the right answer
  t.tick(15000 + TIME_GRACE_MS + 1);
  const late = await c.post(`/api/attempts/${id}/answer`, { qid: st.question.id, value: 'lülülülülülü' });
  assert.equal(late.status, 200);
  assert.equal(late.json.late, true);
  const rec = JSON.parse(row(id).answers)[st.question.id];
  assert.equal(rec.to, 1);
  assert.equal(rec.v, undefined);
});

test('a timed question that is left open expires by itself', async () => {
  const c = t.client();
  await register(t, c, 'bekleyen');
  const timed = sampleQuiz();
  timed.title = 'süreli test';
  timed.questions.forEach((q) => (q.timeLimit = 10));
  const q2 = await publishQuiz(owner, timed);
  const s = await c.post('/api/attempts', { slug: q2.slug });
  const first = await current(c, s.json.id);
  assert.equal(first.index, 0);
  t.tick(10000 + TIME_GRACE_MS + 1);
  const next = (await c.get(`/api/attempts/${s.json.id}`)).json;
  assert.equal(next.index, 1, 'the expired question was closed on the server');
  assert.equal(JSON.parse(row(s.json.id).answers)[first.question.id].to, 1);
  assert.ok(next.pending && !next.question, 'the next timed question waits for "hazırım"');
  // a question's clock only starts when the solver is ready: a long break costs the open question, not the unseen ones
  t.tick(10 * 60e3);
  const third = await current(c, s.json.id);
  assert.equal(third.index, 1);
  assert.equal(third.remainingMs, 10000);
  let st = third;
  while (st.status === 'active') {
    t.tick(10000 + TIME_GRACE_MS + 1);
    st = await current(c, s.json.id);
  }
  const r = row(s.json.id);
  assert.ok(Object.values(JSON.parse(r.answers)).every((x) => x.to === 1));
  assert.ok(r.percent <= 40, `timeouts score low (got ${r.percent})`);
});

test('option order is shuffled per attempt; ranks never start in the ideal order', async () => {
  const orders = new Set();
  for (let i = 0; i < 6; i++) {
    const c = t.client();
    await register(t, c, `karistir${i}`);
    const s = await c.post('/api/attempts', { slug: quiz.slug });
    let st = await current(c, s.json.id);
    while (st.status === 'active') {
      if (st.question.type === 'multi') orders.add(st.question.options.map((o) => o.label).join('|'));
      if (st.question.type === 'rank') assert.notDeepEqual(st.question.options.map((o) => o.label), ['dürüstlük', 'mizah', 'para']);
      t.tick(1000);
      st = (await c.post(`/api/attempts/${s.json.id}/answer`, { qid: st.question.id, value: answerFor(st.question) })).json;
      if (st.status === 'active' && st.pending) st = await current(c, s.json.id);
    }
  }
  assert.ok(orders.size > 1, 'different solvers see different option orders');
});

test('results are for the owner only', async () => {
  const c = t.client();
  await register(t, c, 'gozcu');
  const { attemptId, code } = await solve(t, c, quiz.slug);
  assert.equal((await c.get(`/panel/test/${quiz.id}/sonuclar`)).status, 404);
  assert.equal((await c.get(`/panel/sonuc/${attemptId}`)).status, 404);
  const list = await owner.page(`/panel/test/${quiz.id}/sonuclar`);
  assert.equal(list.status, 200);
  assert.match(list.text, /gozcu/);
  const detail = await owner.page(`/panel/sonuc/${attemptId}`);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /soğanlı/, 'owner sees the answers (ownerSeesAnswers)');
  const ownerResult = await owner.page(`/s/${code}`);
  assert.match(ownerResult.text, /cevaplarını ve puan dökümünü gör/);
  assert.doesNotMatch(ownerResult.text, /gizli-mesaj-xyz/);
});

test('hiding a result removes it from ranks, not from the record', async () => {
  const c = t.client();
  await register(t, c, 'gizlenen');
  const { attemptId, code } = await solve(t, c, quiz.slug);
  assert.equal((await c.post(`/api/attempts/${attemptId}/hide`, { hidden: true })).status, 404, 'only the owner can hide');
  assert.equal((await owner.post(`/api/attempts/${attemptId}/hide`, { hidden: true })).status, 200);
  assert.equal(row(attemptId).hidden, 1);
  const r = await c.page(`/s/${code}`);
  assert.equal(r.status, 200, 'the result card still verifies');
  await owner.post(`/api/attempts/${attemptId}/hide`, { hidden: false });
});

test('editing a published quiz never changes running or finished attempts', async () => {
  const c = t.client();
  await register(t, c, 'surumcu');
  const s = await c.post('/api/attempts', { slug: quiz.slug });
  const first = (await c.get(`/api/attempts/${s.json.id}`)).json;
  const v1 = row(s.json.id).version_id;

  const edited = sampleQuiz();
  edited.questions[0].prompt = 'menemen soğanlı mı (v2)?';
  const pub = await owner.post(`/api/quizzes/${quiz.id}/publish`, { draft: edited });
  assert.equal(pub.status, 200, pub.text);
  assert.equal(pub.json.num, 2);

  let st = first;
  while (st.status === 'active') {
    assert.doesNotMatch(st.question.prompt, /v2/, 'the running attempt stays on v1');
    t.tick(1000);
    st = (await c.post(`/api/attempts/${s.json.id}/answer`, { qid: st.question.id, value: answerFor(st.question) })).json;
    if (st.status === 'active' && st.pending) st = await current(c, s.json.id);
  }
  assert.equal(row(s.json.id).version_id, v1);

  const n = t.client();
  await register(t, n, 'yenigelen');
  const ns = await n.post('/api/attempts', { slug: quiz.slug });
  const nq = t.app.quizzes.version(row(ns.json.id).version_id);
  assert.equal(nq.num, 2);
  assert.ok(nq.data.questions.some((q) => /v2/.test(q.prompt)));
});

test('mutual compatibility is shown to the two people only', async () => {
  const a = t.client();
  await register(t, a, 'ayse');
  const b = t.client();
  await register(t, b, 'bulent');
  const qa = await publishQuiz(a);
  const qb = await publishQuiz(b);
  const ab = await solve(t, a, qb.slug, 'good');
  // only one direction so far
  assert.doesNotMatch((await a.page(`/s/${ab.code}`)).text, /karşılıklı uyum %/);
  const ba = await solve(t, b, qa.slug, 'good');
  for (const [c, code] of [
    [a, ab.code],
    [b, ab.code],
    [a, ba.code],
  ]) {
    assert.match((await c.page(`/s/${code}`)).text, /karşılıklı uyum %\d+/);
  }
  assert.doesNotMatch((await t.client().page(`/s/${ab.code}`)).text, /karşılıklı uyum %/);
  const outsider = t.client();
  await register(t, outsider, 'meraklikedi');
  assert.doesNotMatch((await outsider.page(`/s/${ab.code}`)).text, /karşılıklı uyum %/);
  assert.match((await a.page('/panel')).text, /karşılıklı uyumlar[\s\S]*bulent/);
});

test('deleting the account removes results but never allows a second attempt', async () => {
  const c = t.client();
  await register(t, c, 'kacak');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'bad');
  assert.equal((await c.post('/api/auth/delete', { confirm: 'baskasi' })).status, 400);
  const del = await c.post('/api/auth/delete', { confirm: 'KACAK' });
  assert.equal(del.status, 200, del.text);
  assert.equal((await c.get('/panel')).status, 303);
  assert.equal((await t.client().get(`/s/${code}`)).status, 404, 'the result card is gone');
  assert.equal((await t.client().get('/u/kacak')).status, 404);
  const r = row(attemptId);
  assert.equal(r.percent, null);
  assert.equal(r.answers, '{}');
  assert.doesNotMatch((await owner.page(`/panel/test/${quiz.id}/sonuclar`)).text, /kacak/);
  assert.equal(t.app.db.get('SELECT nick FROM users WHERE id = ?', r.solver_id).nick, null);

  // the same ekşi nick comes back: same quiz, no second chance
  const back = t.client();
  await register(t, back, 'kacak');
  const s = await back.post('/api/attempts', { slug: quiz.slug });
  assert.equal(s.status, 200);
  assert.equal(s.json.status, 'done');
  assert.equal(s.json.url, `/t/${quiz.slug}`);
  assert.match((await back.page(`/t/${quiz.slug}`)).text, /daha önce çözmüşsün/);
});

test('an owner who deletes their account takes the quiz down', async () => {
  const o = t.client();
  await register(t, o, 'gecici');
  const q = await publishQuiz(o);
  const c = t.client();
  await register(t, c, 'yetisemeyen');
  const s = await c.post('/api/attempts', { slug: q.slug });
  await o.post('/api/auth/delete', { confirm: 'gecici' });
  assert.equal((await t.client().get(`/t/${q.slug}`)).status, 404);
  assert.equal((await c.get(`/api/attempts/${s.json.id}`)).status, 410);
});

test('own quizzes cannot be solved', async () => {
  const r = await owner.post('/api/attempts', { slug: quiz.slug });
  assert.equal(r.status, 403);
  assert.match(r.json.error, /kendi testini/);
});
