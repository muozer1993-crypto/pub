// Where a solver lands when their public card is down, and why an admin
// removal sticks: revoked cards lead to /sonucum/:id, removed ones can't be re-issued.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, publishQuiz, sampleQuiz, solve } from './_helpers.js';

let t;
let owner;
let admin;
let quiz;
before(async () => {
  t = await startApp({ ADMIN_NICKS: 'kartadmin' });
  owner = t.client();
  await register(t, owner, 'kartsahip');
  admin = t.client();
  await register(t, admin, 'kartadmin');
  quiz = await publishQuiz(owner, sampleQuiz());
});
after(() => t.close());

test('a solver who revoked their card is led back to /sonucum/:id everywhere', async () => {
  const c = t.client();
  await register(t, c, 'kartcozen');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'good');
  assert.ok(code);
  const r = await c.post(`/api/attempts/${attemptId}/card`, { action: 'revoke' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.url, null);

  const qp = await c.page(`/t/${quiz.slug}`);
  assert.match(qp.text, new RegExp(`href="/sonucum/${attemptId}"`));
  assert.match(qp.text, /sonuç kartın şu an kapalı/);

  const s = await c.post('/api/attempts', { slug: quiz.slug });
  assert.equal(s.json.status, 'done');
  assert.equal(s.json.url, `/sonucum/${attemptId}`);

  const coz = await c.get(`/t/${quiz.slug}/coz`);
  assert.ok([302, 303].includes(coz.status), `redirect, got ${coz.status}`);
  assert.equal(coz.location, `/sonucum/${attemptId}`);

  const panel = await c.page('/panel');
  assert.match(panel.text, new RegExp(`href="/sonucum/${attemptId}"`));

  const mine = await c.page(`/sonucum/${attemptId}`);
  assert.equal(mine.status, 200);
  assert.match(mine.text, /id="card-new"/, 'a self-revoked card can be re-issued');
  const again = await c.post(`/api/attempts/${attemptId}/card`, { action: 'new' });
  assert.equal(again.status, 200, again.text);
  assert.ok(again.json.code);
});

test('a card an admin removed after reports cannot be re-issued by the solver', async () => {
  const c = t.client();
  await register(t, c, 'kartsikayetli');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'bad');
  const reporter = t.client();
  await register(t, reporter, 'kartgammaz');
  await reporter.page(`/s/${code}`);
  const rep = await reporter.post('/api/reports', { kind: 'result', target: code, reason: 'hakaret' });
  assert.equal(rep.status, 200, rep.text);

  await admin.page('/admin');
  const res = await admin.post('/api/admin/reports/resolve', { kind: 'result', target: code, action: 'remove' });
  assert.equal(res.status, 200, res.text);
  assert.equal((await t.client().get(`/s/${code}`)).status, 404);

  const page = await c.page(`/sonucum/${attemptId}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /yönetici tarafından kaldırıldı/);
  assert.doesNotMatch(page.text, /id="card-new"/);
  const fresh = await c.post(`/api/attempts/${attemptId}/card`, { action: 'new' });
  assert.equal(fresh.status, 403);
  assert.equal(t.app.db.get('SELECT code FROM attempts WHERE id = ?', attemptId).code, null);
});
