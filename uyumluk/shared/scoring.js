// Scoring engine. Pure functions; the server is the only place real attempts
// are scored (the browser uses the same code for the owner's local preview).
//
// Final formula
//   per question:  s in 0..1 from the answer (see scoreAnswer), then top-normalised:
//                  s' = min(1, s / best) where best is the question's best achievable
//                  outcome (a quiz whose best option is 💚 or 😐 can still reach 100);
//                  the bottom is never stretched, so the worst outcome stays as is.
//   weight:        w = WEIGHTS[importance], but 0 when the question is uninformative
//                  (every answer leads to the same outcome: all options share one vibe,
//                  vibeRight === vibeWrong, the ideal range covers [min, max], ...).
//   raw            = sum(w * s') / sum(w)                      (0.5 if sum(w) = 0)
//   bonus          = min(GOLD_CAP, GOLD_BONUS * golds)          (🌟 answers)
//   final          = min(1, raw + bonus) * mult ^ deals         (⛔ answers, mult by mode)
//   percent        = round(100 * final)
// The gold bonus is added before the red-line multiplier, so it can never buy back a ⛔.
//
// Multi-select: utility over the pick set, u(⛔)=-3, u(🚩)=-1, u(😐)=0, u(💚)=1, u(💖)=2,
// u(🌟)=2 (a picked 🌟 also counts as a gold answer). S = sum of u over the picks;
// Smax / Smin = best / worst allowed pick set (minPicks..maxPicks, empty set only when
// minPicks = 0), s = (S - Smin) / (Smax - Smin). Picking nothing scores noneVibe.
// Any picked ⛔ is a dealbreaker. Smax === Smin -> uninformative (weight 0).
//
// Timeouts score as the question's worst outcome (single: worst option, multi: worst
// allowed set, number/rank: 0, number + reachable hard line: a dealbreaker), and a timed-out
// text answer counts exactly like a wrong one, so running out the clock never dodges a ⛔.

import { matchText } from './textmatch.js';
import { VIBE_BY_V, WEIGHTS, DEAL_MODES, GOLD_BONUS, GOLD_CAP } from './vibes.js';

export function vibeScore(v) {
  const x = VIBE_BY_V[v];
  return x ? x.score : 0.5;
}

/** Utility of one picked option in a multi-select question, by vibe. */
export const MULTI_UTILITY = { [-2]: -3, [-1]: -1, 0: 0, 1: 1, 2: 2, 3: 2 };
const util = (v) => MULTI_UTILITY[v] ?? 0;

const ease = (t) => (1 + Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/**
 * Closeness score for numeric answers.
 * ideal [lo, hi] -> 1; falls smoothly (cosine) to 0 at the red lines zero [lo, hi];
 * beyond a red line -> 0, and a dealbreaker when hardLo / hardHi is set.
 */
export function numberScore(q, x) {
  const [ilo, ihi] = q.ideal;
  const [zlo, zhi] = q.zero;
  if (x >= ilo && x <= ihi) return { score: 1, deal: false };
  if (x < ilo) {
    if (x < zlo) return { score: 0, deal: !!q.hardLo };
    if (ilo === zlo) return { score: 0, deal: false };
    return { score: ease((ilo - x) / (ilo - zlo)), deal: false };
  }
  if (x > zhi) return { score: 0, deal: !!q.hardHi };
  if (ihi === zhi) return { score: 0, deal: false };
  return { score: ease((x - ihi) / (zhi - ihi)), deal: false };
}

/** Spearman footrule distance to the owner's order (options order = ideal order). */
export function rankScore(q, order) {
  const ideal = q.options.map((o) => o.id);
  const n = ideal.length;
  if (n < 2) return 1;
  const pos = new Map(order.map((id, i) => [id, i]));
  let d = 0;
  ideal.forEach((id, i) => {
    const p = pos.has(id) ? pos.get(id) : n - 1;
    d += Math.abs(p - i);
  });
  const max = Math.floor((n * n) / 2);
  return Math.max(0, 1 - d / max);
}

// drafts in the builder may still miss a vibe: treat it as 😐
const vibeOf = (o) => (o && Number.isFinite(o.vibe) ? o.vibe : 0);
const optionVibe = (q, id) => vibeOf((q.options || []).find((x) => x.id === id));

function fromVibe(v) {
  return { score: vibeScore(v), deal: v === -2, gold: v === 3 ? 1 : 0, vibe: v };
}

const outcome = (score, deal = false, gold = 0) => ({ score, deal, gold });
// better = no red line first, then higher score, then more gold
const better = (a, b) => (a.deal !== b.deal ? !a.deal : a.score !== b.score ? a.score > b.score : a.gold > b.gold);
const allSame = (vs) => vs.every((v) => v === vs[0]);

/**
 * Pick-set bounds of a multi-select question. The utility is additive, so the best /
 * worst set of each allowed size k is its top / bottom k options: scanning every allowed
 * size is an exact search (no subset enumeration needed, any option count).
 */
function multiBounds(q) {
  const vs = (q.options || []).map(vibeOf);
  const n = vs.length;
  const lo = Math.max(0, Math.min(n, q.minPicks || 0));
  const hi = Math.max(lo, q.maxPicks ? Math.min(n, q.maxPicks) : n);
  const desc = vs.slice().sort((a, b) => util(b) - util(a) || b - a); // 🌟 before 💖 on ties
  const asc = vs.slice().sort((a, b) => util(a) - util(b) || a - b); // 💖 before 🌟 on ties
  let smax = -Infinity;
  let smin = Infinity;
  let bestNE = null; // best / worst non-empty set: { s, k }
  let worstNE = null;
  let top = 0;
  let bot = 0;
  for (let k = 0; k <= hi; k++) {
    if (k > 0) {
      top += util(desc[k - 1]);
      bot += util(asc[k - 1]);
    }
    if (k < lo) continue;
    if (top > smax) smax = top;
    if (bot < smin) smin = bot;
    if (k > 0 && (!bestNE || top > bestNE.s)) bestNE = { s: top, k };
    if (k > 0 && (!worstNE || bot < worstNE.s)) worstNE = { s: bot, k };
  }
  const gold = (list, k) => list.slice(0, k).filter((v) => v === 3).length;
  const deal = (list, k) => list.slice(0, k).includes(-2);
  return { lo, smax, smin, bestNE, worstNE, desc, asc, gold, deal };
}

/**
 * What a question can do to the score, before top normalisation:
 * { flat (uninformative -> weight 0), top (best achievable raw score), best, worst, timeout }.
 * best / worst / timeout are { score, deal, gold } outcomes (raw, not normalised).
 */
export function questionProfile(q) {
  switch (q.type) {
    case 'single': {
      const vs = (q.options || []).map(vibeOf);
      if (!vs.length) return { flat: true, top: 1, best: outcome(0.5), worst: outcome(0.5), timeout: outcome(0.5) };
      const hiV = Math.max(...vs);
      const loV = Math.min(...vs);
      const b = fromVibe(hiV);
      const w = { ...fromVibe(loV), gold: 0 };
      return { flat: allSame(vs), top: b.score, best: outcome(b.score, b.deal, b.gold), worst: outcome(w.score, w.deal, 0), timeout: outcome(w.score, w.deal, 0) };
    }
    case 'multi': {
      const m = multiBounds(q);
      const vs = (q.options || []).map(vibeOf);
      const none = q.noneVibe ?? 0;
      const span = m.smax - m.smin;
      const flat = !vs.length || !(span > 0) || (allSame(vs) && (m.lo > 0 || none === vs[0]));
      const setScore = (s) => (span > 0 ? clamp01((s - m.smin) / span) : 0.5);
      const cands = [];
      if (m.lo === 0) {
        const e = fromVibe(none);
        cands.push(outcome(e.score, e.deal, e.gold));
      }
      if (m.bestNE) cands.push(outcome(setScore(m.bestNE.s), m.deal(m.desc, m.bestNE.k), m.gold(m.desc, m.bestNE.k)));
      if (m.worstNE) cands.push(outcome(setScore(m.worstNE.s), m.deal(m.asc, m.worstNE.k), 0));
      if (!cands.length) cands.push(outcome(0.5));
      let best = cands[0];
      let worst = { ...cands[0], gold: 0 };
      for (const c of cands) {
        if (better(c, best)) best = c;
        if (better(worst, c)) worst = { ...c, gold: 0 };
      }
      const top = Math.max(...cands.map((c) => c.score));
      return { flat, top, best, worst, timeout: worst, multi: m, setScore };
    }
    case 'text': {
      const r = fromVibe(q.vibeRight);
      const wr = fromVibe(q.vibeWrong);
      const right = outcome(r.score, r.deal, r.gold);
      const wrong = outcome(wr.score, wr.deal, wr.gold);
      return {
        flat: q.vibeRight === q.vibeWrong,
        top: Math.max(r.score, wr.score),
        best: better(right, wrong) ? right : wrong,
        worst: better(right, wrong) ? wrong : right,
        timeout: wrong,
      };
    }
    case 'number': {
      const ideal = Array.isArray(q.ideal) ? q.ideal : [];
      const zero = Array.isArray(q.zero) ? q.zero : [];
      const flat = ideal[0] <= q.min && ideal[1] >= q.max;
      // a hard line only matters when an allowed answer can cross it
      const lowDeal = !!q.hardLo && !(zero[0] <= q.min);
      const highDeal = !!q.hardHi && !(zero[1] >= q.max);
      const worst = flat ? outcome(1) : outcome(0, lowDeal || highDeal);
      return { flat, top: 1, best: outcome(1), worst, timeout: worst };
    }
    case 'rank': {
      const flat = (q.options || []).length < 2;
      return { flat, top: 1, best: outcome(1), worst: outcome(flat ? 1 : 0), timeout: outcome(flat ? 1 : 0) };
    }
    default:
      return { flat: true, top: 1, best: outcome(0.5), worst: outcome(0.5), timeout: outcome(0.5) };
  }
}

/** Top normalisation: the best achievable outcome of a question maps to 1. */
const normalise = (prof, s) => (prof.top > 0 && prof.top < 1 ? Math.min(1, s / prof.top) : s);

function rawAnswer(q, rec, prof) {
  const timedOut = !rec || rec.to || rec.v === undefined || rec.v === null;
  if (q.type === 'text') {
    const correct = !timedOut && matchText(q, rec.v);
    return { ...fromVibe(correct ? q.vibeRight : q.vibeWrong), correct, ...(timedOut ? { timeout: true } : {}) };
  }
  if (timedOut) return { ...prof.timeout, timeout: true };
  switch (q.type) {
    case 'single':
      return fromVibe(optionVibe(q, rec.v));
    case 'multi': {
      const ids = Array.isArray(rec.v) ? [...new Set(rec.v)] : [];
      if (!ids.length) return fromVibe(q.noneVibe ?? 0);
      let s = 0;
      let deal = false;
      let gold = 0;
      for (const id of ids) {
        const v = optionVibe(q, id);
        s += util(v);
        if (v === -2) deal = true;
        if (v === 3) gold++;
      }
      return { score: prof.setScore(s), deal, gold };
    }
    case 'number': {
      const r = numberScore(q, Number(rec.v));
      return { score: r.score, deal: r.deal, gold: 0 };
    }
    case 'rank':
      return { score: rankScore(q, Array.isArray(rec.v) ? rec.v : []), deal: false, gold: 0 };
    default:
      return { score: 0.5, deal: false, gold: 0 };
  }
}

/**
 * Score one answer record { v: value, to: timedOut } for a question.
 * Returns { score 0..1 (top-normalised), deal: bool, gold: count, vibe?, correct?, timeout? }.
 */
export function scoreAnswer(q, rec, prof = questionProfile(q)) {
  const r = rawAnswer(q, rec, prof);
  return { ...r, score: normalise(prof, r.score) };
}

function total(mode, wsum, ssum, deal, gold) {
  const raw = wsum > 0 ? ssum / wsum : 0.5;
  const bonus = Math.min(GOLD_CAP, GOLD_BONUS * gold);
  const final = Math.max(0, Math.min(1, raw + bonus) * Math.pow(mode.mult, deal));
  return { raw, bonus, final, percent: Math.round(final * 100) };
}

const dealMode = (quiz) => DEAL_MODES[quiz.settings?.dealbreakerMode] || DEAL_MODES.normal;
const weightOf = (q, prof) => (prof.flat ? 0 : WEIGHTS[q.importance] ?? 0);

/**
 * Score a whole attempt.
 * quiz: { settings: { dealbreakerMode }, questions: [...] }, answers: { [qid]: { v, to } }
 * Returns { percent 0..100, raw 0..1, deal, gold, bonus, items: [{ id, w, score, deal, gold, lost, ... }] }.
 * w is the effective weight (0 for fun and uninformative questions).
 */
export function scoreQuiz(quiz, answers) {
  const mode = dealMode(quiz);
  let wsum = 0;
  let ssum = 0;
  let deal = 0;
  let gold = 0;
  const items = [];
  for (const q of quiz.questions) {
    const prof = questionProfile(q);
    const w = weightOf(q, prof);
    const r = scoreAnswer(q, answers ? answers[q.id] : undefined, prof);
    if (w > 0) {
      wsum += w;
      ssum += w * r.score;
      if (r.deal) deal++;
      gold += r.gold || 0;
    }
    items.push({ id: q.id, w, ...r, ...(prof.flat ? { flat: true } : {}) });
  }
  const t = total(mode, wsum, ssum, deal, gold);
  for (const it of items) {
    it.lost = wsum > 0 && it.w > 0 ? Math.round(((it.w * (1 - it.score)) / wsum) * 1000) / 10 : 0;
  }
  return { percent: t.percent, raw: t.raw, deal, gold, bonus: t.bonus, items };
}

/**
 * Overall percents a solver could reach with the best / worst answer to every question.
 * Cheap (no subset enumeration), safe to call on every builder keystroke.
 */
export function scoreRange(quiz) {
  const mode = dealMode(quiz);
  const acc = { best: [0, 0, 0, 0], worst: [0, 0, 0, 0] }; // ssum, deal, gold per side
  let wsum = 0;
  for (const q of quiz.questions || []) {
    const prof = questionProfile(q);
    const w = weightOf(q, prof);
    if (!(w > 0)) continue;
    wsum += w;
    for (const side of ['best', 'worst']) {
      const o = prof[side];
      acc[side][0] += w * normalise(prof, o.score);
      if (o.deal) acc[side][1]++;
      acc[side][2] += o.gold || 0;
    }
  }
  const best = total(mode, wsum, acc.best[0], acc.best[1], acc.best[2]).percent;
  const worst = total(mode, wsum, acc.worst[0], acc.worst[1], acc.worst[2]).percent;
  return { best, worst };
}
