// Builder fixes: multi pick limits, unreachable ideal ranges, draft revisions
// (409 when another tab saved first) and the moderation hold on republish.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, publishQuiz, sampleQuiz } from './_helpers.js';
import { sanitizeQuestion, sanitizeQuiz, validateQuiz, idealReachable } from '../shared/schema.js';
import { draftRev } from '../server/services/quizzes.js';

let t;
let owner;
let admin;
before(async () => {
  t = await startApp({ ADMIN_NICKS: 'bfadmin' });
  owner = t.client();
  await register(t, owner, 'bfsahip');
  admin = t.client();
  await register(t, admin, 'bfadmin');
});
after(() => t.close());

const multi = (extra) => ({ type: 'multi', prompt: 'hangileri?', importance: 3, options: [{ label: 'a', vibe: 1 }, { label: 'b', vibe: 0 }, { label: 'c', vibe: -1 }, { label: 'd', vibe: 2 }], ...extra });

test('multi pick limits: max below min is reported, not silently raised', () => {
  const q = sanitizeQuestion(multi({ minPicks: 3, maxPicks: 2 }));
  assert.equal(q.minPicks, 3);
  assert.equal(q.maxPicks, 2, 'the sanitizer keeps what the creator typed');
  const quiz = sanitizeQuiz({ ...sampleQuiz(), questions: [...sampleQuiz().questions, multi({ minPicks: 3, maxPicks: 2 })] });
  const v = validateQuiz(quiz);
  const qi = quiz.questions.length - 1;
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.qi === qi && e.msg === 'en fazla seçim sayısı en azdan küçük olamaz'), JSON.stringify(v.errors));
  // still clamped to the option count, and no limit (0) stays valid
  assert.equal(sanitizeQuestion(multi({ minPicks: 9 })).minPicks, 4);
  assert.equal(sanitizeQuestion(multi({ minPicks: 2, maxPicks: 0 })).maxPicks, 0);
  assert.equal(validateQuiz(sanitizeQuiz({ ...sampleQuiz(), questions: [...sampleQuiz().questions, multi({ minPicks: 2, maxPicks: 3 })] })).ok, true);
});

test('number questions: warn when no step value lands in the ideal range', () => {
  const num = (extra) => sanitizeQuestion({ type: 'number', prompt: 'boy?', importance: 3, min: 150, max: 200, step: 5, ideal: [172, 174], zero: [160, 190], ...extra });
  assert.equal(idealReachable(num()), false);
  assert.equal(idealReachable(num({ ideal: [172, 175] })), true);
  assert.equal(idealReachable(num({ step: 1 })), true);
  assert.equal(idealReachable(num({ min: 0, max: 10, step: 3, ideal: [9.5, 10], zero: [0, 10] })), true, 'max itself is always reachable');
  assert.equal(idealReachable(num({ min: 0, max: 100, step: 10, ideal: [42, 48], zero: [40, 50] })), false);
  const quizWith = (q) => sanitizeQuiz({ ...sampleQuiz(), questions: [...sampleQuiz().questions, q] });
  const bad = quizWith({ type: 'number', prompt: 'boy?', importance: 3, min: 150, max: 200, step: 5, ideal: [172, 174], zero: [160, 190] });
  const v = validateQuiz(bad);
  assert.equal(v.ok, true, 'a warning, not an error');
  assert.ok(v.warnings.some((w) => w.qi === bad.questions.length - 1 && w.code === 'step'), JSON.stringify(v.warnings));
  const good = quizWith({ type: 'number', prompt: 'boy?', importance: 3, min: 150, max: 200, step: 5, ideal: [170, 180], zero: [160, 190] });
  assert.ok(!validateQuiz(good).warnings.some((w) => w.code === 'step'));
});

function pageDraft(html) {
  const m = html.match(/<script[^>]*id="page-data"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(m, 'page data present');
  return JSON.parse(m[1]).draft;
}

test('draft saves carry a revision: a stale tab gets 409 instead of overwriting', async () => {
  const r = await owner.post('/api/quizzes', {});
  assert.equal(r.status, 200, r.text);
  const id = r.json.id;
  const page = await owner.page(`/panel/test/${id}`);
  assert.equal(page.status, 200);
  const rev0 = draftRev(JSON.stringify(pageDraft(page.text)));

  // tab B saves first (with the revision both tabs loaded)
  const b = await owner.put(`/api/quizzes/${id}`, { draft: { ...sampleQuiz(), title: 'b sekmesi' }, rev: rev0 });
  assert.equal(b.status, 200, b.text);
  assert.equal(typeof b.json.rev, 'string');
  assert.notEqual(b.json.rev, rev0);

  // tab A still has rev0: refused, B's draft stays
  const a = await owner.put(`/api/quizzes/${id}`, { draft: { ...sampleQuiz(), title: 'a sekmesi' }, rev: rev0 });
  assert.equal(a.status, 409, a.text);
  assert.equal(a.json.error, 'bu test başka bir sekmede değişmiş, sayfayı yenile');
  assert.equal(JSON.parse(t.app.db.get('SELECT draft FROM quizzes WHERE id = ?', id).draft).title, 'b sekmesi');

  // B keeps saving with the revision the server returned
  const b2 = await owner.put(`/api/quizzes/${id}`, { draft: { ...sampleQuiz(), title: 'b sekmesi 2' }, rev: b.json.rev });
  assert.equal(b2.status, 200, b2.text);
  // a fresh page load serves a draft whose revision matches the server's
  const page2 = await owner.page(`/panel/test/${id}`);
  assert.equal(draftRev(JSON.stringify(pageDraft(page2.text))), b2.json.rev);
  const b3 = await owner.put(`/api/quizzes/${id}`, { draft: { ...sampleQuiz(), title: 'yeniden yüklendi' }, rev: draftRev(JSON.stringify(pageDraft(page2.text))) });
  assert.equal(b3.status, 200, b3.text);

  // after publishing, the published draft's revision is the base
  const quiz = sanitizeQuiz({ ...sampleQuiz(), title: 'yayında' });
  const p = await owner.post(`/api/quizzes/${id}/publish`, { draft: quiz });
  assert.equal(p.status, 200, p.text);
  assert.equal((await owner.put(`/api/quizzes/${id}`, { draft: quiz, rev: b3.json.rev })).status, 409, 'publish changed the stored draft');
  assert.equal((await owner.put(`/api/quizzes/${id}`, { draft: quiz, rev: draftRev(JSON.stringify(quiz)) })).status, 200);

  // saves without a revision (older clients) still work
  assert.equal((await owner.put(`/api/quizzes/${id}`, { draft: sampleQuiz() })).status, 200);
});

test('publish keeps an auto-unlisted quiz off keşfet until an admin relists it', async () => {
  const quiz = await publishQuiz(owner, sampleQuiz({ settings: { listed: true } }));
  const listed = () => t.app.db.get('SELECT listed FROM quizzes WHERE id = ?', quiz.id).listed;
  assert.equal(listed(), 1);
  for (let i = 0; i < 3; i++) {
    const c = t.client();
    await register(t, c, `bfsikayet${i}`);
    const r = await c.post('/api/reports', { kind: 'quiz', target: quiz.slug, reason: 'spam' });
    assert.equal(r.status, 200, r.text);
  }
  assert.equal(listed(), 0, 'auto-unlisted by reports');

  const again = await owner.post(`/api/quizzes/${quiz.id}/publish`, { draft: sampleQuiz({ settings: { listed: true } }) });
  assert.equal(again.status, 200, again.text);
  assert.equal(listed(), 0, 'republishing does not put it back on keşfet');

  const d = await admin.post('/api/admin/reports/resolve', { kind: 'quiz', target: quiz.slug, action: 'dismiss' });
  assert.equal(d.status, 200, d.text);
  assert.equal(listed(), 1, 'the admin relisted it');

  const third = await owner.post(`/api/quizzes/${quiz.id}/publish`, { draft: sampleQuiz({ settings: { listed: true } }) });
  assert.equal(third.status, 200, third.text);
  assert.equal(listed(), 1, 'after a relist, publishing lists it as usual');

  // unrelated quizzes are not affected
  const other = await publishQuiz(owner, sampleQuiz({ settings: { listed: true } }));
  assert.equal(t.app.db.get('SELECT listed FROM quizzes WHERE id = ?', other.id).listed, 1);
});
