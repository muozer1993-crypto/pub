// Test harness: a real HTTP server on a random port, a fake clock, a temp data
// dir and a tiny cookie-keeping client that behaves like the browser code
// (csrf token from <meta name="csrf">, Origin header on writes).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

export async function startApp(env = {}, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uyumluk-test-'));
  const clock = { t: Date.UTC(2026, 0, 5, 12, 0, 0) };
  const logs = [];
  let app;
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cfg = loadConfig(
    // TRUST_PROXY: every test client gets its own X-Forwarded-For address, like separate people
    { DATA_DIR: dir, PUBLIC_URL: base, EKSI_VERIFY: 'dev', SECRET: 'test-secret-'.padEnd(48, 'x'), EKSI_MIN_GAP_MS: '0', TRUST_PROXY: '1', ...env },
    { now: () => clock.t, log: (...a) => logs.push(a), ...overrides },
  );
  app = createApp(cfg);
  return {
    app,
    cfg,
    base,
    clock,
    logs,
    tick(ms) {
      clock.t += ms;
    },
    client() {
      return new Client(base);
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

let clients = 0;

export class Client {
  constructor(base) {
    this.base = base;
    this.jar = new Map();
    this.csrf = '';
    clients++;
    this.ip = `10.${(clients >> 16) & 255}.${(clients >> 8) & 255}.${clients & 255}`;
  }

  cookie(name) {
    return this.jar.get(name);
  }

  store(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) this.jar.delete(k);
      else this.jar.set(k, v);
    }
  }

  async req(method, url, { body, headers = {}, rawBody, contentType } = {}) {
    const h = { 'x-forwarded-for': this.ip, ...headers };
    if (this.jar.size) h.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
      h['content-type'] = contentType || 'application/json';
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      h['content-type'] = 'application/json';
    }
    if (method !== 'GET' && method !== 'HEAD') {
      if (!('origin' in h)) h.origin = this.base;
      if (!('x-csrf-token' in h)) h['x-csrf-token'] = this.csrf;
      for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    }
    const res = await fetch(this.base + url, { method, headers: h, body: payload, redirect: 'manual' });
    this.store(res);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // html or empty
    }
    return { status: res.status, headers: res.headers, text, json, location: res.headers.get('location') };
  }

  /** GET a page and pick up its csrf token, like the browser scripts do. */
  async page(url) {
    const r = await this.req('GET', url);
    const m = /<meta name="csrf" content="([^"]*)">/.exec(r.text);
    if (m) this.csrf = m[1];
    return r;
  }

  get(url, opts) {
    return this.req('GET', url, opts);
  }
  post(url, body = {}, opts) {
    return this.req('POST', url, { body, ...opts });
  }
  put(url, body = {}, opts) {
    return this.req('PUT', url, { body, ...opts });
  }
}

export const PASSWORD = 'sifre12345';

/** Register through the real flow (EKSI_VERIFY=dev skips the ekşi fetch). */
export async function register(t, c, nick, password = PASSWORD) {
  await c.page('/kayit');
  const s = await c.post('/api/verify/start', { nick, password, adult: true });
  assert.equal(s.status, 200, s.text);
  t.tick(5000);
  const k = await c.post('/api/verify/check', { method: 'entry', entry: '123' });
  assert.equal(k.status, 200, k.text);
  assert.equal(k.json.ok, true, k.text);
  await c.page('/panel');
  return s.json.verification;
}

export async function login(c, nick, password = PASSWORD) {
  await c.page('/giris');
  const r = await c.post('/api/auth/login', { nick, password });
  if (r.status === 200) await c.page('/panel');
  return r;
}

/** A quiz that uses every question type. Labels are unique so tests can pick by label. */
export function sampleQuiz(extra = {}) {
  return {
    title: 'menemen <script>alert(1)</script> testi',
    intro: 'selam, dürüst ol',
    settings: { dealbreakerMode: 'normal', ownerSeesAnswers: true, showRank: true, secretText: 'gizli-mesaj-xyz', secretThreshold: 60, ...(extra.settings || {}) },
    questions: [
      {
        type: 'single',
        prompt: 'menemen soğanlı mı?',
        importance: 4,
        options: [
          { label: 'soğanlı', vibe: 2 },
          { label: 'soğansız', vibe: -2 },
          { label: 'fark etmez', vibe: 0 },
        ],
      },
      { type: 'number', prompt: 'boyun kaç?', importance: 3, min: 150, max: 200, step: 1, unit: 'cm', ideal: [175, 185], zero: [160, 195] },
      { type: 'text', prompt: 'duktur yok mu duktur?', importance: 2, timeLimit: 20, match: 'fuzzy', answers: ['lülülülülülü'], vibeRight: 3, vibeWrong: -1 },
      {
        type: 'multi',
        prompt: 'hangilerini dinlersin?',
        importance: 3,
        options: [
          { label: 'barış manço', vibe: 2 },
          { label: 'tarkan', vibe: 1 },
          { label: 'arabesk rap', vibe: -1 },
          { label: 'hiçbir şey', vibe: -2 },
        ],
      },
      { type: 'rank', prompt: 'sırala', importance: 2, options: [{ label: 'dürüstlük' }, { label: 'mizah' }, { label: 'para' }] },
      ...(extra.questions || []),
    ],
  };
}

/** Owner creates and publishes a quiz. -> { id, slug, url } */
export async function publishQuiz(c, quiz = sampleQuiz()) {
  const r = await c.post('/api/quizzes', {});
  assert.equal(r.status, 200, r.text);
  const p = await c.post(`/api/quizzes/${r.json.id}/publish`, { draft: quiz });
  assert.equal(p.status, 200, p.text);
  return { id: r.json.id, slug: p.json.slug, url: p.json.url, versionId: p.json.versionId };
}

/** Pick an answer for the public question by label (strategy: 'good' or 'bad'). */
export function answerFor(q, strategy = 'good') {
  const byLabel = (l) => q.options.find((o) => o.label === l).id;
  const good = strategy === 'good';
  switch (q.type) {
    case 'single':
      return byLabel(good ? 'soğanlı' : 'soğansız');
    case 'number':
      return good ? 180 : 152;
    case 'text':
      return good ? 'Lülülülü lülü' : 'bilmiyorum';
    case 'multi':
      return good ? [byLabel('barış manço'), byLabel('tarkan')] : [byLabel('hiçbir şey')];
    case 'rank':
      return good ? ['dürüstlük', 'mizah', 'para'].map(byLabel) : ['para', 'mizah', 'dürüstlük'].map(byLabel);
    default:
      throw new Error(`no answer for ${q.type}`);
  }
}

/**
 * Current state of an attempt with the question served. If the server asks for
 * a "ready" tap before a timed question (state.pending), this sends it.
 * Use this instead of a raw GET whenever a test needs the current question.
 */
export async function current(c, attemptId) {
  let st = (await c.get(`/api/attempts/${attemptId}`)).json;
  if (st && st.status === 'active' && st.pending) st = (await c.post(`/api/attempts/${attemptId}/ready`, {})).json;
  return st;
}

/** Solve a quiz through the API. Returns { attemptId, code, states } */
export async function solve(t, c, slug, strategy = 'good') {
  await c.page(`/t/${slug}`);
  const s = await c.post('/api/attempts', { slug });
  assert.equal(s.status, 200, s.text);
  const attemptId = s.json.id;
  const states = [];
  let st = await current(c, attemptId);
  while (st.status === 'active') {
    states.push(st);
    t.tick(1500);
    const r = await c.post(`/api/attempts/${attemptId}/answer`, { qid: st.question.id, value: answerFor(st.question, strategy), blur: 0 });
    assert.equal(r.status, 200, r.text);
    st = r.json;
    if (st.status === 'active' && st.pending) st = await current(c, attemptId);
  }
  return { attemptId, code: st.code, states };
}

/** Every key a solver must never see. */
export const SECRET_KEYS = ['vibe', 'answers', 'ideal', 'zero', 'importance', 'vibeRight', 'vibeWrong', 'tolerance', 'match', 'noneVibe', 'hardLo', 'hardHi', 'weight'];

export function keysDeep(v, out = new Set()) {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysDeep(x, out);
    }
  }
  return out;
}
