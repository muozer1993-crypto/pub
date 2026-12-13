// Minimal HTTP toolkit: router, request context, body parsing, cookies,
// static files and security headers. No dependencies.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function createRouter() {
  const routes = [];
  const add = (method, pattern, handler) => {
    const keys = [];
    const src = pattern.replace(/\/:([a-zA-Z_]+)/g, (_, k) => {
      keys.push(k);
      return '/([^/]+)';
    });
    routes.push({ method, re: new RegExp(`^${src}/?$`), keys, handler });
  };
  return {
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    put: (p, h) => add('PUT', p, h),
    delete: (p, h) => add('DELETE', p, h),
    match(method, pathname) {
      let allowed = false;
      for (const r of routes) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) {
          allowed = true;
          continue;
        }
        const params = {};
        try {
          r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        } catch {
          return null;
        }
        return { handler: r.handler, params };
      }
      return allowed ? { methodNotAllowed: true } : null;
    },
  };
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function serializeCookie(name, value, opts = {}) {
  let s = `${name}=${encodeURIComponent(value)}; Path=${opts.path || '/'}`;
  if (opts.maxAge !== undefined) s += `; Max-Age=${Math.floor(opts.maxAge)}`;
  if (opts.httpOnly !== false) s += '; HttpOnly';
  s += `; SameSite=${opts.sameSite || 'Lax'}`;
  if (opts.secure) s += '; Secure';
  return s;
}

export async function readBody(req, limit = 256 * 1024) {
  const len = Number(req.headers['content-length'] || 0);
  if (len > limit) throw new HttpError(413, 'istek çok büyük');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'istek çok büyük');
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  const type = String(req.headers['content-type'] || '');
  if (type.includes('application/json')) {
    try {
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : {};
    } catch {
      throw new HttpError(400, 'geçersiz json');
    }
  }
  if (type.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  throw new HttpError(415, 'desteklenmeyen içerik türü');
}

export function securityHeaders(cfg) {
  const h = {
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  };
  if (cfg.secure) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** Static file server for a directory. Returns a function (ctx, relPath) -> boolean handled. */
export function staticDir(dir) {
  const root = path.resolve(dir);
  const cache = new Map();
  return function serve(ctx, rel) {
    let p;
    try {
      p = decodeURIComponent(rel);
    } catch {
      return false;
    }
    if (p.includes('\0') || p.split(/[\\/]/).some((seg) => seg === '..' || seg.startsWith('.'))) return false;
    const file = path.resolve(root, '.' + path.posix.normalize('/' + p));
    if (!file.startsWith(root + path.sep)) return false;
    const ext = path.extname(file).toLowerCase();
    if (!MIME[ext]) return false;
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      return false;
    }
    if (!st.isFile()) return false;
    let entry = cache.get(file);
    if (!entry || entry.mtime !== st.mtimeMs) {
      const body = fs.readFileSync(file);
      entry = { mtime: st.mtimeMs, body, etag: `"${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 16)}"` };
      cache.set(file, entry);
    }
    const headers = { 'Content-Type': MIME[ext], ETag: entry.etag, 'Cache-Control': 'no-cache' };
    if (ctx.req.headers['if-none-match'] === entry.etag) {
      ctx.send(304, '', headers);
      return true;
    }
    ctx.send(200, ctx.req.method === 'HEAD' ? '' : entry.body, headers);
    return true;
  };
}

/**
 * Number of trusted reverse proxies in front of the app, from TRUST_PROXY:
 * true / '1' / 'true' is one hop, a number N is N hops, anything else is none.
 */
export function proxyHops(v) {
  if (v === true) return 1;
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'true') return 1;
  return /^\d{1,2}$/.test(s) ? Number(s) : 0;
}

/**
 * Client address. Each proxy appends the address it saw to X-Forwarded-For, so
 * only the right end is trustworthy: with N trusted hops the Nth entry from the
 * right was written by the outermost trusted proxy. Everything left of it is
 * whatever the client sent. Without trusted proxies the socket address is used.
 */
export function clientIp(req, hops) {
  const sock = req.socket.remoteAddress || '';
  if (!hops) return sock;
  const list = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!list.length) return sock;
  const ip = list[Math.max(0, list.length - hops)];
  return ip.length <= 64 ? ip : sock;
}

/** SQLITE_BUSY / SQLITE_LOCKED (incl. extended codes): another connection holds the write lock. */
export function isDbBusy(e) {
  if (!e || typeof e !== 'object') return false;
  const c = Number(e.errcode) & 0xff;
  return c === 5 || c === 6 || /database is locked|SQLITE_BUSY/i.test(String(e.message || ''));
}

/** Request context with response helpers. */
export function createContext(req, res, cfg) {
  const url = new URL(req.url, 'http://localhost');
  const cookies = parseCookies(req.headers.cookie);
  const setCookies = [];
  const ip = clientIp(req, proxyHops(cfg.trustProxy));
  const ctx = {
    req,
    res,
    url,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    cookies,
    ip,
    params: {},
    user: null,
    session: null,
    body: undefined,
    sent: false,
    setCookie(name, value, opts = {}) {
      setCookies.push(serializeCookie(name, value, { secure: cfg.secure, ...opts }));
    },
    clearCookie(name) {
      setCookies.push(serializeCookie(name, '', { secure: cfg.secure, maxAge: 0 }));
    },
    send(status, body, headers = {}) {
      if (ctx.sent) return;
      ctx.sent = true;
      const h = { ...securityHeaders(cfg), ...headers };
      if (setCookies.length) h['Set-Cookie'] = setCookies;
      res.writeHead(status, h);
      res.end(req.method === 'HEAD' ? undefined : body);
    },
    html(status, body, headers = {}) {
      ctx.send(status, body, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    },
    json(status, obj, headers = {}) {
      ctx.send(status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    },
    redirect(location, status = 303) {
      ctx.send(status, '', { Location: location, 'Cache-Control': 'no-store' });
    },
  };
  return ctx;
}
