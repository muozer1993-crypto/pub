// The built-in question bank: every template must be usable as is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BANK, STARTER_KEYS } from '../shared/question-bank.js';
import { sanitizeQuestion, sanitizeQuiz, validateQuiz } from '../shared/schema.js';
import { CATEGORIES } from '../shared/vibes.js';
import { matchText } from '../shared/textmatch.js';

const RECOVERY = /(evcil hayvan[ıi]n[ıi]n ad|k[ıi]zl[ıi]k soyad|do[gğ]du[gğ]un (sokak|şehir|sehir|hastane)|ilkokul(un)? ad|tc kimlik|telefon numara|do[gğ]um tarih|anne(nin|n) ad)/i;

test('bank keys are unique and match their category', () => {
  assert.ok(BANK.length >= 50, `bank has ${BANK.length} items`);
  const keys = new Set();
  for (const it of BANK) {
    assert.ok(!keys.has(it.key), `duplicate key ${it.key}`);
    keys.add(it.key);
    assert.ok(CATEGORIES[it.category], `${it.key}: unknown category ${it.category}`);
    assert.ok(it.key.startsWith(`${it.category}-`), `${it.key}: key does not start with its category`);
    assert.ok(Array.isArray(it.tags), `${it.key}: tags`);
  }
  for (const k of STARTER_KEYS) assert.ok(keys.has(k), `starter key ${k} missing`);
});

test('every bank template validates inside a quiz', () => {
  for (const it of BANK) {
    const q = sanitizeQuestion(structuredClone(it.q));
    assert.equal(q.type, it.q.type, `${it.key}: type changed by the sanitizer`);
    assert.equal(q.prompt, it.q.prompt, `${it.key}: prompt changed by the sanitizer`);
    const questions = [q, q, q].map((x) => ({ ...x, importance: Math.max(1, x.importance ?? 3) }));
    const v = validateQuiz(sanitizeQuiz({ title: 'deneme', questions }));
    assert.ok(v.ok, `${it.key}: ${JSON.stringify(v.errors)}`);
  }
});

test('text templates accept their answers and reject guesses', () => {
  for (const it of BANK.filter((x) => x.q.type === 'text')) {
    const q = sanitizeQuestion(structuredClone(it.q));
    assert.ok(q.answers.length > 0, `${it.key}: no accepted answers`);
    for (const a of q.answers) assert.ok(matchText(q, a), `${it.key}: accepted answer "${a}" does not match`);
    for (const guess of ['bilmiyorum', 'asdfgh', '']) assert.ok(!matchText(q, guess), `${it.key}: "${guess}" matches`);
  }
});

test('no account-recovery questions, no hard red lines on bodies', () => {
  for (const it of BANK) {
    const text = [it.q.prompt, it.q.note, ...(it.q.options || []).map((o) => o.label)].join(' ');
    assert.ok(!RECOVERY.test(text), `${it.key}: looks like an account-recovery question`);
    if (it.category === 'fizik' && it.q.type === 'number') {
      assert.ok(!it.q.hardLo && !it.q.hardHi, `${it.key}: body measurement with a hard red line`);
    }
  }
});
