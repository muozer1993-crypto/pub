// Result card: frozen rank, private red-line hint, private mutual, own answers,
// card revoke / new link, report hook and the retry marker.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, publishQuiz, sampleQuiz, solve } from './_helpers.js';

let t;
let owner;
let quiz;
let n = 0;
before(async () => {
  t = await startApp();
  owner = t.client();
  await register(t, owner, 'kartci');
  quiz = await publishQuiz(owner, sampleQuiz({ settings: { showDealbreakerHint: true } }));
});
after(() => t.close());

const row = (id) => t.app.db.get('SELECT * FROM attempts WHERE id = ?', id);
const card = (text) => {
  const m = /<div class="rcard" id="rcard">([\s\S]*?)<div class="result-side">/.exec(text);
  assert.ok(m, 'result card markup present');
  return m[1];
};
const pageData = (text) => JSON.parse(/<script type="application\/json" id="page-data">([\s\S]*?)<\/script>/.exec(text)[1]);

async function solver(prefix = 'cozen') {
  const c = t.client();
  await register(t, c, `${prefix}${++n}`);
  return c;
}

test('the rank is frozen at finish and only shown with 5+ solvers in the top half', async () => {
  const q = await publishQuiz(owner, sampleQuiz({ settings: { showRank: true } }));
  const goods = [];
  for (let i = 0; i < 4; i++) {
    const c = await solver('iyi');
    goods.push({ c, ...(await solve(t, c, q.slug, 'good')) });
  }
  // everyone so far finished with fewer than 5 solvers: no rank, ever
  for (const g of goods) {
    const r = row(g.attemptId);
    assert.ok(r.rank_pos >= 1 && r.rank_total >= 1 && r.rank_total <= 4, 'rank is stored at finish');
  }
  const low = await solver('kotu');
  const lowRes = await solve(t, low, q.slug, 'bad');
  assert.equal(row(lowRes.attemptId).rank_pos, 5);
  assert.equal(row(lowRes.attemptId).rank_total, 5);

  const top = await solver('tepe');
  const topRes = await solve(t, top, q.slug, 'good');
  assert.equal(row(topRes.attemptId).rank_pos, 1);
  assert.equal(row(topRes.attemptId).rank_total, 6);

  // later solves don't move it
  const later = await solver('sonra');
  await solve(t, later, q.slug, 'good');
  assert.equal(row(topRes.attemptId).rank_total, 6);

  const guest = t.client();
  const topPage = await guest.page(`/s/${topRes.code}`);
  assert.match(card(topPage.text), /çözdüğü an: 6 kişi içinde 1\./);
  assert.deepEqual(pageData(topPage.text).rank, { pos: 1, total: 6 }, 'the png uses the same frozen rank');
  // bottom half: never shown, not even to the solver
  for (const c of [guest, low]) {
    const p = await c.page(`/s/${lowRes.code}`);
    assert.doesNotMatch(p.text, /kişi içinde/);
    assert.equal(pageData(p.text).rank, null);
  }
  // first solvers finished with fewer than 5 people; the live count (7) does not leak in
  const first = await guest.page(`/s/${goods[0].code}`);
  assert.doesNotMatch(first.text, /kişi içinde/);
  // old rows without a frozen rank show nothing
  t.app.db.run('UPDATE attempts SET rank_pos = NULL, rank_total = NULL WHERE id = ?', topRes.attemptId);
  assert.doesNotMatch((await guest.page(`/s/${topRes.code}`)).text, /kişi içinde/);
  // showRank off: nothing
  const off = await publishQuiz(owner, sampleQuiz({ settings: { showRank: false } }));
  const solo = await solver('kapali');
  const offRes = await solve(t, solo, off.slug, 'good');
  t.app.db.run('UPDATE attempts SET rank_pos = 1, rank_total = 9 WHERE id = ?', offRes.attemptId);
  assert.doesNotMatch((await guest.page(`/s/${offRes.code}`)).text, /kişi içinde/);
});

test('the red-line hint is private to the solver and has no count', async () => {
  const c = await solver('cizgi');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'bad');
  assert.ok(row(attemptId).deal > 0, 'the bad answers hit a red line');
  const mine = await c.page(`/s/${code}`);
  assert.match(mine.text, /en az bir kırmızı çizgiye bastın\. hangisi\? söylemem\./);
  assert.match(mine.text, /\(bkz: gizem\)/);
  assert.doesNotMatch(card(mine.text), /kırmızı çizgi/, 'not on the card');
  assert.doesNotMatch(mine.text, /\d+ kırmızı çizgi/, 'no count anywhere');
  assert.equal(pageData(mine.text).deal, undefined, 'the png never gets it');
  for (const other of [owner, t.client(), await solver('meraklı')]) {
    assert.doesNotMatch((await other.page(`/s/${code}`)).text, /kırmızı çizgiye bastın/);
  }
});

test('mutual compatibility is shown only to the two, below the card, in both directions', async () => {
  const a = await solver('ali');
  const b = await solver('banu');
  const qa = await publishQuiz(a);
  const qb = await publishQuiz(b);
  const ab = await solve(t, a, qb.slug, 'good');
  const ba = await solve(t, b, qa.slug, 'bad');
  const pab = row(ab.attemptId).percent;
  const pba = row(ba.attemptId).percent;
  assert.notEqual(pab, pba);
  const asSolver = await a.page(`/s/${ab.code}`);
  assert.match(asSolver.text, new RegExp(`karşılıklı uyum %\\d+ · sen ona %${pab}, o sana %${pba}`));
  assert.doesNotMatch(card(asSolver.text), /karşılıklı/);
  assert.equal(pageData(asSolver.text).mutual, undefined, 'never drawn in the png');
  const asOwner = await b.page(`/s/${ab.code}`);
  assert.match(asOwner.text, new RegExp(`karşılıklı uyum %\\d+ · sen ona %${pba}, o sana %${pab}`));
  assert.doesNotMatch((await t.client().page(`/s/${ab.code}`)).text, /karşılıklı uyum %/);
  assert.doesNotMatch((await (await solver('ucuncu')).page(`/s/${ab.code}`)).text, /karşılıklı uyum %/);
  // the "mesaj" share text gets the solver's own quiz link, for the solver only
  assert.equal(pageData(asSolver.text).backUrl, `${t.base}/t/${qa.slug}`);
  assert.equal(pageData(asOwner.text).backUrl, null);
});

test('own answers are listed for the solver only, without scoring data', async () => {
  const c = await solver('cevapci');
  const { code } = await solve(t, c, quiz.slug, 'good');
  const mine = await c.page(`/s/${code}`);
  const m = /<details class="card my-answers">([\s\S]*?)<\/details>/.exec(mine.text);
  assert.ok(m, 'collapsed block present');
  assert.match(m[1], /verdiğin cevaplar/);
  assert.match(m[1], /menemen soğanlı mı\?/);
  assert.match(m[1], /soğanlı/);
  assert.match(m[1], /barış manço, tarkan/);
  assert.doesNotMatch(m[1], /💖|💚|🚩|⛔|🌟|ağırlık|puan:|bildi|bilemedi/);
  for (const other of [owner, t.client(), await solver('elalem')]) {
    assert.doesNotMatch((await other.page(`/s/${code}`)).text, /verdiğin cevaplar/);
  }
});

test('the solver can revoke the card and get a new link; nobody else can', async () => {
  const c = await solver('kaldiran');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'good');
  const mine = await c.page(`/s/${code}`);
  assert.match(mine.text, /kartı kaldır/);
  assert.match(mine.text, /yeni kart linki/);
  assert.equal(pageData(mine.text).attemptId, attemptId);
  const ownerPage = await owner.page(`/s/${code}`);
  assert.doesNotMatch(ownerPage.text, /kartı kaldır/);
  assert.equal(pageData(ownerPage.text).attemptId, null);

  const stranger = await solver('yabanci');
  assert.equal((await stranger.post(`/api/attempts/${attemptId}/card`, { action: 'revoke' })).status, 404);
  assert.equal((await owner.post(`/api/attempts/${attemptId}/card`, { action: 'revoke' })).status, 404);
  assert.ok([401, 403].includes((await t.client().post(`/api/attempts/${attemptId}/card`, { action: 'revoke' })).status), 'guests are turned away');
  assert.equal((await c.post(`/api/attempts/${attemptId}/card`, { action: 'nuke' })).status, 400);
  assert.equal((await t.client().get(`/s/${code}`)).status, 200, 'still up after the failed tries');

  const rv = await c.post(`/api/attempts/${attemptId}/card`, { action: 'revoke' });
  assert.equal(rv.status, 200, rv.text);
  assert.equal(row(attemptId).code, null);
  const gone = await t.client().get(`/s/${code}`);
  assert.equal(gone.status, 404);
  assert.match(gone.text, /kartı kaldırmış/);
  assert.equal((await owner.get(`/panel/sonuc/${attemptId}`)).status, 200, 'the owner still has the result by id');
  // the solver keeps a way back to ask for a new link
  const back = await c.page(`/sonucum/${attemptId}`);
  assert.equal(back.status, 200);
  assert.match(back.text, /kartın kaldırıldı/);
  assert.match(back.text, /yeni kart linki/);
  assert.equal(pageData(back.text).attemptId, attemptId);
  assert.equal((await stranger.get(`/sonucum/${attemptId}`)).status, 404);
  assert.equal((await owner.get(`/sonucum/${attemptId}`)).status, 404);
  assert.equal((await t.client().get(`/sonucum/${attemptId}`)).status, 303, 'guests go to login');

  assert.equal((await stranger.post(`/api/attempts/${attemptId}/card`, { action: 'new' })).status, 404);
  const nw = await c.post(`/api/attempts/${attemptId}/card`, { action: 'new' });
  assert.equal(nw.status, 200, nw.text);
  assert.match(nw.json.code, /^[a-z0-9]{6,12}$/);
  assert.notEqual(nw.json.code, code);
  assert.equal(nw.json.url, `/s/${nw.json.code}`);
  assert.equal((await t.client().get(`/s/${nw.json.code}`)).status, 200);
  assert.equal((await t.client().get(`/s/${code}`)).status, 404, 'the old link stays dead');
  assert.equal((await c.get(`/sonucum/${attemptId}`)).location, `/s/${nw.json.code}`);
  assert.equal(row(attemptId).percent !== null, true, 'the result itself is untouched');
});

test('report button for logged-in viewers who are not the solver', async () => {
  const c = await solver('raporlanan');
  const { code } = await solve(t, c, quiz.slug, 'good');
  const hook = new RegExp(`data-report-kind="result" data-report-target="${code}"`);
  assert.doesNotMatch((await c.page(`/s/${code}`)).text, /şikayet et/);
  assert.doesNotMatch((await t.client().page(`/s/${code}`)).text, /şikayet et/);
  assert.match((await owner.page(`/s/${code}`)).text, hook);
  assert.match((await (await solver('gozlemci')).page(`/s/${code}`)).text, hook);
});

test('a retry shows an honesty marker on the card and in the png', async () => {
  const c = await solver('tekrarci');
  const { attemptId, code } = await solve(t, c, quiz.slug, 'good');
  const before1 = await t.client().page(`/s/${code}`);
  assert.doesNotMatch(card(before1.text), /deneme/);
  assert.equal(pageData(before1.text).tryNum, 0);
  t.app.db.run('UPDATE attempts SET try_num = 3 WHERE id = ?', attemptId);
  const p = await t.client().page(`/s/${code}`);
  assert.match(card(p.text), /3\. deneme/);
  assert.equal(pageData(p.text).tryNum, 3);
  assert.match((await owner.page(`/panel/sonuc/${attemptId}`)).text, /3\. deneme/);
});
