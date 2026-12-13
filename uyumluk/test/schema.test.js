import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeQuiz, sanitizeQuestion, validateQuiz, publicQuestion, attemptOrder, validateAnswer, blankQuestion, fromTemplate, LIMITS } from '../shared/schema.js';
import { BANK, STARTER_KEYS } from '../shared/question-bank.js';

const SECRET_KEYS = ['vibe', 'vibeRight', 'vibeWrong', 'noneVibe', 'answers', 'ideal', 'zero', 'hardLo', 'hardHi', 'importance', 'tolerance', 'match'];

function leaks(obj) {
  const found = [];
  const walk = (o, path) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (SECRET_KEYS.includes(k)) found.push(`${path}.${k}`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(obj, '$');
  return found;
}

test('sanitize drops unknown fields, control characters and overlong text', () => {
  const q = sanitizeQuestion({ type: 'single', prompt: `a\u0000b‮c ${'x'.repeat(500)}`, evil: '<script>', options: [{ label: 'a', vibe: 99 }, { label: 'b', vibe: -99 }] });
  assert.equal(q.evil, undefined);
  assert.ok(!/[\u0000‮]/.test(q.prompt));
  assert.ok(Array.from(q.prompt).length <= LIMITS.prompt);
  assert.equal(q.options[0].vibe, 3);
  assert.equal(q.options[1].vibe, -2);
  assert.match(q.id, /^q_[a-z0-9]+$/);
});

test('number questions keep zero <= ideal and a sane step', () => {
  const q = sanitizeQuestion({ type: 'number', min: 200, max: 100, step: 0, ideal: [180, 150], zero: [190, 120] });
  assert.equal(q.min, 100);
  assert.equal(q.max, 200);
  assert.ok(q.step > 0);
  assert.deepEqual(q.ideal, [150, 180]);
  assert.ok(q.zero[0] <= q.ideal[0] && q.zero[1] >= q.ideal[1]);
});

test('validation: errors block publishing, warnings do not', () => {
  const empty = validateQuiz(sanitizeQuiz({ title: '', questions: [] }));
  assert.equal(empty.ok, false);
  const quiz = sanitizeQuiz({
    title: 'benimle uyumlu musun',
    questions: [blankQuestion('single'), blankQuestion('text'), blankQuestion('number')],
  });
  const v = validateQuiz(quiz);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.qi === 0));
  assert.ok(v.errors.some((e) => e.qi === 1 && /cevap/.test(e.msg)));
});

test('public question never contains scoring data', () => {
  for (const t of ['single', 'multi', 'number', 'rank', 'text']) {
    const q = sanitizeQuestion({ ...blankQuestion(t), prompt: 'soru', answers: ['gizli'], options: (blankQuestion(t).options || []).map((o, i) => ({ ...o, label: `s${i}`, vibe: 2 })) });
    const pub = publicQuestion(q, 'seed123');
    assert.deepEqual(leaks(pub), [], t);
    assert.ok(!JSON.stringify(pub).includes('gizli'));
  }
});

test('option order is shuffled per attempt but stable for the same seed; rank never starts in the ideal order', () => {
  const q = sanitizeQuestion({ type: 'single', prompt: 'x', options: Array.from({ length: 8 }, (_, i) => ({ label: `o${i}`, vibe: 0 })) });
  const a = publicQuestion(q, 's1').options.map((o) => o.id);
  assert.deepEqual(publicQuestion(q, 's1').options.map((o) => o.id), a);
  const orders = new Set(Array.from({ length: 20 }, (_, i) => publicQuestion(q, `seed${i}`).options.map((o) => o.id).join()));
  assert.ok(orders.size > 10);
  const kept = sanitizeQuestion({ ...q, keepOrder: true });
  assert.deepEqual(publicQuestion(kept, 's1').options.map((o) => o.id), q.options.map((o) => o.id));

  const r = sanitizeQuestion({ type: 'rank', prompt: 'r', options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] });
  const ideal = r.options.map((o) => o.id).join();
  for (let i = 0; i < 200; i++) assert.notEqual(publicQuestion(r, `x${i}`).options.map((o) => o.id).join(), ideal);
});

test('question order shuffling is optional and deterministic', () => {
  const quiz = sanitizeQuiz({ title: 't', settings: { shuffleQuestions: true }, questions: Array.from({ length: 6 }, (_, i) => ({ type: 'text', prompt: `q${i}`, answers: ['a'] })) });
  assert.deepEqual(attemptOrder(quiz, 'abc'), attemptOrder(quiz, 'abc'));
  assert.equal(new Set(attemptOrder(quiz, 'abc')).size, 6);
  const fixed = sanitizeQuiz({ ...quiz, settings: { shuffleQuestions: false } });
  assert.deepEqual(attemptOrder(fixed, 'abc'), fixed.questions.map((q) => q.id));
});

test('answer validation', () => {
  const num = sanitizeQuestion({ type: 'number', min: 0, max: 10, step: 1 });
  assert.deepEqual(validateAnswer(num, '7,4'), { ok: true, value: 7 });
  assert.equal(validateAnswer(num, 11).ok, false);
  assert.equal(validateAnswer(num, 'abc').ok, false);
  const multi = sanitizeQuestion({ type: 'multi', options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }], maxPicks: 2 });
  const ids = multi.options.map((o) => o.id);
  assert.equal(validateAnswer(multi, ids).ok, false);
  assert.equal(validateAnswer(multi, [ids[0], ids[0]]).ok, false);
  assert.equal(validateAnswer(multi, [ids[0], 'o_fake0000']).ok, false);
  assert.equal(validateAnswer(multi, [ids[1]]).ok, true);
  const rank = sanitizeQuestion({ type: 'rank', options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] });
  assert.equal(validateAnswer(rank, rank.options.map((o) => o.id).slice(0, 2)).ok, false);
  assert.equal(validateAnswer(sanitizeQuestion({ type: 'text' }), 'x'.repeat(5000)).value.length, LIMITS.textAnswer);
});

test('every built-in bank question is valid and keeps its scoring after sanitising', () => {
  const keys = new Set();
  for (const item of BANK) {
    assert.ok(item.key && !keys.has(item.key), `unique key ${item.key}`);
    keys.add(item.key);
    const q = fromTemplate(item, new Set(), new Set());
    assert.ok(q.prompt, item.key);
    const quiz = sanitizeQuiz({ title: 'bank test', questions: [q, q, q].map((x, i) => ({ ...x, id: undefined, importance: x.importance || 1, prompt: `${x.prompt} ${i}` })) });
    const v = validateQuiz(quiz);
    assert.deepEqual(v.errors, [], `${item.key}: ${JSON.stringify(v.errors)}`);
    if (item.q.options) assert.equal(q.options.length, item.q.options.length, `${item.key} option count`);
    if (item.q.type === 'text') assert.ok(q.answers.length > 0, `${item.key} answers`);
  }
  for (const k of STARTER_KEYS) assert.ok(keys.has(k), `starter ${k} exists`);
});
