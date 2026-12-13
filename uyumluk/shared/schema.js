// Quiz definition: sanitising drafts, publish-time validation, the public
// (secret-free) view of a question, answer validation and formatting.
// Isomorphic (server + browser).

import { TYPES, DEAL_MODES, VIBE_MIN, VIBE_MAX, TIME_LIMITS, VIBE_BY_V } from './vibes.js';
import { parseNumberTr } from './textmatch.js';

export const LIMITS = {
  title: 80,
  intro: 600,
  outro: 400,
  secret: 400,
  questions: 40,
  minQuestions: 3,
  prompt: 240,
  note: 200,
  option: 80,
  emoji: 16,
  label: 40,
  unit: 12,
  placeholder: 60,
  answer: 80,
  answers: 10,
  textAnswer: 200,
  options: { single: [2, 12], multi: [2, 24], rank: [3, 7] },
  steps: 2000,
};

export const MATCH_MODES = {
  fuzzy: { label: 'esnek', hint: 'büyük/küçük harf, türkçe karakter, noktalama, ufak yazım hataları ve "lülülü" gibi tekrarlar affedilir' },
  exact: { label: 'birebir', hint: 'harfi harfine aynı olmalı (büyük/küçük harf ve türkçe karakter yine fark etmez)' },
  contains: { label: 'içeriyorsa', hint: 'cevabın içinde bu kelime geçiyorsa doğru' },
  number: { label: 'sayı', hint: 'cevaptaki ilk sayıya bakılır; "dokuz", "kırk yedi", "ikinci" gibi yazılar da anlaşılır' },
};

// ---------------------------------------------------------------------------
// ids and seeded randomness

const ALPH = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 chars, no l/o/0/1

export function randomString(n) {
  const bytes = new Uint8Array(n);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += ALPH[b & 31];
  return s;
}

export const uid = (prefix) => `${prefix}_${randomString(8)}`;
const ID_RE = { q: /^q_[a-z0-9]{4,16}$/, o: /^o_[a-z0-9]{4,16}$/ };

/** Deterministic PRNG (xmur3 + mulberry32) so an attempt always shows the same order. */
export function seededRandom(seed) {
  const str = String(seed);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  let a = (h ^= h >>> 16) >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------------------
// primitive sanitisers

const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const cut = (s, max) => {
  const a = Array.from(s);
  return a.length > max ? a.slice(0, max).join('') : s;
};
/** single-line text */
export const line = (v, max) => cut(String(v ?? '').replace(CTRL, '').replace(/\s+/g, ' ').trim(), max);
/** multi-line text (max 2 blank lines in a row) */
export const para = (v, max) =>
  cut(
    String(v ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(CTRL, '')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    max,
  );
const isNum = (v) => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
const int = (v, lo, hi, def) => (isNum(v) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : def);
const num = (v, lo, hi, def) => (isNum(v) ? Math.min(hi, Math.max(lo, Number(v))) : def);
const bool = (v, def = false) => (typeof v === 'boolean' ? v : def);
export const round6 = (x) => Math.round(x * 1e6) / 1e6;

function sanitizeTime(v) {
  const t = int(v, 0, 300, 0);
  if (t === 0) return 0;
  return Math.max(5, t);
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

// ---------------------------------------------------------------------------
// questions

export function defaultSettings() {
  return {
    dealbreakerMode: 'normal',
    shuffleQuestions: false,
    ownerSeesAnswers: true,
    showDealbreakerHint: false,
    showRank: true,
    listed: false,
    outro: '',
    secretText: '',
    secretThreshold: 80,
  };
}

export function sanitizeSettings(s) {
  const d = defaultSettings();
  if (!s || typeof s !== 'object') return d;
  return {
    dealbreakerMode: Object.hasOwn(DEAL_MODES, s.dealbreakerMode) ? s.dealbreakerMode : d.dealbreakerMode,
    shuffleQuestions: bool(s.shuffleQuestions, d.shuffleQuestions),
    ownerSeesAnswers: bool(s.ownerSeesAnswers, d.ownerSeesAnswers),
    showDealbreakerHint: bool(s.showDealbreakerHint, d.showDealbreakerHint),
    showRank: bool(s.showRank, d.showRank),
    listed: bool(s.listed, d.listed),
    outro: para(s.outro, LIMITS.outro),
    secretText: para(s.secretText, LIMITS.secret),
    secretThreshold: int(s.secretThreshold, 50, 100, d.secretThreshold),
  };
}

function pickId(v, kind, used) {
  if (typeof v === 'string' && ID_RE[kind].test(v) && !used.has(v)) {
    used.add(v);
    return v;
  }
  let id;
  do id = uid(kind);
  while (used.has(id));
  used.add(id);
  return id;
}

export function sanitizeQuestion(input, used = new Set(), usedOpt = new Set()) {
  const src = input && typeof input === 'object' ? input : {};
  const type = Object.hasOwn(TYPES, src.type) ? src.type : 'single';
  const q = {
    id: pickId(src.id, 'q', used),
    type,
    prompt: line(src.prompt, LIMITS.prompt),
    note: line(src.note, LIMITS.note),
    importance: int(src.importance, 0, 5, 3),
    timeLimit: sanitizeTime(src.timeLimit),
  };

  if (type === 'single' || type === 'multi' || type === 'rank') {
    const maxOpts = LIMITS.options[type][1];
    const list = Array.isArray(src.options) ? src.options.slice(0, maxOpts) : [];
    q.options = list.map((o) => {
      const s = o && typeof o === 'object' ? o : {};
      return {
        id: pickId(s.id, 'o', usedOpt),
        label: line(s.label, LIMITS.option),
        emoji: line(s.emoji, LIMITS.emoji),
        vibe: type === 'rank' ? 0 : int(s.vibe, VIBE_MIN, VIBE_MAX, 0),
      };
    });
    if (type !== 'rank') q.keepOrder = bool(src.keepOrder, false);
    if (type === 'multi') {
      const n = q.options.length;
      q.minPicks = int(src.minPicks, 0, n, 0);
      q.maxPicks = int(src.maxPicks, 0, n, 0); // 0 = no limit
      if (q.maxPicks && q.maxPicks < q.minPicks) q.maxPicks = q.minPicks;
      q.noneVibe = int(src.noneVibe, VIBE_MIN, VIBE_MAX, 0);
    }
  } else if (type === 'number') {
    let min = round6(num(src.min, -1e6, 1e6, 0));
    let max = round6(num(src.max, -1e6, 1e6, 100));
    if (max < min) [min, max] = [max, min];
    if (max === min) max = min + 1;
    let step = num(src.step, 0.0001, 1e6, 1);
    if (step > max - min) step = niceStep((max - min) / 10);
    if ((max - min) / step > LIMITS.steps) step = niceStep((max - min) / LIMITS.steps);
    step = round6(step);
    const clampV = (v) => round6(Math.min(max, Math.max(min, v)));
    const span = max - min;
    const idealIn = Array.isArray(src.ideal) ? src.ideal : [];
    const zeroIn = Array.isArray(src.zero) ? src.zero : [];
    let ilo = clampV(num(idealIn[0], -1e9, 1e9, min + span * 0.4));
    let ihi = clampV(num(idealIn[1], -1e9, 1e9, min + span * 0.6));
    if (ihi < ilo) [ilo, ihi] = [ihi, ilo];
    let zlo = clampV(num(zeroIn[0], -1e9, 1e9, min));
    let zhi = clampV(num(zeroIn[1], -1e9, 1e9, max));
    zlo = Math.min(zlo, ilo);
    zhi = Math.max(zhi, ihi);
    Object.assign(q, {
      min,
      max,
      step,
      unit: line(src.unit, LIMITS.unit),
      ui: src.ui === 'input' ? 'input' : 'slider',
      display: src.display === 'time' ? 'time' : 'number',
      leftLabel: line(src.leftLabel, LIMITS.label),
      rightLabel: line(src.rightLabel, LIMITS.label),
      ideal: [ilo, ihi],
      zero: [zlo, zhi],
      hardLo: bool(src.hardLo, false),
      hardHi: bool(src.hardHi, false),
    });
  } else if (type === 'text') {
    const match = Object.hasOwn(MATCH_MODES, src.match) ? src.match : 'fuzzy';
    const seen = new Set();
    const answers = [];
    for (const a of Array.isArray(src.answers) ? src.answers : []) {
      const s = line(a, LIMITS.answer);
      if (s && !seen.has(s)) {
        seen.add(s);
        answers.push(s);
      }
      if (answers.length >= LIMITS.answers) break;
    }
    Object.assign(q, {
      placeholder: line(src.placeholder, LIMITS.placeholder),
      match,
      answers,
      tolerance: match === 'number' ? num(src.tolerance, 0, 1e6, 0) : match === 'fuzzy' ? num(src.tolerance, 0.6, 1, 0.8) : 0,
      vibeRight: int(src.vibeRight, VIBE_MIN, VIBE_MAX, 2),
      vibeWrong: int(src.vibeWrong, VIBE_MIN, VIBE_MAX, -1),
    });
  }
  return q;
}

export function sanitizeQuiz(input) {
  const src = input && typeof input === 'object' ? input : {};
  const used = new Set();
  const usedOpt = new Set();
  const qs = Array.isArray(src.questions) ? src.questions.slice(0, LIMITS.questions) : [];
  return {
    title: line(src.title, LIMITS.title),
    intro: para(src.intro, LIMITS.intro),
    settings: sanitizeSettings(src.settings),
    questions: qs.map((q) => sanitizeQuestion(q, used, usedOpt)),
  };
}

export function blankQuestion(type = 'single') {
  const opt = () => ({ id: uid('o'), label: '', emoji: '', vibe: 0 });
  const base = { id: uid('q'), type, prompt: '', note: '', importance: 3, timeLimit: 0 };
  switch (type) {
    case 'multi':
      return { ...base, options: [opt(), opt(), opt(), opt()], keepOrder: false, minPicks: 0, maxPicks: 0, noneVibe: 0 };
    case 'number':
      return {
        ...base,
        min: 0,
        max: 10,
        step: 1,
        unit: '',
        ui: 'slider',
        display: 'number',
        leftLabel: '',
        rightLabel: '',
        ideal: [4, 6],
        zero: [1, 9],
        hardLo: false,
        hardHi: false,
      };
    case 'rank':
      return { ...base, options: [opt(), opt(), opt(), opt()] };
    case 'text':
      return { ...base, timeLimit: 30, placeholder: '', match: 'fuzzy', answers: [], tolerance: 0.8, vibeRight: 2, vibeWrong: -1 };
    default:
      return { ...base, type: 'single', options: [opt(), opt(), opt()], keepOrder: false };
  }
}

/** New question from a question-bank template (fresh ids). */
export function fromTemplate(tpl, used, usedOpt) {
  const q = tpl && tpl.q ? tpl.q : tpl;
  const copy = JSON.parse(JSON.stringify(q || {}));
  delete copy.id;
  if (Array.isArray(copy.options)) copy.options.forEach((o) => delete o.id);
  return sanitizeQuestion(copy, used, usedOpt);
}

export function cloneQuestion(q) {
  const copy = JSON.parse(JSON.stringify(q));
  copy.id = uid('q');
  if (Array.isArray(copy.options)) copy.options.forEach((o) => (o.id = uid('o')));
  return copy;
}

// ---------------------------------------------------------------------------
// publish-time validation

const hasOptions = (q) => q.type === 'single' || q.type === 'multi' || q.type === 'rank';

/** Errors block publishing; warnings are shown but allowed. qi = question index or -1 for the quiz. */
export function validateQuiz(quiz) {
  const errors = [];
  const warnings = [];
  const E = (qi, msg) => errors.push({ qi, msg });
  const W = (qi, msg) => warnings.push({ qi, msg });

  if (Array.from(quiz.title || '').length < 3) E(-1, 'teste bir başlık ver (en az 3 harf)');
  const n = quiz.questions.length;
  if (n < LIMITS.minQuestions) E(-1, `yayınlamak için en az ${LIMITS.minQuestions} soru lazım`);
  if (n && !quiz.questions.some((q) => q.importance > 0)) {
    E(-1, 'en az bir sorunun önemi "sadece eğlence"den yüksek olmalı, yoksa uyum hesaplanamaz');
  }
  if (quiz.settings.secretText && quiz.settings.secretThreshold > 98) {
    W(-1, `kilitli mesaj için %${quiz.settings.secretThreshold} çok yüksek, kimse göremeyebilir`);
  }

  quiz.questions.forEach((q, i) => {
    if (!q.prompt) E(i, 'soru metni boş');
    if (hasOptions(q)) {
      const min = LIMITS.options[q.type][0];
      const empty = q.options.filter((o) => !o.label && !o.emoji).length;
      if (empty) E(i, 'boş seçenek var: doldur ya da sil');
      if (q.options.length - empty < min) E(i, `en az ${min} seçenek lazım`);
      const labels = q.options.map((o) => `${o.emoji} ${o.label}`.trim().toLocaleLowerCase('tr')).filter(Boolean);
      if (new Set(labels).size !== labels.length) W(i, 'aynı seçenekten iki tane var');
      if (q.type === 'multi' && q.maxPicks && q.maxPicks < q.minPicks) E(i, 'en fazla seçim sayısı en azdan küçük olamaz');
      if (q.type !== 'rank' && q.importance > 0) {
        const vibes = q.options.map((o) => o.vibe);
        if (q.type === 'multi') vibes.push(q.noneVibe);
        if (vibes.every((v) => v === vibes[0])) W(i, 'bütün seçenekler aynı işaretli: bu soru uyumu etkilemez');
      }
    }
    if (q.type === 'text') {
      if (!q.answers.length) E(i, 'kabul edilen en az bir cevap yaz');
      if (q.match === 'number' && q.answers.some((a) => parseNumberTr(a) === null)) E(i, 'sayı modunda her cevap bir sayı olmalı');
      if (q.vibeRight === q.vibeWrong && q.importance > 0) W(i, 'bilse de bilmese de aynı puan: bu soru uyumu etkilemez');
    }
    if (q.type === 'number' && q.importance > 0) {
      if (q.ideal[0] <= q.min && q.ideal[1] >= q.max) W(i, 'ideal aralık her şeyi kapsıyor: bu soru uyumu etkilemez');
    }
  });
  return { ok: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------------------
// what a solver is allowed to see

/** Question without any scoring data; option order shuffled per attempt (seed). */
export function publicQuestion(q, seed) {
  const out = { id: q.id, type: q.type, prompt: q.prompt, note: q.note || '', timeLimit: q.timeLimit || 0 };
  const rnd = seededRandom(`${seed}:${q.id}`);
  const opts = () => (q.options || []).map((o) => ({ id: o.id, label: o.label, emoji: o.emoji || '' }));
  if (q.type === 'single' || q.type === 'multi') {
    out.options = q.keepOrder ? opts() : shuffled(opts(), rnd);
    out.keepOrder = !!q.keepOrder;
    if (q.type === 'multi') {
      out.minPicks = q.minPicks || 0;
      out.maxPicks = q.maxPicks || 0;
    }
  } else if (q.type === 'rank') {
    let o = shuffled(opts(), rnd);
    // the definition order IS the ideal order: never hand it out as the starting order
    if (o.length > 1 && o.every((x, i) => x.id === q.options[i].id)) o = o.slice(1).concat(o[0]);
    out.options = o;
  } else if (q.type === 'number') {
    Object.assign(out, {
      min: q.min,
      max: q.max,
      step: q.step,
      unit: q.unit || '',
      ui: q.ui,
      display: q.display,
      leftLabel: q.leftLabel || '',
      rightLabel: q.rightLabel || '',
    });
  } else if (q.type === 'text') {
    out.placeholder = q.placeholder || '';
  }
  return out;
}

/** Question order for an attempt. */
export function attemptOrder(quiz, seed) {
  const ids = quiz.questions.map((q) => q.id);
  return quiz.settings.shuffleQuestions ? shuffled(ids, seededRandom(`${seed}:order`)) : ids;
}

// ---------------------------------------------------------------------------
// answers

export function snapNumber(q, x) {
  const k = Math.round((x - q.min) / q.step);
  return round6(Math.min(q.max, Math.max(q.min, q.min + k * q.step)));
}

/** Validate a solver's answer against the question. -> { ok, value } | { ok:false, error } */
export function validateAnswer(q, value) {
  const bad = (error) => ({ ok: false, error });
  switch (q.type) {
    case 'single':
      if (typeof value !== 'string' || !q.options.some((o) => o.id === value)) return bad('bir seçenek seç');
      return { ok: true, value };
    case 'multi': {
      if (!Array.isArray(value) || value.length > q.options.length) return bad('geçersiz seçim');
      const set = new Set(value);
      if (set.size !== value.length || !value.every((id) => typeof id === 'string' && q.options.some((o) => o.id === id))) {
        return bad('geçersiz seçim');
      }
      if (value.length < (q.minPicks || 0)) return bad(`en az ${q.minPicks} tane seç`);
      if (q.maxPicks && value.length > q.maxPicks) return bad(`en fazla ${q.maxPicks} tane seçebilirsin`);
      return { ok: true, value: value.slice() };
    }
    case 'number': {
      const x = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(',', '.')) : NaN;
      if (!Number.isFinite(x)) return bad('bir sayı gir');
      if (x < q.min - 1e-9 || x > q.max + 1e-9) return bad(`${fmtNumber(q, q.min)} ile ${fmtNumber(q, q.max)} arasında olmalı`);
      return { ok: true, value: snapNumber(q, x) };
    }
    case 'rank': {
      if (!Array.isArray(value) || value.length !== q.options.length) return bad('bütün maddeleri sırala');
      const set = new Set(value);
      if (set.size !== value.length || !q.options.every((o) => set.has(o.id))) return bad('bütün maddeleri sırala');
      return { ok: true, value: value.slice() };
    }
    case 'text':
      if (typeof value !== 'string') return bad('bir şey yaz');
      return { ok: true, value: line(value, LIMITS.textAnswer) };
    default:
      return bad('bilinmeyen soru tipi');
  }
}

// ---------------------------------------------------------------------------
// formatting

export function fmtTime(mins) {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function fmtNumber(q, v) {
  if (!Number.isFinite(Number(v))) return '';
  if (q.display === 'time') return fmtTime(Number(v));
  const r = Math.round(Number(v) * 10000) / 10000;
  const s = String(r).replace('.', ',');
  return q.unit ? `${s} ${q.unit}` : s;
}

const optLabel = (o) => (o ? `${o.emoji ? o.emoji + ' ' : ''}${o.label}`.trim() : '?');

/** Human readable answer for the owner's view. */
export function summarizeAnswer(q, rec) {
  if (!rec || rec.to) return '⏱ süre doldu';
  const v = rec.v;
  switch (q.type) {
    case 'single':
      return optLabel(q.options.find((o) => o.id === v));
    case 'multi':
      return Array.isArray(v) && v.length ? v.map((id) => optLabel(q.options.find((o) => o.id === id))).join(', ') : '(hiçbiri)';
    case 'number':
      return fmtNumber(q, v);
    case 'rank':
      return Array.isArray(v) ? v.map((id, i) => `${i + 1}. ${optLabel(q.options.find((o) => o.id === id))}`).join(' · ') : '?';
    case 'text':
      return typeof v === 'string' && v ? `“${v}”` : '(boş bıraktı)';
    default:
      return '?';
  }
}

export function vibeOf(v) {
  return VIBE_BY_V[v] || VIBE_BY_V[0];
}

export { TIME_LIMITS };
