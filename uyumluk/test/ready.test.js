// The "hazırım" step: a timed question's clock only starts when the solver says so.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, publishQuiz, sampleQuiz, answerFor, current, keysDeep, SECRET_KEYS } from './_helpers.js';
import { TIME_GRACE_MS } from '../shared/vibes.js';

let t;
let owner;
let timed; // first question has a 10 s limit
let plain; // the sample quiz: first question untimed, the text one is timed
before(async () => {
  t = await startApp();
  owner = t.client();
  await register(t, owner, 'saatyazari');
  const q = sampleQuiz();
  q.title = 'süreli başlayan test';
  q.questions[0].timeLimit = 10;
  timed = await publishQuiz(owner, q);
  plain = await publishQuiz(owner, { ...sampleQuiz(), title: 'süresiz başlayan test' });
});
after(() => t.close());

const row = (id) => t.app.db.get('SELECT * FROM attempts WHERE id = ?', id);

let n = 0;
async function solver(quiz) {
  const c = t.client();
  await register(t, c, `hazirci${++n}`);
  await c.page(`/t/${quiz.slug}`);
  const s = await c.post('/api/attempts', { slug: quiz.slug });
  assert.equal(s.status, 200, s.text);
  return { c, id: s.json.id };
}

test('a pending timed question carries no question content', async () => {
  const { c, id } = await solver(timed);
  const r = await c.get(`/api/attempts/${id}`);
  assert.equal(r.status, 200, r.text);
  const st = r.json;
  assert.deepEqual(Object.keys(st).sort(), ['attemptId', 'index', 'pending', 'status', 'total']);
  assert.equal(st.status, 'active');
  assert.equal(st.attemptId, id);
  assert.equal(st.index, 0);
  assert.equal(st.total, 5);
  assert.deepEqual(st.pending, { timeLimit: 10 });
  for (const k of [...SECRET_KEYS, 'question', 'options', 'prompt', 'remainingMs']) assert.ok(!keysDeep(st).has(k), `"${k}" is in the pending state`);
  assert.doesNotMatch(r.text, /menemen|soğan/, 'not even the prompt is sent before the ready tap');
  assert.equal(row(id).served_at, null);
  // nothing can be answered before it is served
  const v = t.app.quizzes.version(row(id).version_id);
  const early = await c.post(`/api/attempts/${id}/answer`, { qid: v.data.questions[0].id, value: null });
  assert.equal(early.status, 409);
  assert.equal(early.json.stale, true);
  assert.equal(row(id).cur, 0);
});

test('a GET never starts the clock: the full time is there after "hazırım"', async () => {
  const { c, id } = await solver(timed);
  assert.ok((await c.get(`/api/attempts/${id}`)).json.pending);
  t.tick(60e3);
  const again = (await c.get(`/api/attempts/${id}`)).json;
  assert.ok(again.pending, 'still waiting after a minute');
  assert.equal(again.index, 0);
  assert.equal(row(id).served_at, null);
  // a tap meant for another question (stale tab) does not serve this one
  const wrong = await c.post(`/api/attempts/${id}/ready`, { index: 3 });
  assert.equal(wrong.status, 200, wrong.text);
  assert.ok(wrong.json.pending);
  assert.equal(row(id).served_at, null);

  const r = await c.post(`/api/attempts/${id}/ready`, { index: 0 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.status, 'active');
  assert.equal(r.json.pending, undefined);
  assert.equal(r.json.index, 0);
  assert.equal(r.json.question.type, 'single');
  assert.equal(r.json.limitMs, 10000);
  assert.equal(r.json.remainingMs, 10000);
  assert.equal(row(id).served_at, t.clock.t);
  for (const k of SECRET_KEYS) assert.ok(!keysDeep(r.json).has(k), `"${k}" leaked`);
});

test('POST ready needs the csrf token (and the attempt owner)', async () => {
  const { c, id } = await solver(timed);
  const forged = await c.post(`/api/attempts/${id}/ready`, {}, { headers: { 'x-csrf-token': 'uydurma' } });
  assert.equal(forged.status, 403);
  const foreign = await c.post(`/api/attempts/${id}/ready`, {}, { headers: { origin: 'https://kotu.example' } });
  assert.equal(foreign.status, 403);
  assert.equal(row(id).served_at, null, 'a forged tap starts nothing');
  const stranger = t.client();
  await register(t, stranger, 'yabanci-saat');
  assert.equal((await stranger.post(`/api/attempts/${id}/ready`, {})).status, 404);
  assert.equal(row(id).served_at, null);
  assert.equal((await c.post(`/api/attempts/${id}/ready`, {})).status, 200);
});

test('a reload after "hazırım" keeps the remaining time; an expired question still settles on the server', async () => {
  const { c, id } = await solver(timed);
  const st = await current(c, id);
  assert.equal(st.remainingMs, 10000);
  t.tick(4000);
  const reload = (await c.get(`/api/attempts/${id}`)).json;
  assert.equal(reload.question.id, st.question.id, 'a reload shows the same question');
  assert.equal(reload.remainingMs, 6000, 'a reload never restarts the clock');
  const twice = (await c.post(`/api/attempts/${id}/ready`, {})).json;
  assert.equal(twice.remainingMs, 6000, 'a second tap does not restart it either');

  t.tick(6000 + TIME_GRACE_MS + 1);
  const after = (await c.get(`/api/attempts/${id}`)).json;
  assert.equal(after.index, 1, 'the expired question was closed on the server');
  assert.equal(after.question.type, 'number', 'the next (untimed) question is served directly');
  assert.equal(JSON.parse(row(id).answers)[st.question.id].to, 1);
  const late = await c.post(`/api/attempts/${id}/answer`, { qid: st.question.id, value: answerFor(st.question) });
  assert.equal(late.status, 200);
  assert.equal(late.json.late, true);
  assert.equal(JSON.parse(row(id).answers)[st.question.id].v, undefined);
});

test('untimed questions are served directly; a timed one after them waits', async () => {
  const { c, id } = await solver(plain);
  let st = (await c.get(`/api/attempts/${id}`)).json;
  assert.equal(st.pending, undefined);
  assert.equal(st.question.type, 'single');
  assert.equal(st.limitMs, 0);
  assert.ok(row(id).served_at, 'untimed questions are served by the GET');
  while (st.question.type !== 'number') {
    t.tick(1000);
    st = (await c.post(`/api/attempts/${id}/answer`, { qid: st.question.id, value: answerFor(st.question) })).json;
  }
  t.tick(1000);
  st = (await c.post(`/api/attempts/${id}/answer`, { qid: st.question.id, value: answerFor(st.question) })).json;
  assert.deepEqual(st.pending, { timeLimit: 20 }, 'the answer response announces the timed text question');
  assert.equal(st.question, undefined);
  t.tick(30e3);
  const served = await current(c, id);
  assert.equal(served.question.type, 'text');
  assert.equal(served.remainingMs, 20000);
});

test('activeCount ignores attempts nobody touched for two hours', async () => {
  const quiz = await publishQuiz(owner, { ...sampleQuiz(), title: 'kim çözüyor testi' });
  const count = () => t.app.attempts.activeCount(quiz.id);
  assert.equal(count(), 0);
  const a = await solver(quiz);
  const b = await solver(quiz);
  const first = await current(a.c, a.id);
  assert.equal(count(), 2);
  t.tick(2 * 60 * 60e3 + 1000);
  assert.equal(count(), 0, 'abandoned attempts stop showing as "şu an çözüyor"');
  // a: still solving (answers, gets served the next question) -> counts again; b stays abandoned
  await a.c.post(`/api/attempts/${a.id}/answer`, { qid: first.question.id, value: answerFor(first.question) });
  await current(a.c, a.id);
  assert.equal(count(), 1);
  const c = await solver(quiz);
  assert.equal(count(), 2);
  assert.equal(row(b.id).status, 'active', 'stale attempts are only hidden from the count, never closed');
  const page = await owner.page(`/panel/test/${quiz.id}/sonuclar`);
  assert.equal(page.status, 200);
  assert.match(page.text, /<span class="stat-n">2<\/span><span>şu an çözüyor<\/span>/);
  assert.ok(c.id);
});
