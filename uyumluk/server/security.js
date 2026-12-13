// Passwords, tokens, nick keys, CSRF and rate limiting.

import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw).normalize('NFKC'), salt, 32, SCRYPT);
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('s1$')) {
    // constant-ish time even for unknown users
    await scrypt('x', 'saltsaltsaltsalt', 32, SCRYPT);
    return false;
  }
  const [, saltB64, keyB64] = stored.split('$');
  const want = Buffer.from(keyB64, 'base64');
  const got = await scrypt(String(pw).normalize('NFKC'), Buffer.from(saltB64, 'base64'), want.length, SCRYPT);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function token(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

export function hmac(secret, s) {
  return crypto.createHmac('sha256', secret).update(String(s)).digest('hex');
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const CODE_ALPH = '23456789abcdefghjkmnpqrstuvwxyz'; // 31 chars, unambiguous

/** Unbiased random string from an alphabet. */
export function randomCode(n, alphabet = CODE_ALPH) {
  const out = [];
  const limit = 256 - (256 % alphabet.length);
  while (out.length < n) {
    for (const b of crypto.randomBytes(n * 2)) {
      if (b < limit) out.push(alphabet[b % alphabet.length]);
      if (out.length === n) break;
    }
  }
  return out.join('');
}

// ---------------------------------------------------------------------------
// ekşi nicks

// Ekşi publishes no nick rules; observed: lowercase, letters (incl. Turkish), digits,
// single spaces. This is a permissive pre-filter on the normalised nick; the real
// check is that ekşi prints the same nick on the page we verify against.
export const NICK_RE = /^(?=.{1,60}$)(?=.*[\p{L}\p{N}])[\p{Ll}\p{Lo}\p{Lm}\p{Nd}._'-]+(?: [\p{Ll}\p{Lo}\p{Lm}\p{Nd}._'-]+)*$/u;

export function normalizeNick(nick) {
  return String(nick ?? '')
    .normalize('NFC')
    .toLocaleLowerCase('tr')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Lookup candidates for a typed nick. Ekşi nicks are lowercase; a capital ASCII
 * "I" is ambiguous in Turkish (ı or i?), so both readings are tried.
 */
export function nickVariants(raw) {
  const out = [normalizeNick(raw)];
  if (/I/.test(String(raw ?? ''))) out.push(normalizeNick(String(raw).replace(/I/g, 'i')));
  return [...new Set(out)];
}

export function isValidNick(nick) {
  const n = normalizeNick(nick);
  return n.length >= 1 && n.length <= 60 && NICK_RE.test(n);
}

export function nickKey(secret, nick) {
  return hmac(secret, `nick:${normalizeNick(nick)}`);
}

// ---------------------------------------------------------------------------
// CSRF: token bound to the session (or an anonymous cookie)

export function csrfToken(secret, binding) {
  return hmac(secret, `csrf:${binding}`).slice(0, 40);
}

// ---------------------------------------------------------------------------
// rate limiting (in memory, per process)

export class RateLimiter {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.hits = new Map();
    this.lastSweep = this.now();
  }

  /** true if allowed. Fixed window of windowMs with at most `limit` hits per key. */
  allow(key, limit, windowMs) {
    const t = this.now();
    if (t - this.lastSweep > 60_000) this.sweep(t);
    let e = this.hits.get(key);
    if (!e || t >= e.reset) {
      e = { count: 0, reset: t + windowMs };
      this.hits.set(key, e);
    }
    e.count++;
    return e.count <= limit;
  }

  retryAfter(key) {
    const e = this.hits.get(key);
    return e ? Math.max(1, Math.ceil((e.reset - this.now()) / 1000)) : 1;
  }

  sweep(t) {
    this.lastSweep = t;
    for (const [k, e] of this.hits) if (t >= e.reset) this.hits.delete(k);
  }
}
