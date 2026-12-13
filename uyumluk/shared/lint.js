// Quiz "health" lint: best/worst reachable percent and friendly warnings for
// the builder. Everything is computed through scoring.js's public functions,
// so the numbers follow the real scoring rules. Isomorphic (server + browser).

import { scoreQuiz, scoreAnswer } from './scoring.js';
import { LIMITS, snapNumber } from './schema.js';
import { fold } from './textmatch.js';

const MULTI_ENUM_MAX = 12;
const WRONG_TEXT = ['qxzq yanlış cevap', 'zzzz', '-'];

const weighted = (q) => (q.importance || 0) > 0;

function multiCandidates(q) {
  const n = q.options.length;
  const lo = q.minPicks || 0;
  const hi = q.maxPicks || n;
  const ids = q.options.map((o) => o.id);
  const out = [];
  if (n <= MULTI_ENUM_MAX) {
    for (let mask = 0; mask < 1 << n; mask++) {
      const pick = [];
      for (let b = 0; b < n; b++) if (mask & (1 << b)) pick.push(ids[b]);
      if (pick.length >= lo && pick.length <= hi) out.push(pick);
    }
    return out;
  }
  // greedy: the k best and the k worst options for every allowed k
  const byVibe = q.options.slice().sort((a, b) => b.vibe - a.vibe);
  for (let k = lo; k <= hi; k++) {
    out.push(byVibe.slice(0, k).map((o) => o.id));
    out.push(byVibe.slice(n - k).map((o) => o.id));
  }
  for (const v of new Set(q.options.map((o) => o.vibe))) {
    const same = q.options.filter((o) => o.vibe === v).map((o) => o.id);
    if (same.length >= lo && same.length <= hi) out.push(same);
    if (lo <= 1 && hi >= 1) out.push([same[0]]);
  }
  return out;
}

function rankCandidates(q) {
  const ideal = q.options.map((o) => o.id);
  const out = [ideal, ideal.slice().reverse()];
  for (let i = 0; i + 1 < ideal.length; i++) {
    const a = ideal.slice();
    [a[i], a[i + 1]] = [a[i + 1], a[i]];
    out.push(a);
  }
  const r = ideal.slice(1).concat(ideal[0]);
  out.push(r, r.slice().reverse());
  const sw = ideal.slice();
  [sw[0], sw[sw.length - 1]] = [sw[sw.length - 1], sw[0]];
  out.push(sw);
  return out;
}

/** Candidate answer records for a question (always including a timeout). */
export function candidates(q) {
  const out = [{ to: 1 }];
  switch (q.type) {
    case 'single':
      for (const o of q.options || []) out.push({ v: o.id });
      break;
    case 'multi':
      for (const v of multiCandidates(q)) out.push({ v });
      break;
    case 'number': {
      const n = Math.min(LIMITS.steps, Math.round((q.max - q.min) / q.step));
      for (let k = 0; k <= n; k++) out.push({ v: snapNumber(q, q.min + k * q.step) });
      out.push({ v: q.max });
      break;
    }
    case 'rank':
      for (const v of rankCandidates(q)) out.push({ v });
      break;
    case 'text': {
      if (q.answers && q.answers.length) out.push({ v: q.answers[0] });
      const wrong = WRONG_TEXT.find((w) => !scoreAnswer(q, { v: w }).correct);
      if (wrong) out.push({ v: wrong });
      break;
    }
  }
  return out;
}

// Keep, per distinct outcome (everything scoreAnswer reports except the score
// itself: red line, gold, timeout ...), only the best and the worst scoring
// candidate. The total only depends on those, and it keeps lint fast.
const outcomeKey = (r) =>
  Object.keys(r)
    .filter((k) => k !== 'score' && k !== 'vibe')
    .sort()
    .map((k) => `${k}=${JSON.stringify(r[k])}`)
    .join('&');

function prune(q, list) {
  const groups = new Map();
  for (const rec of list) {
    const r = scoreAnswer(q, rec);
    const key = outcomeKey(r);
    const g = groups.get(key);
    if (!g) groups.set(key, { hi: rec, hs: r.score, lo: rec, ls: r.score });
    else {
      if (r.score > g.hs) Object.assign(g, { hi: rec, hs: r.score });
      if (r.score < g.ls) Object.assign(g, { lo: rec, ls: r.score });
    }
  }
  const out = [];
  for (const g of groups.values()) {
    out.push(g.hi);
    if (g.lo !== g.hi) out.push(g.lo);
  }
  return out;
}

const better = (a, b) => a.percent - b.percent || a.raw - b.raw || b.deal - a.deal || a.gold - b.gold;

/** Coordinate search over the candidates of every question, scored with scoreQuiz. */
function extreme(quiz, cands, dir) {
  const qs = quiz.questions;
  const answers = {};
  // start from the locally best (or worst) answer of each question
  qs.forEach((q, i) => {
    let pick = cands[i][0];
    let ps = null;
    for (const rec of cands[i]) {
      const r = scoreAnswer(q, rec);
      const s = dir * (r.score + (r.gold || 0) * 0.01 - (r.deal ? 1 : 0));
      if (ps === null || s > ps) [pick, ps] = [rec, s];
    }
    answers[q.id] = pick;
  });
  let cur = scoreQuiz(quiz, answers);
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    qs.forEach((q, i) => {
      for (const rec of cands[i]) {
        if (rec === answers[q.id]) continue;
        const prev = answers[q.id];
        answers[q.id] = rec;
        const r = scoreQuiz(quiz, answers);
        if (dir * better(r, cur) > 0) {
          cur = r;
          changed = true;
        } else answers[q.id] = prev;
      }
    });
    if (!changed) break;
  }
  return cur.percent;
}

/** Best and worst overall percent a solver can reach. */
export function reachable(quiz) {
  const qs = quiz.questions || [];
  if (!qs.length) return { best: 0, worst: 0 };
  const cands = qs.map((q) => prune(q, candidates(q)));
  return { best: extreme(quiz, cands, 1), worst: extreme(quiz, cands, -1) };
}

// ---------------------------------------------------------------------------
// topic detectors (on folded text: lowercase, ş->s, ı->i ...)

const NB = '(?<![a-z0-9])';
const NA = '(?![a-z0-9])';
const SENSITIVE = [
  `${NB}din(i|in|ine|ini|inde|inden|e|de|den|dar[a-z]*|siz[a-z]*)?${NA}`,
  'namaz',
  `${NB}oruc`,
  `${NB}inanc`,
  `${NB}mezhe[pb]`,
  `${NB}ate(ist|izm)`,
  `${NB}siyas[ei]`,
  `${NB}sagli[kg](?!li|siz)`,
  `${NB}hastali[kg]`,
  `${NB}ilac`,
  `${NB}terap(?!ist\\s+gibi)`,
  `${NB}depres`,
  `${NB}cinsel`,
  `${NB}(basortu|turban)`,
].map((s) => new RegExp(s));

export function isSensitive(text) {
  const s = fold(text);
  return SENSITIVE.some((re) => re.test(s));
}

const BODY_WORDS = /(?<![a-z0-9])(boy(u|un|unuz|uz|unu)?|kilo(?!met)[a-z]*|vucut[a-z]*|beden[a-z]*)(?![a-z0-9])/;
const BODY_YAS = /(?<![\p{L}\p{N}])yaş(ın|ınız|ı|ım|ında\p{L}*|ını)?(?![\p{L}\p{N}])/u;
const BODY_UNITS = new Set(['cm', 'kg', 'm', 'metre', 'yas', 'boy', 'kilo', 'lb', 'ft']);

export function isBody(q) {
  if (q.type === 'number' && BODY_UNITS.has(fold(q.unit || '').trim())) return true;
  return BODY_WORDS.test(fold(q.prompt)) || BODY_YAS.test(String(q.prompt || '').toLocaleLowerCase('tr'));
}

function hasDeal(q) {
  if (q.type === 'single') return q.options.some((o) => o.vibe === -2);
  if (q.type === 'multi') return q.options.some((o) => o.vibe === -2) || q.noneVibe === -2;
  if (q.type === 'number') return !!(q.hardLo || q.hardHi);
  if (q.type === 'text') return q.vibeWrong === -2 || q.vibeRight === -2;
  return false;
}

export const LINT = {
  flat: { level: 'warn', msg: "bu soru uyumu etkilemez, 'sadece eğlence' yapalım mı?" },
  noIdeal: { level: 'info', msg: "bu soruda 'tam aradığım' yok" },
  few: { level: 'info', msg: 'az soru: sonuç şansa kalır' },
  manyDeal: { level: 'warn', msg: 'herkes uzak dur çıkabilir' },
  timerDeal: { level: 'info', msg: 'süre dolarsa en kötü cevap sayılır; tercih sorusunda süre sadece stres' },
  body: { level: 'warn', msg: 'vücut ölçüsünde sert kırmızı çizgi kırıcı olabilir, aralığı geniş tut' },
  sensitive: { level: 'info', msg: "hassas konu: çözenler cevabını senin göreceğini bilir; istersen 'cevapları gör' ayarını kapat" },
  oneSpelling: { level: 'info', msg: 'farklı yazılışları da ekle' },
  bestLow: { level: 'warn', msg: "kimse %90'ı geçemez" },
  worstHigh: { level: 'info', msg: 'en kötü cevaplarla bile %X çıkıyor' },
};

/** lintQuiz(quiz) -> { best, worst, warnings: [{ qi, code, level, msg }] } */
export function lintQuiz(quiz) {
  const warnings = [];
  const add = (qi, code, msg) => warnings.push({ qi, code, level: LINT[code].level, msg: msg || LINT[code].msg });
  const qs = quiz.questions || [];
  let deals = 0;
  qs.forEach((q, i) => {
    const w = weighted(q);
    const opts = q.options || [];
    if (w && (q.type === 'single' || q.type === 'multi') && opts.length) {
      const vibes = opts.map((o) => o.vibe);
      const flat = vibes.every((v) => v === vibes[0]);
      if (flat) add(i, 'flat');
      else if (!vibes.some((v) => v >= 2)) add(i, 'noIdeal');
    }
    if (w && q.type === 'text' && q.vibeRight === q.vibeWrong) add(i, 'flat');
    const deal = hasDeal(q);
    if (w && deal) deals++;
    // a red line only counts on a weighted question
    if (w && deal && q.timeLimit > 0 && q.type !== 'text') add(i, 'timerDeal');
    if (w && deal && isBody(q)) add(i, 'body');
    if (quiz.settings?.ownerSeesAnswers !== false) {
      const texts = [q.prompt, q.note, ...opts.map((o) => o.label)];
      if (texts.some((t) => t && isSensitive(t))) add(i, 'sensitive');
    }
    if (q.type === 'text' && q.match === 'exact' && (q.answers || []).length === 1) add(i, 'oneSpelling');
  });
  const nw = qs.filter(weighted).length;
  if (qs.length && nw < 6) add(-1, 'few');
  if (deals > 3) add(-1, 'manyDeal');
  const { best, worst } = reachable(quiz);
  if (nw && best < 90) add(-1, 'bestLow', `${LINT.bestLow.msg} (en fazla %${best})`);
  if (nw && worst > 10) add(-1, 'worstHigh', `en kötü cevaplarla bile %${worst} çıkıyor`);
  return { best, worst, warnings };
}

/** Merge warning lists without duplicates (same question and same message or code; the first wins). */
export function mergeWarnings(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const w of list || []) {
      const keys = [`${w.qi}|m:${w.msg}`];
      if (w.code) keys.push(`${w.qi}|c:${w.code}`);
      if (keys.some((k) => seen.has(k))) continue;
      for (const k of keys) seen.add(k);
      out.push(w);
    }
  }
  return out;
}
