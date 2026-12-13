// Moderation: reports (şikayet), the admin queue, owner blocks and "bir hak daha".

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, publishQuiz, sampleQuiz, solve, answerFor, current, keysDeep, SECRET_KEYS } from './_helpers.js';

let t;
let owner;
let admin;
let quiz;
before(async () => {
  t = await startApp({ ADMIN_NICKS: 'modadmin' });
  owner = t.client();
  await register(t, owner, 'modsahip');
  admin = t.client();
  await register(t, admin, 'modadmin');
  quiz = await publishQuiz(owner, sampleQuiz({ settings: { listed: true } }));
});
after(() => t.close());

const db = () => t.app.db;
const attemptRow = (id) => db().get('SELECT * FROM attempts WHERE id = ?', id);
let n = 0;
async function user(prefix = 'modkisi') {
  const c = t.client();
  await register(t, c, `${prefix}${++n}`);
  return c;
}

test('reports: validation, one per target, daily cap', async () => {
  const guest = t.client();
  await guest.page('/');
  assert.equal((await guest.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'spam' })).status, 401);

  const c = await user();
  const quizPage = await c.page(`/t/${quiz.slug}`);
  assert.match(quizPage.text, /data-report-kind="quiz" data-report-target="[a-z0-9]+"/);
  assert.equal((await c.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'yok-boyle' })).status, 400);
  assert.equal((await c.post('/api/reports', { kind: 'nope', target: quiz.slug, reason: 'spam' })).status, 400);
  assert.equal((await c.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'spam', note: 'x'.repeat(301) })).status, 400);
  assert.equal((await c.post('/api/reports', { kind: 'quiz', target: 'zzzzzzzz', reason: 'spam' })).status, 404);
  const ok = await c.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'spam', note: 'x'.repeat(300) });
  assert.equal(ok.status, 200, ok.text);
  const dup = await c.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'hakaret' });
  assert.equal(dup.status, 409, 'one report per reporter and target');
  // own things cannot be reported
  assert.equal((await owner.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'spam' })).status, 400);
  assert.equal((await owner.post('/api/reports', { kind: 'user', target: 'modsahip', reason: 'spam' })).status, 400);

  // daily cap: 10 per reporter (1 used above)
  const targets = [];
  for (let i = 0; i < 10; i++) targets.push(`modhedef${i}`);
  for (const nick of targets) await register(t, t.client(), nick);
  for (let i = 0; i < 9; i++) {
    const r = await c.post('/api/reports', { kind: 'user', target: targets[i], reason: 'taklit' });
    assert.equal(r.status, 200, r.text);
  }
  const capped = await c.post('/api/reports', { kind: 'user', target: targets[9], reason: 'taklit' });
  assert.equal(capped.status, 429, capped.text);
  t.tick(24 * 3600e3 + 1000);
  const tomorrow = await c.post('/api/reports', { kind: 'user', target: targets[9], reason: 'taklit' });
  assert.equal(tomorrow.status, 200, tomorrow.text);
  assert.equal(db().get('SELECT COUNT(*) AS c FROM reports WHERE reporter_id = (SELECT id FROM users WHERE nick = ?)', `modkisi${n}`).c, 11);
});

test('a quiz reported by 3 distinct users leaves keşfet; admin dismissal brings it back', async () => {
  const q2 = await publishQuiz(owner, sampleQuiz({ settings: { listed: true } }));
  const listed = () => db().get('SELECT listed FROM quizzes WHERE slug = ?', q2.slug).listed;
  assert.equal(listed(), 1);
  assert.match((await t.client().get('/kesfet')).text, new RegExp(`/t/${q2.slug}`));
  for (let i = 0; i < 3; i++) {
    const c = await user('modraporcu');
    const r = await c.post('/api/reports', { kind: 'quiz', target: q2.slug, reason: 'mustehcen', note: `not ${i} <b>kalin</b>` });
    assert.equal(r.status, 200, r.text);
    assert.equal(listed(), i < 2 ? 1 : 0, `after ${i + 1} reporters`);
  }
  assert.doesNotMatch((await t.client().get('/kesfet')).text, new RegExp(`/t/${q2.slug}`));

  // the admin sees it grouped, with count, reasons and notes (escaped)
  const page = await admin.page('/admin');
  assert.equal(page.status, 200);
  assert.match(page.text, /açık şikayetler/);
  assert.match(page.text, /3 şikayet/);
  assert.match(page.text, /müstehcen ×3/);
  assert.match(page.text, /not 0 &lt;b&gt;kalin&lt;\/b&gt;/);
  assert.match((await admin.page('/admin/sikayetler')).text, new RegExp(`data-target="${q2.slug}"`));

  const d = await admin.post('/api/admin/reports/resolve', { kind: 'quiz', target: q2.slug, action: 'dismiss' });
  assert.equal(d.status, 200, d.text);
  assert.equal(listed(), 1, 'dismissed: back on keşfet');
  assert.equal(db().get("SELECT COUNT(*) AS c FROM reports WHERE target = ? AND status = 'dismissed'", q2.slug).c, 3);
  assert.ok(db().get("SELECT 1 AS x FROM audit WHERE action = 'report_dismiss_quiz' AND detail = ?", q2.slug));
  assert.equal((await admin.post('/api/admin/reports/resolve', { kind: 'quiz', target: q2.slug, action: 'dismiss' })).status, 404, 'nothing open anymore');

  // dismissed reports do not count again; three new reporters unlist it again
  for (let i = 0; i < 3; i++) {
    const c = await user('modikinci');
    assert.equal((await c.post('/api/reports', { kind: 'quiz', target: q2.slug, reason: 'spam' })).status, 200);
    assert.equal(listed(), i < 2 ? 1 : 0, `second round, after ${i + 1} reporters`);
  }
  // the owner turns listing off meanwhile: a dismissal must not put it back on keşfet
  db().run("UPDATE quiz_versions SET data = json_set(data, '$.settings.listed', json('false')) WHERE quiz_id = ?", q2.id);
  assert.equal((await admin.post('/api/admin/reports/resolve', { kind: 'quiz', target: q2.slug, action: 'dismiss' })).status, 200);
  assert.equal(listed(), 0, 'owner no longer wants it listed');
});

test('admin actions: only admins; kaldır removes quizzes, result cards and users', async () => {
  const q3 = await publishQuiz(owner);
  const reporter = await user();
  const solver = await user('modsonuc');
  const { code } = await solve(t, solver, q3.slug);
  assert.ok(code);
  const r1 = await reporter.post('/api/reports', { kind: 'quiz', target: q3.slug, reason: 'ifsa' });
  assert.equal(r1.status, 200, r1.text);
  const r2 = await reporter.post('/api/reports', { kind: 'result', target: code, reason: 'hakaret' });
  assert.equal(r2.status, 200, r2.text);
  const r3 = await reporter.post('/api/reports', { kind: 'user', target: `modsonuc${n}`, reason: 'resit' });
  assert.equal(r3.status, 200, r3.text);

  // non-admins: 404 everywhere
  for (const c of [reporter, owner, t.client()]) {
    await c.page('/');
    assert.equal((await c.get('/admin/sikayetler')).status, 404);
    assert.equal((await c.post('/api/admin/reports/resolve', { kind: 'quiz', target: q3.slug, action: 'remove' })).status, 404);
  }
  assert.equal(db().get('SELECT status FROM quizzes WHERE slug = ?', q3.slug).status, 'open');

  await admin.page('/admin');
  assert.equal((await admin.post('/api/admin/reports/resolve', { kind: 'quiz', target: q3.slug, action: 'boom' })).status, 400);
  const a = await admin.post('/api/admin/reports/resolve', { kind: 'result', target: code, action: 'remove' });
  assert.equal(a.status, 200, a.text);
  assert.equal((await t.client().get(`/s/${code}`)).status, 404, 'card revoked');
  const b = await admin.post('/api/admin/reports/resolve', { kind: 'quiz', target: q3.slug, action: 'remove' });
  assert.equal(b.status, 200, b.text);
  assert.equal(db().get('SELECT status FROM quizzes WHERE slug = ?', q3.slug).status, 'deleted');
  assert.equal((await t.client().get(`/t/${q3.slug}`)).status, 404);
  const c = await admin.post('/api/admin/reports/resolve', { kind: 'user', target: `modsonuc${n}`, action: 'remove' });
  assert.equal(c.status, 200, c.text);
  assert.equal(db().get('SELECT banned FROM users WHERE nick = ?', `modsonuc${n}`).banned, 1);
  assert.equal((await solver.get('/panel')).status, 303, 'banned user is logged out');
  for (const action of ['report_remove_quiz', 'report_remove_result', 'report_remove_user', 'ban']) {
    assert.ok(db().get('SELECT 1 AS x FROM audit WHERE action = ?', action), action);
  }
  assert.equal(db().get("SELECT COUNT(*) AS c FROM reports WHERE reporter_id = (SELECT id FROM users WHERE nick = ?) AND status = 'done'", `modkisi${n - 1}`).c, 3);
});

test('the owner blocks a nick: no new starts on any of their quizzes, results hidden; unblock works', async () => {
  const qa = await publishQuiz(owner);
  const qb = await publishQuiz(owner);
  const solver = await user('modengel');
  const { attemptId } = await solve(t, solver, qa.slug);
  const stranger = await user();

  // owner-only
  assert.equal((await stranger.post('/api/blocks', { attemptId })).status, 404);
  const g = t.client();
  await g.page('/');
  assert.equal((await g.post('/api/blocks', { attemptId })).status, 401);

  const page = await owner.page(`/panel/test/${qa.id}/sonuclar`);
  assert.match(page.text, new RegExp(`data-block="${attemptId}"`));
  assert.match(page.text, /engellediklerin/);
  const b = await owner.post('/api/blocks', { attemptId });
  assert.equal(b.status, 200, b.text);
  assert.equal(attemptRow(attemptId).hidden, 1, 'old results hidden');
  assert.equal((await owner.post('/api/blocks', { attemptId })).status, 200, 'blocking twice is harmless');
  assert.equal((await owner.post(`/api/attempts/${attemptId}/retry`, {})).status, 400, 'no extra try for a blocked nick');
  assert.doesNotMatch((await owner.page(`/panel/test/${qa.id}/sonuclar`)).text, new RegExp(`data-retry="${attemptId}"`));

  const blockedPage = await solver.page(`/t/${qb.slug}`);
  assert.match(blockedPage.text, /uzak tutmak istemiş/);
  assert.doesNotMatch(blockedPage.text, /id="start"/);
  const s = await solver.post('/api/attempts', { slug: qb.slug });
  assert.equal(s.status, 403);
  assert.equal(s.json.error, 'test sahibi seni bu testten uzak tutmak istemiş. sözlük geniş.');

  const after1 = await owner.page(`/panel/test/${qa.id}/sonuclar`);
  const key = Number(/data-unblock="(\d+)"/.exec(after1.text)[1]);
  assert.match(after1.text, new RegExp(`@modengel${n - 1}`));
  assert.equal((await stranger.post('/api/blocks/remove', { id: key })).status, 404, 'only the owner can unblock');
  const u = await owner.post('/api/blocks/remove', { id: key });
  assert.equal(u.status, 200, u.text);
  assert.equal((await owner.post('/api/blocks/remove', { id: key })).status, 404);
  assert.match((await solver.page(`/t/${qb.slug}`)).text, /id="start"/);
  const s2 = await solver.post('/api/attempts', { slug: qb.slug });
  assert.equal(s2.status, 200, s2.text);
});

test('bir hak daha: archive, reset, play again with a new code; owner-only; at most 2 extra tries', async () => {
  const q = await publishQuiz(owner);
  const solver = await user('modhak');
  const first = await solve(t, solver, q.slug);
  const oldCode = first.code;
  assert.ok(oldCode);
  const stranger = await user();
  assert.equal((await stranger.post(`/api/attempts/${first.attemptId}/retry`, {})).status, 404);
  assert.equal((await solver.post(`/api/attempts/${first.attemptId}/retry`, {})).status, 404, 'the solver cannot grant themselves a try');

  const page = await owner.page(`/panel/test/${q.id}/sonuclar`);
  assert.match(page.text, new RegExp(`data-retry="${first.attemptId}"`));
  assert.match(page.text, new RegExp(`modhak${n - 1}`), 'results page lists solver nicks');
  const r = await owner.post(`/api/attempts/${first.attemptId}/retry`, {});
  assert.equal(r.status, 200, r.text);
  const row = attemptRow(first.attemptId);
  assert.equal(row.status, 'active');
  assert.equal(row.try_num, 2);
  assert.equal(row.cur, 0);
  assert.equal(row.answers, '{}');
  assert.equal(row.code, null);
  assert.equal(row.percent, null);
  assert.equal(row.served_at, null);
  const arch = db().get('SELECT * FROM attempt_archive WHERE attempt_id = ?', first.attemptId);
  assert.equal(arch.code, oldCode);
  assert.equal(arch.try_num, 1);
  assert.ok(arch.percent !== null);
  assert.equal((await t.client().get(`/s/${oldCode}`)).status, 404, 'old card is gone');
  assert.equal((await owner.post(`/api/attempts/${first.attemptId}/retry`, {})).status, 400, 'not finished yet');

  // the solver's quiz page lets them continue
  const qp = await solver.page(`/t/${q.slug}`);
  assert.match(qp.text, new RegExp(`/t/${q.slug}/coz`));
  assert.match(qp.text, /sana bir hak daha verdi/);
  assert.match(qp.text, /baştan başla/);
  const fresh = await current(solver, first.attemptId);
  assert.equal(fresh.status, 'active');
  assert.equal(fresh.index, 0);
  for (const k of SECRET_KEYS) assert.ok(!keysDeep(fresh).has(k), `"${k}" leaked after a retry`);
  assert.doesNotMatch(JSON.stringify(fresh), /lülülülülülü|gizli-mesaj-xyz/);
  const second = await solve(t, solver, q.slug, 'bad');
  assert.equal(second.attemptId, first.attemptId, 'same attempt row');
  assert.ok(second.code && second.code !== oldCode, 'new code');
  assert.equal((await t.client().get(`/s/${second.code}`)).status, 200);
  assert.match((await solver.page(`/t/${q.slug}`)).text, /tek hak vardı/);

  // third try is the last one
  assert.equal((await owner.post(`/api/attempts/${first.attemptId}/retry`, {})).status, 200);
  let st = await current(solver, first.attemptId);
  while (st.status === 'active') {
    t.tick(1500);
    st = (await solver.post(`/api/attempts/${first.attemptId}/answer`, { qid: st.question.id, value: answerFor(st.question), blur: 0 })).json;
    if (st.status === 'active' && st.pending) st = await current(solver, first.attemptId);
  }
  assert.equal(st.status, 'done');
  assert.equal(attemptRow(first.attemptId).try_num, 3);
  const capped = await owner.post(`/api/attempts/${first.attemptId}/retry`, {});
  assert.equal(capped.status, 400, capped.text);
  assert.equal(db().get('SELECT COUNT(*) AS c FROM attempt_archive WHERE attempt_id = ?', first.attemptId).c, 2);
  assert.doesNotMatch((await owner.page(`/panel/test/${q.id}/sonuclar`)).text, new RegExp(`data-retry="${first.attemptId}"`));
});

test('results page: neutral 👀 chip; profile has a report button', async () => {
  const q = await publishQuiz(owner, sampleQuiz({ questions: [{ type: 'single', prompt: 'süreli mi?', importance: 1, timeLimit: 20, options: [{ label: 'evet', vibe: 1 }, { label: 'hayır', vibe: 0 }] }] }));
  const solver = await user('modgoz');
  await solver.page(`/t/${q.slug}`);
  const s = await solver.post('/api/attempts', { slug: q.slug });
  let st = await current(solver, s.json.id);
  while (st.status === 'active') {
    t.tick(1500);
    const value = st.question.prompt === 'süreli mi?' ? st.question.options[0].id : answerFor(st.question);
    st = (await solver.post(`/api/attempts/${s.json.id}/answer`, { qid: st.question.id, value, blur: st.question.timeLimit ? 2 : 0 })).json;
    if (st.status === 'active' && st.pending) st = await current(solver, s.json.id);
  }
  const page = await owner.page(`/panel/test/${q.id}/sonuclar`);
  assert.match(page.text, /title="süreli sorularda sekmeden çıkma sayısı. kanıt değildir: bildirim, arama da sayılır"/);
  const prof = await solver.page('/u/modsahip');
  assert.match(prof.text, /data-report-kind="user" data-report-target="modsahip"/);
  assert.doesNotMatch((await owner.page('/u/modsahip')).text, /data-report-kind/, 'no report button on your own profile');
});
