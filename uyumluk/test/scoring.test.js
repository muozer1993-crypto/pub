import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberScore, rankScore, scoreAnswer, scoreQuiz, vibeScore } from '../shared/scoring.js';
import { sanitizeQuiz } from '../shared/schema.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

const heightQ = { id: 'q_height1', type: 'number', importance: 3, min: 140, max: 210, step: 1, ideal: [170, 185], zero: [160, 200], hardLo: true, hardHi: false };

test('number score: ideal range, smooth fall-off, red lines', () => {
  assert.deepEqual(numberScore(heightQ, 175), { score: 1, deal: false });
  assert.deepEqual(numberScore(heightQ, 170), { score: 1, deal: false });
  near(numberScore(heightQ, 165).score, 0.5); // halfway between 160 and 170 on a cosine
  assert.deepEqual(numberScore(heightQ, 160), { score: 0, deal: false });
  assert.deepEqual(numberScore(heightQ, 159), { score: 0, deal: true }); // hard low line
  assert.deepEqual(numberScore(heightQ, 205), { score: 0, deal: false }); // high line is soft
  const s1 = numberScore(heightQ, 188).score;
  const s2 = numberScore(heightQ, 195).score;
  assert.ok(s1 > s2 && s2 > 0, 'monotonic decrease beyond the ideal');
});

test('rank score: same order 1, reversed 0', () => {
  const q = { type: 'rank', options: ['a', 'b', 'c', 'd'].map((id) => ({ id })) };
  assert.equal(rankScore(q, ['a', 'b', 'c', 'd']), 1);
  assert.equal(rankScore(q, ['d', 'c', 'b', 'a']), 0);
  const mid = rankScore(q, ['b', 'a', 'c', 'd']);
  assert.ok(mid > 0.5 && mid < 1);
});

test('multi: red flags weigh double, red lines triple, none -> noneVibe', () => {
  const q = {
    id: 'q_multi001',
    type: 'multi',
    options: [
      { id: 'o_good0001', vibe: 2 },
      { id: 'o_red00001', vibe: -1 },
      { id: 'o_deal0001', vibe: -2 },
      { id: 'o_neut0001', vibe: 0 },
    ],
    noneVibe: -1,
  };
  near(scoreAnswer(q, { v: ['o_good0001'] }).score, 1);
  // (1*1 + 0.15*2) / 3
  near(scoreAnswer(q, { v: ['o_good0001', 'o_red00001'] }).score, (1 + 0.3) / 3);
  const d = scoreAnswer(q, { v: ['o_good0001', 'o_deal0001'] });
  near(d.score, 1 / 4);
  assert.equal(d.deal, true);
  near(scoreAnswer(q, { v: [] }).score, vibeScore(-1));
});

test('quiz score: weights, dealbreaker multiplier, gold bonus with cap, fun questions ignored', () => {
  const quiz = sanitizeQuiz({
    title: 'x',
    settings: { dealbreakerMode: 'normal' },
    questions: [
      { id: 'q_a0000001', type: 'single', importance: 5, options: [{ id: 'o_a0000001', label: 'a', vibe: 2 }, { id: 'o_a0000002', label: 'b', vibe: -2 }] },
      { id: 'q_b0000001', type: 'single', importance: 1, options: [{ id: 'o_b0000001', label: 'a', vibe: 0 }, { id: 'o_b0000002', label: 'b', vibe: 1 }] },
      { id: 'q_c0000001', type: 'single', importance: 0, options: [{ id: 'o_c0000001', label: 'a', vibe: -2 }, { id: 'o_c0000002', label: 'b', vibe: 2 }] },
      { id: 'q_d0000001', type: 'text', importance: 2, answers: ['lülülü'], vibeRight: 3, vibeWrong: 0 },
    ],
  });
  const perfect = scoreQuiz(quiz, { q_a0000001: { v: 'o_a0000001' }, q_b0000001: { v: 'o_b0000002' }, q_c0000001: { v: 'o_c0000002' }, q_d0000001: { v: 'lulululu' } });
  // raw = (12*1 + 1*0.85 + 2*1) / 15
  near(perfect.raw, (12 + 0.85 + 2) / 15);
  assert.equal(perfect.gold, 1);
  assert.equal(perfect.percent, Math.round(Math.min(1, perfect.raw + 0.07) * 100));

  const deal = scoreQuiz(quiz, { q_a0000001: { v: 'o_a0000002' }, q_b0000001: { v: 'o_b0000002' }, q_c0000001: { v: 'o_c0000001' }, q_d0000001: { v: 'bilmem' } });
  assert.equal(deal.deal, 1, 'red line on a fun question (importance 0) does not count');
  near(deal.raw, (0 + 0.85 + 2 * 0.5) / 15);
  assert.equal(deal.percent, Math.round(deal.raw * 0.5 * 100));
});

test('timeouts: preference questions get a small score, text questions count as wrong', () => {
  const single = { id: 'q_s0000001', type: 'single', importance: 3, options: [{ id: 'o_s1', vibe: 2 }] };
  near(scoreAnswer(single, { to: 1 }).score, 0.25);
  const text = { id: 'q_t0000001', type: 'text', importance: 3, match: 'fuzzy', answers: ['x'], vibeRight: 2, vibeWrong: -1 };
  near(scoreAnswer(text, { to: 1 }).score, vibeScore(-1));
});

test('trap question: knowing the answer costs points', () => {
  const trap = { id: 'q_trap0001', type: 'text', importance: 3, match: 'fuzzy', answers: ['pierre de fermat'], vibeRight: -1, vibeWrong: 1 };
  assert.ok(scoreAnswer(trap, { v: 'Pierre de Fermat' }).score < scoreAnswer(trap, { v: 'bilmiyorum' }).score);
});
