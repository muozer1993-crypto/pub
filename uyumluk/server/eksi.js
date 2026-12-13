// Ekşi Sözlük nick ownership check.
//
// Ekşi has no public "login with ekşi" / OAuth API (its apps use a private API
// that third parties must not imitate). So ownership is proven the classic
// way: the user puts a one-time code into something only they can edit and we
// fetch that public page and look for the code *inside that user's own content*:
//
//   entry (primary):  /entry/<id> -> the one <li data-id="<id>" data-author="...">
//                     -> only that entry's own <div class="content">. This markup
//                     has been stable for years; works for çaylaks too.
//   bio (secondary):  /biri/<nick> -> h1#user-profile-title[data-nick] -> only the
//                     profile header region after it, with links to topics and
//                     searches removed. Never the whole page: sidebars carry topic
//                     titles that anyone can write.
//
// The identity we accept is the nick Ekşi itself prints (data-author /
// data-nick), never what the user typed. We are an honest, slow client: our own
// User-Agent, one GET per check, a global gap between requests, and a pause
// when Ekşi (Cloudflare) answers with a challenge. No browser impersonation.

import { normalizeNick } from './security.js';

/** Profile slug: only letters, digits and "-" (spaces become "-"; other punctuation is dropped). */
export function nickSlug(nick) {
  return normalizeNick(nick)
    .replace(/[^\p{L}\p{N}\s-]+/gu, '')
    .trim()
    .replace(/[\s-]+/g, '-');
}

export function profileUrl(base, nick) {
  return `${base}/biri/${encodeURIComponent(nickSlug(nick))}`;
}

/** Ekşi prints nicks lowercase and uses "-" for spaces in profile links. */
export function sameNick(a, b) {
  const c = (x) => normalizeNick(x).replace(/[-\s]+/g, ' ').trim();
  return !!a && !!b && c(a) !== '' && c(a) === c(b);
}

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

// Pasted links may come from Ekşi's historical mirror domains. Only the entry
// number is taken from them; the page itself is always fetched from our own
// configured base URL.
const LINK_HOST_RE = /^eksisozluk\d{0,4}\.(?:com|net|org)$/;

/** "https://eksisozluk.com/entry/123", "eksisozluk.com/entry/123?x#y", "#123", "123" -> "123" (else null). */
export function parseEntryRef(input, bases = []) {
  const s = String(input || '').trim();
  let m = /^#?(\d{1,12})$/.exec(s);
  if (m) return String(Number(m[1]));
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = hostOf(url.href);
  const hosts = new Set(bases.map(hostOf));
  if (!hosts.has(host) && !LINK_HOST_RE.test(host)) return null;
  m = /^\/entry\/(\d{1,12})\/?$/.exec(url.pathname);
  return m ? String(Number(m[1])) : null;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

const dropBlocks = (s) => String(s || '').replace(/<(script|style|template|noscript|textarea)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
export const stripTags = (s) => decodeEntities(dropBlocks(s).replace(/<[^>]*>/g, ' '));

const INVISIBLE = /[­​-‏⁠-⁤﻿]/g;
const squash = (s) => String(s).normalize('NFKC').replace(INVISIBLE, '').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');

/** Does this HTML fragment contain the code? Tags, case, spaces, dashes and invisible characters are ignored. */
export function containsCode(fragment, code) {
  const want = squash(code);
  return want.length >= 8 && squash(stripTags(fragment)).includes(want);
}

export function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : null;
}

const hasClass = (tag, cls) => (attr(tag, 'class') || '').split(/\s+/).includes(cls);

/** The tag closing the element opened at `start` (balanced): { close, end } or null. */
export function closeOf(html, tag, start, limit = 400000) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m.index - start > limit) return null;
    if (m[1]) {
      depth--;
      if (depth === 0) return { close: m.index, end: m.index + m[0].length };
    } else if (!m[0].endsWith('/>')) depth++;
  }
  return null;
}

/**
 * The entry <li data-id="ID" data-author="nick"> on an /entry/ID page.
 * -> null (no such entry) | { ambiguous: true } | { author, content, linkAuthor }
 * content = inner HTML of the entry's own <div class="content"> (null if not found).
 */
export function findEntry(html, id) {
  const want = String(id);
  const hits = [];
  for (const m of html.matchAll(/<li\b[^>]*>/gi)) {
    if (attr(m[0], 'data-id') === want && attr(m[0], 'data-author')) hits.push(m);
  }
  if (hits.length === 0) return null;
  if (hits.length > 1) return { ambiguous: true };
  const m = hits[0];
  const author = attr(m[0], 'data-author').trim();
  const end = closeOf(html, 'li', m.index);
  const li = html.slice(m.index, end ? end.end : Math.min(html.length, m.index + 200000));
  let content = null;
  for (const d of li.matchAll(/<div\b[^>]*>/gi)) {
    if (!hasClass(d[0], 'content')) continue;
    const dEnd = closeOf(li, 'div', d.index);
    if (dEnd) content = li.slice(d.index + d[0].length, dEnd.close);
    break; // the first .content is the entry's own text
  }
  let linkAuthor = null;
  for (const a of li.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const open = a[0].slice(0, a[0].indexOf('>') + 1);
    if (hasClass(open, 'entry-author')) {
      linkAuthor = stripTags(a[1]).replace(/\s+/g, ' ').trim() || null;
      break;
    }
  }
  return { author, content, linkAuthor };
}

// Where the profile header ends: anything after these can hold other people's text.
const PROFILE_STOPS = [
  /<[a-z]+\b[^>]*\bid\s*=\s*["']?(?:entry-item-list|entry-list|pinned-entry|index-section|aside|topic|content-body)\b/i,
  /<li\b[^>]*\bdata-id\s*=/i,
  /<(?:aside|footer|main)\b/i,
  /<[a-z]+\b[^>]*\bclass\s*=\s*["'][^"']*\b(?:topic-item|topic-list|entry-item-list)\b/i,
];

/**
 * Profile page -> { nick, region } | null when the page does not look like a profile.
 * region = the profile header after h1#user-profile-title, with scripts and links to
 * topics / searches removed (topic titles are written by other people).
 */
export function profileInfo(html) {
  const m = /<h1\b[^>]*\bid\s*=\s*["']?user-profile-title\b[^>]*>/i.exec(html);
  if (!m) return null;
  const h1End = html.indexOf('</h1', m.index);
  let nick = attr(m[0], 'data-nick');
  if (!nick && h1End !== -1) nick = stripTags(html.slice(m.index + m[0].length, h1End));
  nick = nick ? nick.replace(/\s+/g, ' ').trim() : '';
  if (!nick) return null;
  const from = h1End === -1 ? m.index + m[0].length : h1End;
  const rest = html.slice(from, from + 80000);
  let end = rest.length;
  for (const re of PROFILE_STOPS) {
    const s = re.exec(rest);
    if (s && s.index < end) end = s.index;
  }
  const region = dropBlocks(rest.slice(0, end)).replace(
    /<a\b[^>]*\bhref\s*=\s*["'][^"']*(?:--\d|[?&]q=|\/basliklar|\/kanal|\/entry\/)[^"']*["'][^>]*>[\s\S]*?<\/a\s*>/gi,
    ' ',
  );
  return { nick, region };
}

/**
 * A real challenge (Cloudflare says so, challenge markup, or 429/503 that tell us
 * when to come back): only this pauses all fetches. A bare 403/429/503 on one URL
 * is not the real page either (isChallenge) but fails only that one check.
 */
export function isHardChallenge(status, headers, text) {
  const h = (name) => (headers && typeof headers.get === 'function' ? headers.get(name) || '' : '');
  if (/challenge/i.test(h('cf-mitigated'))) return true;
  if ((status === 429 || status === 503) && h('retry-after')) return true;
  return CHALLENGE_MARKUP_RE.test(String(text || '').slice(0, 30000));
}

const CHALLENGE_MARKUP_RE = /cf-browser-verification|\/cdn-cgi\/challenge-platform|cf-chl-|cf_chl_|<title>\s*just a moment|attention required!\s*\|\s*cloudflare|ddos-guard/i;

/** Cloudflare / bot-wall answer instead of the real page. */
export function isChallenge(status, headers, text) {
  const h = (name) => (headers && typeof headers.get === 'function' ? headers.get(name) || '' : '');
  if (/challenge/i.test(h('cf-mitigated'))) return true;
  if (status === 403 || status === 429 || status === 503) return true;
  return CHALLENGE_MARKUP_RE.test(String(text || '').slice(0, 30000));
}

async function readLimited(res, limit) {
  if (!res.body || typeof res.body.getReader !== 'function') return (await res.text()).slice(0, limit);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    chunks.push(value);
    if (size >= limit) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      break;
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

const retryAfterSec = (v) => {
  const n = Number(v);
  if (Number.isFinite(n) && n >= 0) return n;
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(0, (t - Date.now()) / 1000) : 0;
};

/** One GET on a configured ekşi host. Redirects are followed only within those hosts (max 3). */
export async function fetchEksi(cfg, url) {
  const allowed = new Set(cfg.eksiBaseUrls.map(hostOf));
  let target = url;
  for (let hop = 0; hop <= 3; hop++) {
    if (!/^https?:\/\//.test(target) || !allowed.has(hostOf(target))) return { kind: 'error', reason: 'bad_host' };
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), cfg.eksiTimeoutMs);
    try {
      const res = await cfg.fetch(target, {
        redirect: 'manual',
        signal: ac.signal,
        headers: {
          'User-Agent': cfg.eksiUserAgent,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'tr-TR,tr;q=0.9',
          'Cache-Control': 'no-cache',
        },
      });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        target = new URL(loc, target).href;
        continue;
      }
      if (res.status === 404 || res.status === 410) return { kind: 'missing', status: res.status };
      const type = res.headers.get('content-type') || '';
      const text = await readLimited(res, 2 * 1024 * 1024);
      if (isChallenge(res.status, res.headers, text)) {
        return { kind: 'blocked', status: res.status, retryAfter: retryAfterSec(res.headers.get('retry-after')), hard: isHardChallenge(res.status, res.headers, text) };
      }
      if (res.status !== 200) return { kind: 'error', status: res.status, reason: 'status' };
      if (type && !/html/i.test(type)) return { kind: 'error', status: 200, reason: 'type' };
      return { kind: 'ok', status: 200, html: text, url: target };
    } catch (e) {
      return { kind: 'error', reason: e && e.name === 'AbortError' ? 'timeout' : 'network' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { kind: 'error', reason: 'redirects' };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Polite client: requests go out one at a time with a gap between them; after a
 * challenge we stop asking for a while instead of hammering.
 */
export function makeEksiClient(cfg) {
  let chain = Promise.resolve();
  let lastAt = 0;
  let waiting = 0;
  let pausedUntil = 0;

  async function get(url) {
    if (cfg.now() < pausedUntil) return { kind: 'blocked', paused: true };
    if (waiting >= 20) return { kind: 'error', reason: 'busy' };
    waiting++;
    const run = chain.then(async () => {
      const wait = lastAt + cfg.eksiMinGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastAt = Date.now();
      return fetchEksi(cfg, url);
    });
    chain = run.catch(() => {});
    try {
      const r = await run;
      if (r.kind === 'blocked' && r.hard) {
        const sec = Math.min(15 * 60, Math.max(60, r.retryAfter || 0));
        pausedUntil = cfg.now() + sec * 1000;
        cfg.log('warn', `ekşi answered ${r.status} (bot wall?), pausing verification fetches for ${sec}s`);
      } else if (r.kind === 'blocked') {
        cfg.log('warn', `ekşi answered ${r.status} without a challenge signal: only this check fails`);
      }
      return r;
    } finally {
      waiting--;
    }
  }

  return {
    get,
    verifyOwnership: (args) => verifyOwnership(cfg, args, get),
    status: () => ({ pausedUntil }),
  };
}

/**
 * -> { ok: true, nick (as ekşi prints it), evidence }
 *  | { ok: false, reason: 'bad_entry'|'missing'|'wrong_author'|'wrong_profile'|'no_code'|'layout'|'unreachable'|'busy' }
 */
export async function verifyOwnership(cfg, { nick, code, method, entryRef }, get = (u) => fetchEksi(cfg, u)) {
  let id = null;
  if (method === 'entry') {
    id = parseEntryRef(entryRef, cfg.eksiBaseUrls);
    if (!id) return { ok: false, reason: 'bad_entry' };
  }
  let lastFail = 'unreachable';
  for (const base of cfg.eksiBaseUrls) {
    const url = method === 'entry' ? `${base}/entry/${id}` : profileUrl(base, nick);
    const r = await get(url);
    if (r.kind === 'blocked' || r.kind === 'error') {
      lastFail = r.reason === 'busy' ? 'busy' : 'unreachable';
      continue;
    }
    if (r.kind === 'missing') return { ok: false, reason: 'missing' };
    if (method === 'entry') {
      const e = findEntry(r.html, id);
      if (!e) return { ok: false, reason: /<li\b[^>]*\bdata-author\s*=/i.test(r.html) ? 'missing' : 'layout' };
      if (e.ambiguous || e.content === null) return { ok: false, reason: 'layout' };
      if (e.linkAuthor && !sameNick(e.linkAuthor, e.author)) return { ok: false, reason: 'layout' };
      if (!sameNick(e.author, nick)) return { ok: false, reason: 'wrong_author', author: e.author };
      if (!containsCode(e.content, code)) return { ok: false, reason: 'no_code' };
      return { ok: true, nick: normalizeNick(e.author), evidence: `${base}/entry/${id}` };
    }
    const p = profileInfo(r.html);
    if (!p) return { ok: false, reason: 'layout' };
    if (!sameNick(p.nick, nick)) return { ok: false, reason: 'wrong_profile' };
    if (!containsCode(p.region, code)) return { ok: false, reason: 'no_code' };
    return { ok: true, nick: normalizeNick(p.nick), evidence: profileUrl(base, p.nick) };
  }
  return { ok: false, reason: lastFail };
}

export const FAIL_MESSAGES = {
  bad_entry: 'entry linkini anlayamadım. ekşi\'de entry\'nin tarihine tıklayıp çıkan linki (…/entry/123456) ya da sadece numarasını yapıştır.',
  missing: 'ekşi\'de böyle bir sayfa yok. nick ya da entry linki doğru mu? silinmiş entry\'ler işe yaramaz.',
  wrong_author: 'bu entry senin nickinle yazılmamış. kendi entry\'lerinden birinin linkini yapıştır.',
  wrong_profile: 'ekşi\'deki profil bu nickle eşleşmedi. nickini ekşi\'de göründüğü gibi yaz.',
  no_code: {
    entry: 'kodu entry\'nde göremedim. entry\'yi kaydettiğinden ve kodu düz yazı olarak (bkz içine koymadan) eklediğinden emin ol. ekşi bazen 1-2 dakika gecikmeli gösterir.',
    bio: 'kodu biyografinde göremedim. kaydettiğinden emin ol ve 1-2 dakika sonra tekrar dene. olmazsa entry yöntemi daha garanti.',
  },
  layout: 'ekşi\'nin sayfası beklediğim gibi gelmedi (tasarım değişmiş ya da geçici bir engel olabilir).',
  unreachable: 'şu an ekşi\'ye ulaşamıyorum (geçici engel, yoğunluk ya da bakım olabilir). birkaç dakika sonra tekrar dene.',
  busy: 'şu an çok fazla doğrulama var, birkaç saniye sonra tekrar dene.',
};

export function failMessage(reason, method) {
  const m = FAIL_MESSAGES[reason];
  if (!m) return 'doğrulanamadı';
  return typeof m === 'string' ? m : m[method] || m.entry;
}
