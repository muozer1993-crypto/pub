import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreAnswer, scoreQuiz, scoreRange, questionProfile, vibeScore } from '../shared/scoring.js';
import { sanitizeQuiz } from '../shared/schema.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
let seq = 0;
const id = (p) => `${p}_${String(++seq).padStart(8, '0')}`;
const single = (importance, vibes) => ({ id: id('q'), type: 'single', importance, options: vibes.map((vibe, i) => ({ id: id('o'), label: `s${i}`, vibe })) });
const multi = (importance, vibes, extra = {}) => ({ id: id('q'), type: 'multi', importance, options: vibes.map((vibe, i) => ({ id: id('o'), label: `m${i}`, vibe })), noneVibe: 0, minPicks: 0, maxPicks: 0, ...extra });
const quizOf = (questions, mode = 'normal') => ({ settings: { dealbreakerMode: mode }, questions });
const pick = (q, vibe) => q.options.find((o) => o.vibe === vibe).id;
const picks = (q, vibes) => vibes.map((v, i) => q.options.filter((o) => o.vibe === v)[vibes.slice(0, i).filter((x) => x === v).length].id);

test('1. a gold bonus never buys back a red line', () => {
  const red = single(5, [2, -2]);
  const golds = [single(1, [3, 0]), single(1, [3, 0]), single(1, [3, 0])];
  const quiz = quizOf([red, ...golds]);
  const goldAnswers = Object.fromEntries(golds.map((q) => [q.id, { v: pick(q, 3) }]));
  const withDeal = scoreQuiz(quiz, { [red.id]: { v: pick(red, -2) }, ...goldAnswers });
  const clean = scoreQuiz(quiz, { [red.id]: { v: pick(red, 2) }, ...goldAnswers });
  assert.equal(withDeal.deal, 1);
  assert.equal(withDeal.gold, 3);
  assert.equal(clean.percent, 100);
  assert.ok(withDeal.percent <= 25, `a ⛔ on a vital question stays expensive (got ${withDeal.percent})`);
  assert.ok(clean.percent - withDeal.percent >= 50, `${withDeal.percent} is clearly below ${clean.percent}`);
  // formula: min(1, raw + bonus) * mult^deals
  near(withDeal.percent, Math.round(Math.min(1, withDeal.raw + withDeal.bonus) * 0.5 * 100));
});

test('2. uninformative questions get weight 0 and stop dragging scores to 50%', () => {
  const real = single(3, [2, -1]);
  const flats = [
    single(5, [0, 0, 0]),
    multi(5, [1, 1, 1], { noneVibe: 1 }),
    { id: id('q'), type: 'text', importance: 5, match: 'fuzzy', answers: ['x'], vibeRight: 0, vibeWrong: 0 },
    { id: id('q'), type: 'number', importance: 5, min: 0, max: 10, step: 1, ideal: [0, 10], zero: [0, 10], hardLo: false, hardHi: false },
  ];
  for (const q of flats) assert.equal(questionProfile(q).flat, true, `${q.type} is uninformative`);
  assert.equal(questionProfile(real).flat, false);
  const quiz = quizOf([real, ...flats]);
  const r = scoreQuiz(quiz, { [real.id]: { v: pick(real, 2) }, [flats[0].id]: { v: flats[0].options[0].id } });
  assert.equal(r.percent, 100, 'only the informative question counts');
  for (const it of r.items.slice(1)) assert.equal(it.w, 0);
  // a multi whose pick sets can't differ (all 😐) is uninformative too
  assert.equal(questionProfile(multi(3, [0, 0], { noneVibe: 2 })).flat, true);
  // a flat question with only ⛔ options can't hand out a dealbreaker
  const allDeal = single(5, [-2, -2]);
  const d = scoreQuiz(quizOf([real, allDeal]), { [real.id]: { v: pick(real, 2) }, [allDeal.id]: { v: allDeal.options[0].id } });
  assert.equal(d.deal, 0);
  assert.equal(d.percent, 100);
});

test('3. top normalisation: a 💚 best option is a full point, the bottom is not stretched', () => {
  const q = single(3, [1, 0, -1]);
  near(scoreAnswer(q, { v: pick(q, 1) }).score, 1);
  near(scoreAnswer(q, { v: pick(q, 0) }).score, vibeScore(0) / vibeScore(1));
  near(scoreAnswer(q, { v: pick(q, -1) }).score, vibeScore(-1) / vibeScore(1));
  const trap = { id: id('q'), type: 'text', importance: 3, match: 'fuzzy', answers: ['pierre de fermat'], vibeRight: -1, vibeWrong: 1 };
  near(scoreAnswer(trap, { v: 'bilmiyorum' }).score, 1);
  // a quiz full of "best is 💚" questions can still reach ruh ikizi
  const qs = [single(4, [1, -1]), single(2, [0, -2]), single(3, [1, 0])];
  const r = scoreQuiz(quizOf(qs), Object.fromEntries(qs.map((x) => [x.id, { v: x.options[0].id }])));
  assert.ok(r.percent >= 97, `best answers reach the top band (got ${r.percent})`);
  // gold still counts as 1 in the mean plus its bonus
  const g = single(3, [3, 2, -1]);
  const gr = scoreAnswer(g, { v: pick(g, 3) });
  near(gr.score, 1);
  assert.equal(gr.gold, 1);
});

test('4. multi-select: normalised utility, picking few no longer wins', () => {
  const q = multi(3, [2, 2, 1, 1, 0, -1]);
  const s = (vibes) => scoreAnswer(q, { v: picks(q, vibes) }).score;
  near(s([2]), 3 / 7);
  near(s([2, 2, 1, 1]), 1);
  near(s([2, 2, 1, 1, -1]), 6 / 7);
  assert.ok(Math.abs(s([2]) - 0.43) < 0.01 && Math.abs(s([2, 2, 1, 1, -1]) - 0.86) < 0.01);
  assert.ok(s([2, 2, 1, 1]) > s([2]), 'liking everything you like beats one safe pick');
  // a picked 🌟 counts as gold, a picked ⛔ is a dealbreaker
  const g = multi(3, [3, 2, -2, 0]);
  const gr = scoreAnswer(g, { v: picks(g, [3, 2]) });
  near(gr.score, 1);
  assert.equal(gr.gold, 1);
  const dr = scoreAnswer(g, { v: picks(g, [3, 2, -2]) });
  assert.equal(dr.deal, true);
  near(dr.score, (1 + 3) / (4 + 3));
  // empty pick keeps noneVibe semantics
  const n = multi(3, [2, -1], { noneVibe: -2 });
  const nr = scoreAnswer(n, { v: [] });
  assert.equal(nr.deal, true);
  near(nr.score, 0);
  // pick limits shape the best and worst sets: max 1 pick -> best single 💖 is a full point
  const lim = multi(3, [2, 2, 1, -1], { minPicks: 1, maxPicks: 1 });
  near(scoreAnswer(lim, { v: picks(lim, [2]) }).score, 1);
  near(scoreAnswer(lim, { v: picks(lim, [-1]) }).score, 0);
  near(scoreAnswer(lim, { v: picks(lim, [1]) }).score, 2 / 3);
});

test('5. timeouts never dodge a red line', () => {
  const s = single(3, [2, 0, -2]);
  const st = scoreAnswer(s, { to: 1 });
  assert.equal(st.deal, true);
  near(st.score, 0);
  assert.equal(st.timeout, true);
  const m = multi(3, [2, 1, -2], { minPicks: 1 });
  const mt = scoreAnswer(m, { to: 1 });
  assert.equal(mt.deal, true);
  near(mt.score, 0);
  const soft = multi(3, [2, 1, -1]);
  const softT = scoreAnswer(soft, { to: 1 });
  assert.equal(softT.deal, false);
  near(softT.score, 0);
  const num = { id: id('q'), type: 'number', importance: 3, min: 140, max: 210, step: 1, ideal: [170, 185], zero: [160, 200], hardLo: true, hardHi: false };
  const nt = scoreAnswer(num, { to: 1 });
  assert.equal(nt.deal, true);
  near(nt.score, 0);
  const rank = { id: id('q'), type: 'rank', importance: 2, options: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
  near(scoreAnswer(rank, { to: 1 }).score, 0);
  const text = { id: id('q'), type: 'text', importance: 2, match: 'fuzzy', answers: ['x'], vibeRight: 2, vibeWrong: -2 };
  const tt = scoreAnswer(text, { to: 1 });
  assert.equal(tt.deal, true);
  assert.equal(tt.correct, false);
  const trap = { id: id('q'), type: 'text', importance: 2, match: 'fuzzy', answers: ['x'], vibeRight: -1, vibeWrong: 3 };
  assert.equal(scoreAnswer(trap, { to: 1 }).gold, 1, 'a timed-out text answer is exactly a wrong one');
  // timing out is never better than the worst real answer
  for (const q of [s, m, soft, num]) {
    const worstReal = q.type === 'number' ? scoreAnswer(q, { v: 140 }) : scoreAnswer(q, { v: q.type === 'multi' ? [pick(q, Math.min(...q.options.map((o) => o.vibe)))] : pick(q, Math.min(...q.options.map((o) => o.vibe))) });
    assert.ok(scoreAnswer(q, { to: 1 }).score <= worstReal.score + 1e-9);
  }
});

test('6. scoreRange: best and worst reachable percents, fast enough for every keystroke', () => {
  const quiz = sanitizeQuiz({
    title: 'x',
    settings: { dealbreakerMode: 'normal' },
    questions: [
      { type: 'single', prompt: 'a', importance: 4, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: -2 }] },
      { type: 'single', prompt: 'b', importance: 2, options: [{ label: 'a', vibe: 1 }, { label: 'b', vibe: 0 }] },
      { type: 'multi', prompt: 'c', importance: 3, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: -1 }, { label: 'c', vibe: 1 }] },
      { type: 'text', prompt: 'd', importance: 2, answers: ['x'], vibeRight: 3, vibeWrong: -1 },
    ],
  });
  const r = scoreRange(quiz);
  assert.equal(r.best, 100);
  assert.ok(r.worst <= 5, `worst answers sink the score (got ${r.worst})`);
  // the range matches what real answers produce
  const [a, b, c, d] = quiz.questions;
  const best = scoreQuiz(quiz, { [a.id]: { v: pick(a, 2) }, [b.id]: { v: pick(b, 1) }, [c.id]: { v: picks(c, [2, 1]) }, [d.id]: { v: 'x' } });
  const worst = scoreQuiz(quiz, { [a.id]: { v: pick(a, -2) }, [b.id]: { v: pick(b, 0) }, [c.id]: { v: picks(c, [-1]) }, [d.id]: { v: 'bilmem' } });
  assert.equal(r.best, best.percent);
  assert.equal(r.worst, worst.percent);
  // a quiz without a single 💖 can still reach 100, and no ⛔ means the floor stays above 0
  assert.deepEqual(scoreRange(quizOf([single(3, [1, 0])])), { best: 100, worst: Math.round((vibeScore(0) / vibeScore(1)) * 100) });
  // empty / all-fun quizzes don't explode
  assert.deepEqual(scoreRange(quizOf([])), { best: 50, worst: 50 });

  // speed: 40 questions, multis with many options
  const big = [];
  for (let i = 0; i < 40; i++) {
    const vibes = Array.from({ length: i % 2 ? 16 : 12 }, (_, k) => ((k * 7 + i) % 6) - 2);
    big.push(i % 3 ? multi(1 + (i % 5), vibes, { minPicks: i % 4, maxPicks: i % 5 ? 0 : 8 }) : single(1 + (i % 5), vibes));
  }
  const bq = quizOf(big);
  scoreRange(bq);
  const t0 = performance.now();
  const N = 50;
  for (let i = 0; i < N; i++) scoreRange(bq);
  const per = (performance.now() - t0) / N;
  assert.ok(per < 5, `scoreRange takes ${per.toFixed(2)} ms`);
});

test('multi bounds equal a brute-force subset search', () => {
  let x = 12345;
  const rnd = (n) => ((x = (x * 1103515245 + 12345) % 2147483648) % n);
  const u = { [-2]: -3, [-1]: -1, 0: 0, 1: 1, 2: 2, 3: 2 };
  for (let round = 0; round < 300; round++) {
    const n = 1 + rnd(10);
    const vibes = Array.from({ length: n }, () => rnd(6) - 2);
    const minPicks = rnd(n + 1);
    const maxPicks = rnd(3) ? 0 : minPicks + rnd(n - minPicks + 1);
    const q = multi(3, vibes, { minPicks, maxPicks, noneVibe: rnd(6) - 2 });
    let smax = -Infinity;
    let smin = Infinity;
    for (let mask = 0; mask < 1 << n; mask++) {
      let k = 0;
      let s = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) (k++, (s += u[vibes[i]]));
      if (k < minPicks || (maxPicks && k > maxPicks)) continue;
      smax = Math.max(smax, s);
      smin = Math.min(smin, s);
    }
    const m = questionProfile(q).multi;
    assert.equal(m.smax, smax, JSON.stringify({ vibes, minPicks, maxPicks }));
    assert.equal(m.smin, smin, JSON.stringify({ vibes, minPicks, maxPicks }));
    // the timeout outcome is never better than any real answer
    const t = scoreAnswer(q, { to: 1 }).score;
    for (let mask = 0; mask < 1 << n; mask++) {
      const ids = q.options.filter((_, i) => mask & (1 << i)).map((o) => o.id);
      if (ids.length < minPicks || (maxPicks && ids.length > maxPicks)) continue;
      assert.ok(t <= scoreAnswer(q, { v: ids }).score + 1e-9);
    }
  }
});

test('scoreRange equals the best / worst over every possible answer combination', () => {
  let x = 777;
  const rnd = (n) => ((x = (x * 1103515245 + 12345) % 2147483648) % n);
  const modes = ['soft', 'normal', 'brutal'];
  for (let round = 0; round < 150; round++) {
    const qs = [];
    const choices = []; // per question: list of possible answer records
    for (let i = 0; i < 3; i++) {
      const kind = rnd(3);
      if (kind === 0) {
        const q = single(rnd(6), Array.from({ length: 2 + rnd(3) }, () => rnd(6) - 2));
        qs.push(q);
        choices.push(q.options.map((o) => ({ v: o.id })));
      } else if (kind === 1) {
        const q = { id: id('q'), type: 'text', importance: rnd(6), match: 'exact', answers: ['evet'], vibeRight: rnd(6) - 2, vibeWrong: rnd(6) - 2 };
        qs.push(q);
        choices.push([{ v: 'evet' }, { v: 'hayir' }]);
      } else {
        const n = 1 + rnd(4);
        const minPicks = rnd(n + 1);
        const maxPicks = rnd(2) ? 0 : minPicks + rnd(n - minPicks + 1);
        const q = multi(rnd(6), Array.from({ length: n }, () => rnd(6) - 2), { minPicks, maxPicks, noneVibe: rnd(6) - 2 });
        qs.push(q);
        const recs = [];
        for (let mask = 0; mask < 1 << n; mask++) {
          const ids = q.options.filter((_, k) => mask & (1 << k)).map((o) => o.id);
          if (ids.length >= minPicks && (!maxPicks || ids.length <= maxPicks)) recs.push({ v: ids });
        }
        choices.push(recs);
      }
    }
    const quiz = quizOf(qs, modes[rnd(3)]);
    let best = -1;
    let worst = 101;
    const walk = (i, answers) => {
      if (i === qs.length) {
        const p = scoreQuiz(quiz, answers).percent;
        best = Math.max(best, p);
        worst = Math.min(worst, p);
        return;
      }
      for (const rec of choices[i]) walk(i + 1, { ...answers, [qs[i].id]: rec });
    };
    walk(0, {});
    assert.deepEqual(scoreRange(quiz), { best, worst }, JSON.stringify(qs));
  }
});
