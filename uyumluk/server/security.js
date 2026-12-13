// Passwords, tokens, nick keys, CSRF and rate limiting.

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './http.js';

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/**
 * Counting semaphore with a bounded wait queue. run() rejects with a 503 once
 * `max` jobs are running and `maxQueue` more are waiting, so a burst sheds load
 * instead of making everyone wait behind it.
 */
export class Semaphore {
  constructor(max, maxQueue) {
    this.max = Math.max(1, max);
    this.maxQueue = Math.max(0, maxQueue);
    this.active = 0;
    this.queue = [];
  }

  async run(fn) {
    if (this.active >= this.max) {
      if (this.queue.length >= this.maxQueue) {
        throw new HttpError(503, 'şu an çok yoğunuz, birkaç saniye sonra tekrar dene', { retryAfter: 2 });
      }
      await new Promise((resolve) => this.queue.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next(); // the slot passes straight to the next waiter
      else this.active--;
    }
  }
}

// scrypt runs on the libuv threadpool: never more in flight than it has threads
const POOL = Math.max(1, Math.floor(Number(process.env.UV_THREADPOOL_SIZE)) || 4);
export const scryptGate = new Semaphore(POOL, POOL * 4);
const scrypt = (pw, salt, len) => scryptGate.run(() => scryptAsync(pw, salt, len, SCRYPT));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw).normalize('NFKC'), salt, 32);
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('s1$')) {
    // constant-ish time even for unknown users
    await scrypt('x', 'saltsaltsaltsalt', 32);
    return false;
  }
  const [, saltB64, keyB64] = stored.split('$');
  const want = Buffer.from(keyB64, 'base64');
  const got = await scrypt(String(pw).normalize('NFKC'), Buffer.from(saltB64, 'base64'), want.length);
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

// Ekşi publishes no nick rules; observed: lowercase latin letters (incl. Turkish
// ç ğ ı ö ş ü and â î û), digits, spaces and a little punctuation. Profile links
// write spaces as "-", so spaces and hyphens are the same thing to us: the
// canonical form folds runs of both to one space. Everything else (Cyrillic or
// fullwidth lookalikes, emoji, other scripts) is refused before it gets a key.
// The real check is still that ekşi prints the same nick on the page we verify.
const NICK_CHARS = "a-z0-9çğıöşüâîû._'";
export const NICK_RE = new RegExp(`^(?=.{1,60}$)(?=.*[a-z0-9çğıöşüâîû])[${NICK_CHARS}-]+(?: [${NICK_CHARS}-]+)*$`, 'u');

const foldNick = (s) => s.toLocaleLowerCase('tr').replace(/[\s-]+/g, ' ').trim();

/**
 * The one canonical nick form: NFKC, Turkish lowercase, runs of spaces and
 * hyphens folded to one space, trimmed. The stored nick and the nick key both
 * come from this, everywhere (verification, login, bans, blocks).
 */
export function normalizeNick(nick) {
  return foldNick(
    String(nick ?? '')
      .normalize('NFKC')
      .toLocaleLowerCase('tr')
      .normalize('NFKC'),
  );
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

/** The typed nick before compatibility folding: fullwidth or other lookalikes stay visible here. */
function typedNick(nick) {
  return foldNick(String(nick ?? '').normalize('NFC'));
}

export function isValidNick(nick) {
  const n = typedNick(nick);
  return n.length >= 1 && n.length <= 60 && NICK_RE.test(n) && normalizeNick(nick) === n;
}

/** Letters ekşi does not use (Cyrillic а, fullwidth ａ, Greek ο, ...): worth a clearer message. */
export function hasForeignLetters(nick) {
  return /[\p{L}\p{M}]/u.test(typedNick(nick).replace(/[a-z0-9çğıöşüâîû]/gu, ''));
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

const KEY_MAX = 128;

export class RateLimiter {
  constructor(now = () => Date.now(), { maxKeys = 50_000 } = {}) {
    this.now = now;
    this.maxKeys = maxKeys;
    this.hits = new Map();
    this.lastSweep = this.now();
  }

  /** Keys have a fixed maximum size: longer ones (a nick from a request body, say) are hashed. */
  static key(key) {
    const k = String(key);
    return k.length <= KEY_MAX ? k : `#${crypto.createHash('sha256').update(k).digest('base64url')}`;
  }

  /** Count one hit for key in a fixed window of windowMs; returns the count so far. */
  hit(key, windowMs) {
    const t = this.now();
    if (t - this.lastSweep > 60_000) this.sweep(t);
    const k = RateLimiter.key(key);
    let e = this.hits.get(k);
    if (!e || t >= e.reset) {
      e = { count: 0, reset: t + windowMs };
      this.hits.delete(k); // re-insert: the map stays ordered oldest window first
      this.hits.set(k, e);
      // bounded memory even when keys are attacker-chosen: drop the oldest windows
      for (const old of this.hits.keys()) {
        if (this.hits.size <= this.maxKeys) break;
        this.hits.delete(old);
      }
    }
    e.count++;
    return e.count;
  }

  /** true if allowed. Fixed window of windowMs with at most `limit` hits per key. */
  allow(key, limit, windowMs) {
    return this.hit(key, windowMs) <= limit;
  }

  /** Hits counted for key in its current window (0 if none). */
  count(key) {
    const e = this.hits.get(RateLimiter.key(key));
    return e && this.now() < e.reset ? e.count : 0;
  }

  /** Take one hit back (a reserved attempt that turned out not to count). */
  undo(key) {
    const e = this.hits.get(RateLimiter.key(key));
    if (e && e.count > 0) e.count--;
  }

  clear(key) {
    this.hits.delete(RateLimiter.key(key));
  }

  retryAfter(key) {
    const e = this.hits.get(RateLimiter.key(key));
    return e ? Math.max(1, Math.ceil((e.reset - this.now()) / 1000)) : 1;
  }

  sweep(t) {
    this.lastSweep = t;
    for (const [k, e] of this.hits) if (t >= e.reset) this.hits.delete(k);
  }
}
