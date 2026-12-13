// Turkish-aware text normalisation, fuzzy matching and number parsing.
// Isomorphic: imported by the server (scoring) and by the browser (builder preview).

const FOLD = { ı: 'i', ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', đ: 'd', ł: 'l', þ: 'th' };

/** Lowercase with Turkish rules (I -> ı, İ -> i). */
export function trLower(s) {
  return String(s ?? '').toLocaleLowerCase('tr');
}

/** Lowercase, strip accents (ç->c, ğ->g, ı->i, ö->o, ş->s, ü->u ...), keep spaces and punctuation. */
export function fold(s) {
  return trLower(s)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[ıßæøœđłþ]/g, (c) => FOLD[c]);
}

/** Folded and reduced to letters and digits only: "Lülü Lülü!" -> "lulululu". */
export function normalizeText(s) {
  return fold(s).replace(/[^\p{L}\p{N}]+/gu, '');
}

/** "looool" -> "lol" */
export function collapseRepeats(s) {
  return String(s).replace(/(.)\1+/gu, '$1');
}

/**
 * If the string is a repetition of a short unit (at least two full copies, a
 * partial last copy allowed) return the unit: "lulululu" -> "lu", "hahah" -> "ha".
 */
export function minimalPeriod(s) {
  const a = Array.from(String(s));
  const n = a.length;
  for (let p = 1; p * 2 <= n; p++) {
    let ok = true;
    for (let i = p; i < n; i++) {
      if (a[i] !== a[i - p]) { ok = false; break; }
    }
    if (ok) return a.slice(0, p).join('');
  }
  return a.join('');
}

export function levenshtein(x, y) {
  const a = Array.from(String(x));
  const b = Array.from(String(y));
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export function similarity(a, b) {
  const la = Array.from(String(a)).length;
  const lb = Array.from(String(b)).length;
  const m = Math.max(la, lb);
  if (m === 0) return 1;
  return 1 - levenshtein(a, b) / m;
}

function forms(s) {
  const n = normalizeText(s);
  const c = collapseRepeats(n);
  const p = minimalPeriod(c);
  // the "unit" form only counts when the string really repeats, so a lone "lu" does not match "lülülülü"
  return [n, c, p !== c ? p : null];
}

/** Similarity of two answers, forgiving repeated letters / syllables ("lülülü" vs "lülülülülülü"). */
export function fuzzyScore(input, accepted) {
  const fi = forms(input);
  const fa = forms(accepted);
  let best = 0;
  for (let k = 0; k < fi.length; k++) {
    const x = fi[k];
    const y = fa[k];
    if (!x || !y) continue;
    if (x === y) return 1;
    const len = Math.max(Array.from(x).length, Array.from(y).length);
    // very short strings must match exactly, otherwise "ab" ~ "ac"
    if (len <= 3) continue;
    best = Math.max(best, similarity(x, y));
  }
  return best;
}

// ---------------------------------------------------------------------------
// Numbers: digits ("1.250", "0,05", "-3") and Turkish words ("kırk yedi",
// "onbir", "ikinci", "iki buçuk", "bin dokuz yüz doksan dokuz").

const UNITS = { sifir: 0, bir: 1, iki: 2, uc: 3, dort: 4, dord: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const TENS = { on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yetmis: 70, seksen: 80, doksan: 90 };
const MULTS = { yuz: 100, bin: 1000, milyon: 1e6, milyar: 1e9 };
const WORDS = Object.assign({}, UNITS, TENS, MULTS, { yarim: 0.5, bucuk: 0.5, ilk: 1 });
// longest first so "altmis" wins over "alti"
const WORD_LIST = Object.keys(WORDS).sort((a, b) => b.length - a.length);
// suffixes allowed after a number word: ordinals, case endings, copula ("dokuzdur", "ikinci", "beşe")
const SUFFIXES = new Set([
  '', 'inci', 'nci', 'uncu', 'ncu', 'unci', 'ncü', 'u', 'i', 'yi', 'yu', 'e', 'a', 'ye', 'ya', 'de', 'da', 'te', 'ta',
  'den', 'dan', 'ten', 'tan', 'dir', 'dur', 'tir', 'tur', 'tane', 'ydi', 'ydu', 'di', 'du', 'ti', 'tu', 'lik', 'luk',
]);

/** Split a folded letter token into number words, or return null. "onbir" -> ["on","bir"], "dokuzdur" -> ["dokuz"] */
function splitNumberWords(tok) {
  const parts = [];
  let i = 0;
  while (i < tok.length) {
    const w = WORD_LIST.find((cand) => tok.startsWith(cand, i));
    if (!w) break;
    parts.push(w);
    i += w.length;
  }
  if (!parts.length) return null;
  const rest = tok.slice(i);
  if (!SUFFIXES.has(rest)) return null;
  if (parts.includes('ilk') && parts.length > 1) return null;
  return parts;
}

function kindOf(w) {
  if (w in UNITS || w === 'ilk') return 'unit';
  if (w in TENS) return 'ten';
  if (w === 'yuz') return 'hundred';
  if (w in MULTS) return 'big';
  return 'half';
}

/**
 * Turn a flat list of tokens (numbers from digits, or number words) into
 * numbers, splitting where the sequence stops being a valid numeral
 * ("bir dokuz" -> [1, 9], "kırk yedi" -> [47]).
 */
function combine(tokens) {
  const out = [];
  let total = 0;
  let cur = 0;
  let last = null; // unit | ten | hundred | big | half | digit
  let active = false;
  const flush = () => {
    if (active) out.push(total + cur);
    total = 0; cur = 0; last = null; active = false;
  };
  for (const t of tokens) {
    if (t === null) { flush(); continue; }
    if (typeof t === 'number') {
      flush();
      cur = t; last = 'digit'; active = true;
      continue;
    }
    const k = kindOf(t);
    const v = WORDS[t];
    if (k === 'unit') {
      if (last === 'unit' || last === 'digit' || last === 'half') flush();
      cur += v; last = 'unit'; active = true;
    } else if (k === 'ten') {
      if (last === 'unit' || last === 'ten' || last === 'digit' || last === 'half') flush();
      cur += v; last = 'ten'; active = true;
    } else if (k === 'hundred') {
      if (last === 'hundred' || last === 'ten' || last === 'half') flush();
      cur = (cur || 1) * 100; last = 'hundred'; active = true;
    } else if (k === 'big') {
      if (last === 'half') flush();
      total += (cur || 1) * v; cur = 0; last = 'big'; active = true;
    } else if (t === 'yarim') {
      flush();
      cur = 0.5; last = 'half'; active = true;
    } else if (t === 'bucuk') {
      if (!active || last === 'half') { flush(); continue; }
      cur += 0.5; last = 'half';
    }
  }
  flush();
  return out;
}

function parseDigits(str) {
  let s = str;
  let neg = false;
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  let v;
  if (s.includes(',')) {
    // Turkish style: dots are thousands, comma is decimal
    v = Number(s.replace(/\./g, '').replace(',', '.').replace(/,/g, ''));
  } else {
    const groups = s.split('.');
    if (groups.length > 1 && groups[0] !== '0' && groups[0] !== '' && groups.slice(1).every((g) => g.length === 3)) {
      v = Number(groups.join('')); // 1.250 -> 1250
    } else if (groups.length > 2) {
      v = NaN;
    } else {
      v = Number(s);
    }
  }
  if (!Number.isFinite(v)) return null;
  return neg ? -v : v;
}

/** Every number in the text, in order of appearance. */
export function extractNumbers(text) {
  const s = fold(text).slice(0, 400);
  const tokens = [];
  const re = /-?\d+(?:[.,]\d+)*|\p{L}+|[^\p{L}\d\s]+/gu;
  let m;
  while ((m = re.exec(s))) {
    const t = m[0];
    if (/^-?\d/.test(t)) {
      const v = parseDigits(t);
      tokens.push(v === null ? null : v);
    } else if (/^\p{L}/u.test(t)) {
      const parts = splitNumberWords(t);
      if (parts) tokens.push(...parts);
      else tokens.push(null);
    } else if (/[%'’]/.test(t)) {
      // "%50", "5'inci" keep the number going
    } else {
      tokens.push(null);
    }
  }
  return combine(tokens);
}

/** First number in the text or null. */
export function parseNumberTr(text) {
  const all = extractNumbers(text);
  return all.length ? all[0] : null;
}

/**
 * Does a typed answer match a text question?
 * q: { match: 'fuzzy'|'exact'|'contains'|'number', answers: string[], tolerance?: number }
 */
export function matchText(q, input) {
  const s = String(input ?? '').slice(0, 300);
  if (!s.trim()) return false;
  const answers = (q.answers || []).map(String).filter((a) => a.trim());
  if (!answers.length) return false;
  const mode = q.match || 'fuzzy';

  if (mode === 'number') {
    const nums = extractNumbers(s);
    // spamming "1 2 3 4 5" must not hit the answer
    if (!nums.length || nums.length > 3) return false;
    const v = nums[0];
    const tol = Math.max(0, Number(q.tolerance) || 0);
    return answers.some((a) => {
      const t = parseNumberTr(a);
      return t !== null && Math.abs(t - v) <= tol + 1e-9;
    });
  }

  const ni = normalizeText(s);
  if (mode === 'exact') {
    return answers.some((a) => {
      const na = normalizeText(a);
      return na ? na === ni : a.trim() === s.trim();
    });
  }
  if (mode === 'contains') {
    // a pasted list of guesses ("orhan pamuk yaşar kemal sait faik ...") must not win
    const words = (x) => x.trim().split(/\s+/).filter(Boolean).length;
    const maxWords = Math.max(...answers.map(words));
    if (words(s) > Math.max(5, maxWords * 2 + 2)) return false;
    return answers.some((a) => {
      const na = normalizeText(a);
      if (!na) return s.includes(a.trim());
      return ni.includes(na) || collapseRepeats(ni).includes(collapseRepeats(na));
    });
  }
  // fuzzy
  let th = Number(q.tolerance);
  if (!Number.isFinite(th) || th <= 0 || th > 1) th = 0.8;
  th = Math.max(0.6, th);
  return answers.some((a) => {
    const na = normalizeText(a);
    if (!na) return a.trim() === s.trim();
    return fuzzyScore(s, a) >= th - 1e-9;
  });
}
