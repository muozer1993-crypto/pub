// Runtime configuration from environment variables (see README).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const list = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function loadConfig(env = process.env, overrides = {}) {
  const production = env.NODE_ENV === 'production';
  const port = Number(env.PORT) || 3000;
  const dataDir = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
  const publicUrl = String(env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const verify = ['auto', 'manual', 'dev'].includes(env.EKSI_VERIFY) ? env.EKSI_VERIFY : production ? 'auto' : 'dev';

  const cfg = {
    production,
    port,
    host: env.HOST || '0.0.0.0',
    dataDir,
    dbFile: env.DB_FILE || path.join(dataDir, 'uyumluk.db'),
    publicUrl,
    secure: publicUrl.startsWith('https://'),
    appName: env.APP_NAME || 'uyumluk',
    // '1' / 'true' = one trusted proxy hop, a number = that many hops (see proxyHops in http.js)
    trustProxy: env.TRUST_PROXY || '',
    secret: env.SECRET || '',
    verify, // auto: check ekşi pages, manual: admin approves, dev: no check (local only)
    manualFallback: env.MANUAL_FALLBACK !== '0',
    eksiBaseUrls: list(env.EKSI_BASE_URLS || 'https://eksisozluk.com').map((u) => u.replace(/\/+$/, '')),
    eksiUserAgent: env.EKSI_USER_AGENT || `uyumluk-dogrulama/1.0 (+${publicUrl}/nasil)`,
    eksiTimeoutMs: Number(env.EKSI_TIMEOUT_MS) || 10000,
    eksiMinGapMs: env.EKSI_MIN_GAP_MS !== undefined && env.EKSI_MIN_GAP_MS !== '' ? Math.max(0, Number(env.EKSI_MIN_GAP_MS) || 0) : 1500,
    eksiMethods: list(env.EKSI_METHODS || 'entry,bio').filter((m) => m === 'entry' || m === 'bio'),
    adminNicks: list(env.ADMIN_NICKS).map((n) => n.toLocaleLowerCase('tr')),
    maxQuizzesPerUser: Number(env.MAX_QUIZZES_PER_USER) || 12,
    now: () => Date.now(),
    fetch: globalThis.fetch,
    log: (...a) => console.log(new Date().toISOString(), ...a),
    ...overrides,
  };

  if (!cfg.secret) cfg.secret = loadOrCreateSecret(cfg.dataDir);
  if (cfg.production && cfg.verify === 'dev') {
    throw new Error('EKSI_VERIFY=dev is not allowed with NODE_ENV=production (anyone could claim any nick)');
  }
  return cfg;
}

function loadOrCreateSecret(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'secret.key');
  try {
    const s = fs.readFileSync(file, 'utf8').trim();
    if (s.length >= 32) return s;
  } catch {
    // first run
  }
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, s + '\n', { mode: 0o600 });
  return s;
}
