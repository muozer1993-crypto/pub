// Scoring engine. Pure functions; the server is the only place real attempts
// are scored (the browser uses the same code for the owner's local preview).

import { matchText } from './textmatch.js';
import { VIBE_BY_V, WEIGHTS, DEAL_MODES, GOLD_BONUS, GOLD_CAP, TIMEOUT_SCORE } from './vibes.js';

export function vibeScore(v) {
  const x = VIBE_BY_V[v];
  return x ? x.score : 0.5;
}

const ease = (t) => (1 + Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;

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

const optionVibe = (q, id) => {
  const o = q.options.find((x) => x.id === id);
  return o ? o.vibe : 0;
};

function fromVibe(v) {
  return { score: vibeScore(v), deal: v === -2, gold: v === 3 ? 1 : 0, vibe: v };
}

/**
 * Score one answer record { v: value, to: timedOut } for a question.
 * Returns { score 0..1, deal: bool, gold: count, vibe?, correct? }.
 */
export function scoreAnswer(q, rec) {
  const timedOut = !rec || rec.to || rec.v === undefined || rec.v === null;
  if (q.type === 'text') {
    const correct = !timedOut && matchText(q, rec.v);
    return { ...fromVibe(correct ? q.vibeRight : q.vibeWrong), correct };
  }
  if (timedOut) return { score: TIMEOUT_SCORE, deal: false, gold: 0, timeout: true };
  switch (q.type) {
    case 'single':
      return fromVibe(optionVibe(q, rec.v));
    case 'multi': {
      const ids = Array.isArray(rec.v) ? rec.v : [];
      if (!ids.length) return fromVibe(q.noneVibe ?? 0);
      let ws = 0;
      let ss = 0;
      let deal = false;
      let gold = 0;
      for (const id of ids) {
        const v = optionVibe(q, id);
        // red flags weigh more in the mean, so one bad pick is not washed out by good ones
        const w = v === -2 ? 3 : v === -1 ? 2 : 1;
        ws += w;
        ss += w * vibeScore(v);
        if (v === -2) deal = true;
        if (v === 3) gold++;
      }
      return { score: ss / ws, deal, gold };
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
 * Score a whole attempt.
 * quiz: { settings: { dealbreakerMode }, questions: [...] }, answers: { [qid]: { v, to } }
 * Returns { percent 0..100, raw 0..1, deal, gold, items: [{ id, w, score, deal, gold, lost, ... }] }.
 */
export function scoreQuiz(quiz, answers) {
  const mode = DEAL_MODES[quiz.settings?.dealbreakerMode] || DEAL_MODES.normal;
  let wsum = 0;
  let ssum = 0;
  let deal = 0;
  let gold = 0;
  const items = [];
  for (const q of quiz.questions) {
    const w = WEIGHTS[q.importance] ?? 0;
    const r = scoreAnswer(q, answers ? answers[q.id] : undefined);
    if (w > 0) {
      wsum += w;
      ssum += w * r.score;
      if (r.deal) deal++;
      gold += r.gold || 0;
    }
    items.push({ id: q.id, w, ...r });
  }
  const raw = wsum > 0 ? ssum / wsum : 0.5;
  const bonus = Math.min(GOLD_CAP, GOLD_BONUS * gold);
  const final = Math.max(0, Math.min(1, raw * Math.pow(mode.mult, deal) + bonus));
  const percent = Math.round(final * 100);
  for (const it of items) {
    it.lost = wsum > 0 && it.w > 0 ? Math.round(((it.w * (1 - it.score)) / wsum) * 1000) / 10 : 0;
  }
  return { percent, raw, deal, gold, bonus, items };
}
