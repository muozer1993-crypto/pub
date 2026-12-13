// Application: wiring, middleware and routes.

import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ROOT } from './config.js';
import { openDb } from './db.js';
import { createRouter, createContext, readBody, staticDir, HttpError, isDbBusy } from './http.js';
import { RateLimiter, safeEqual, isValidNick, normalizeNick, nickVariants } from './security.js';
import { makeAuth } from './services/auth.js';
import { makeVerify, VERIFY_COOKIE } from './services/verify.js';
import { makeQuizzes } from './services/quizzes.js';
import { makeAttempts } from './services/attempts.js';
import { makeModeration } from './services/moderation.js';
import { setAssetVersion, layout } from './views/layout.js';
import * as P from './views/pages.js';
import { html } from './views/html.js';
import { sanitizeQuiz, fromTemplate } from '../shared/schema.js';
import { BANK, STARTER_KEYS } from '../shared/question-bank.js';

function assetVersion() {
  const h = crypto.createHash('sha1');
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else h.update(f.name + fs.statSync(p).mtimeMs);
    }
  };
  walk(path.join(ROOT, 'public'));
  walk(path.join(ROOT, 'shared'));
  return h.digest('base64url').slice(0, 10);
}

export function createApp(cfg) {
  const db = openDb(cfg.dbFile);
  const rl = new RateLimiter(cfg.now);
  const auth = makeAuth({ cfg, db });
  const verify = makeVerify({ cfg, db, auth });
  const quizzes = makeQuizzes({ cfg, db });
  const attempts = makeAttempts({ cfg, db, quizzes });
  const router = createRouter();
  const serveStatic = staticDir(path.join(ROOT, 'public'));
  const serveShared = staticDir(path.join(ROOT, 'shared'));
  setAssetVersion(assetVersion());

  const publicOrigin = new URL(cfg.publicUrl).origin;

  // -------------------------------------------------------------------------
  // helpers

  const limit = (ctx, name, max, windowMs, key = ctx.ip) => {
    const k = `${name}:${key}`;
    if (!rl.allow(k, max, windowMs)) throw new HttpError(429, 'çok hızlı gidiyorsun, biraz bekle', { retryAfter: rl.retryAfter(k) });
  };
  const requireUser = (ctx) => {
    if (!ctx.user) throw new HttpError(401, 'önce giriş yap');
    return ctx.user;
  };
  const requirePageUser = (ctx) => {
    if (!ctx.user) {
      ctx.redirect(`/giris?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`);
      return null;
    }
    return ctx.user;
  };
  const requireAdmin = (ctx) => {
    if (!ctx.user || !auth.isAdmin(ctx.user)) throw new HttpError(404, 'bulunamadı');
    return ctx.user;
  };
  const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)[\w\-/.?=&%]*$/.test(n) && !n.startsWith('/api/') ? n : '/panel');
  const page = (ctx, body) => ctx.html(200, String(body));

  function checkOrigin(ctx) {
    const origin = ctx.req.headers.origin;
    const host = ctx.req.headers.host;
    if (origin) {
      if (origin === publicOrigin) return;
      if (host && (origin === `http://${host}` || origin === `https://${host}`)) return;
      throw new HttpError(403, 'izin verilmeyen kaynak');
    }
    const ref = ctx.req.headers.referer;
    if (ref) {
      try {
        const o = new URL(ref).origin;
        if (o === publicOrigin || (host && (o === `http://${host}` || o === `https://${host}`))) return;
      } catch {
        // fallthrough
      }
      throw new HttpError(403, 'izin verilmeyen kaynak');
    }
  }

  function checkCsrf(ctx) {
    checkOrigin(ctx);
    const t = ctx.req.headers['x-csrf-token'];
    if (typeof t !== 'string' || !safeEqual(t, ctx.csrf)) throw new HttpError(403, 'oturum doğrulanamadı, sayfayı yenileyip tekrar dene');
  }

  // -------------------------------------------------------------------------
  // pages

  router.get('/', (ctx) => {
    const stats = db.get(
      "SELECT (SELECT COUNT(*) FROM quizzes WHERE version_id IS NOT NULL AND status != 'deleted') AS quizzes, (SELECT COUNT(*) FROM attempts WHERE status = 'done' AND percent IS NOT NULL) AS solves",
    );
    page(ctx, P.homePage(ctx, { stats }));
  });

  router.get('/giris', (ctx) => {
    if (ctx.user) return ctx.redirect(safeNext(ctx.query.next));
    page(ctx, P.loginPage(ctx, { next: safeNext(ctx.query.next || '') === '/panel' ? '' : safeNext(ctx.query.next) }));
  });

  router.get('/kayit', (ctx) => {
    const v = verify.get(ctx.cookies[VERIFY_COOKIE]);
    const reset = ctx.query.sifre === '1';
    if (ctx.user && !reset && !v) return ctx.redirect('/panel');
    page(ctx, P.registerPage(ctx, { verification: v && (v.status === 'open' || v.status === 'queued') ? verify.describe(v) : null, reset, next: ctx.query.next ? safeNext(ctx.query.next) : '' }));
  });

  router.get('/panel', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const mine = quizzes.listOwned(u);
    const solved = attempts.listForSolver(u.id);
    const recent = attempts.recentOnOwner(u.id, 12);
    // mutual: people who solved my quizzes and whose quizzes I solved
    const outMap = new Map(); // owner_id -> my percent on their quiz
    for (const s of solved) if (s.status === 'done' && s.percent !== null && !outMap.has(s.owner_id)) outMap.set(s.owner_id, s.percent);
    const inRows = db.all(
      `SELECT a.solver_id, u.nick, a.percent FROM attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN users u ON u.id = a.solver_id
        WHERE q.owner_id = ? AND a.status = 'done' AND a.percent IS NOT NULL ORDER BY a.finished_at DESC`,
      u.id,
    );
    const seen = new Set();
    const mutuals = [];
    for (const r of inRows) {
      if (seen.has(r.solver_id) || !outMap.has(r.solver_id) || !r.nick) continue;
      seen.add(r.solver_id);
      const out = outMap.get(r.solver_id);
      mutuals.push({ nick: r.nick, in: r.percent, out, mutual: Math.round(Math.sqrt(out * r.percent)) });
    }
    mutuals.sort((x, y) => y.mutual - x.mutual);
    page(ctx, P.panelPage(ctx, { quizzes: mine, solved, recent, mutuals }));
  });

  router.get('/panel/yeni', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const body = html`<section class="narrow card newquiz">
      <h1>yeni test</h1>
      <p class="muted">nereden başlayalım?</p>
      <div class="choice">
        <button class="choice-btn" data-new="starter"><span class="choice-emoji">🧺</span><strong>hazır paketle başla</strong><span class="muted small">boy, menemen, öncelikler, bir meme ve bir zeka sorusu. sonra istediğin gibi değiştir.</span></button>
        <button class="choice-btn" data-new="blank"><span class="choice-emoji">📝</span><strong>boş başla</strong><span class="muted small">her şeyi kendin yaz, istersen hazır sorulardan ekle.</span></button>
      </div>
      <p class="form-error" role="alert" hidden></p>
    </section>`;
    page(ctx, layout(ctx, { title: 'yeni test', body, script: 'newquiz', noindex: true }));
  });

  router.get('/panel/test/:id', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const q = quizzes.owned(ctx.params.id, u);
    const draft = sanitizeQuiz(JSON.parse(q.draft));
    const versionNum = q.version_id ? db.get('SELECT num FROM quiz_versions WHERE id = ?', q.version_id).num : 0;
    page(ctx, P.builderPage(ctx, { quiz: q, draft, versionNum }));
  });

  router.get('/panel/test/:id/sonuclar', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const q = quizzes.owned(ctx.params.id, u);
    const rows = attempts.listForQuiz(q.id).map((r) => ({ ...r, mutual: attempts.mutual(u.id, r.solver_id, r.percent) }));
    const visible = rows.filter((r) => !r.hidden).map((r) => r.percent);
    const sorted = visible.slice().sort((a, b) => a - b);
    const hist = new Array(10).fill(0);
    for (const p of visible) hist[Math.min(9, Math.floor(p / 10))]++;
    const stats = {
      count: visible.length,
      avg: visible.length ? Math.round(visible.reduce((a, b) => a + b, 0) / visible.length) : null,
      median: sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null,
      max: sorted.length ? sorted[sorted.length - 1] : null,
      hist,
    };
    let perQuestion = null;
    if (q.version_id) {
      const v = quizzes.version(q.version_id);
      if (v.data.settings.ownerSeesAnswers) {
        const bds = db
          .all("SELECT breakdown FROM attempts WHERE version_id = ? AND status = 'done' AND breakdown IS NOT NULL AND hidden = 0", v.id)
          .map((r) => JSON.parse(r.breakdown));
        if (bds.length) {
          perQuestion = {
            versionNum: v.num,
            items: v.data.questions.map((qq) => {
              const its = bds.map((b) => b.find((x) => x.id === qq.id)).filter(Boolean);
              return {
                type: qq.type,
                prompt: qq.prompt,
                avg: its.length ? Math.round((its.reduce((s, x) => s + x.s, 0) / its.length) * 100) : null,
                deal: its.filter((x) => x.d).length,
                timeouts: its.filter((x) => x.t).length,
              };
            }),
          };
        }
      }
    }
    page(ctx, P.quizResultsPage(ctx, { quiz: q, rows, stats, perQuestion, active: attempts.activeCount(q.id) }));
  });

  router.get('/panel/sonuc/:id', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const { a, v } = attempts.ownerView(ctx.params.id, u);
    page(ctx, P.attemptPage(ctx, { a, v, settings: v.data.settings, mutual: attempts.mutual(u.id, a.solver_id, a.percent) }));
  });

  router.get('/t/:slug', (ctx) => {
    const q = quizzes.bySlug(ctx.params.slug);
    if (!q || !q.version_id) throw new HttpError(404, 'bu test yok ya da kaldırılmış. (bkz: link yanlış kopyalanmış)');
    const v = quizzes.version(q.version_id);
    const attempt = ctx.user ? db.get('SELECT id, status, code, percent FROM attempts WHERE quiz_id = ? AND solver_id = ?', q.id, ctx.user.id) : null;
    const solves = db.get("SELECT COUNT(*) AS c FROM attempts WHERE quiz_id = ? AND status = 'done' AND percent IS NOT NULL", q.id).c;
    page(ctx, P.quizPage(ctx, { quiz: q, data: v.data, attempt, solves, isOwner: !!ctx.user && ctx.user.id === q.owner_id }));
  });

  router.get('/t/:slug/coz', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const q = quizzes.bySlug(ctx.params.slug);
    if (!q || !q.version_id) throw new HttpError(404, 'bu test yok');
    const a = db.get('SELECT id, status, code, percent, version_id FROM attempts WHERE quiz_id = ? AND solver_id = ?', q.id, u.id);
    if (!a) return ctx.redirect(`/t/${q.slug}`);
    if (a.status === 'done') return ctx.redirect(a.code ? `/s/${a.code}` : a.percent !== null ? `/sonucum/${a.id}` : `/t/${q.slug}`);
    const v = quizzes.version(a.version_id);
    page(ctx, P.playPage(ctx, { quiz: q, data: v.data, attemptId: a.id }));
  });

  router.get('/s/:code', (ctx) => {
    const a = attempts.byCode(ctx.params.code);
    if (!a) throw new HttpError(404, 'böyle bir sonuç yok. ekran görüntüsündeki kod yanlış olabilir, sahibi kartı kaldırmış olabilir ya da biri photoshop yapmış 👀');
    const v = quizzes.version(a.version_id);
    const viewer = ctx.user ? (ctx.user.id === a.solver_id ? 'solver' : ctx.user.id === a.owner_id ? 'owner' : 'guest') : 'guest';
    const settings = v ? v.data.settings : sanitizeQuiz({}).settings;
    // mutual = this attempt plus the owner's attempt on the solver's quiz; only the two of them see it
    const mutual = viewer !== 'guest' && a.solver_nick && a.owner_nick ? attempts.mutual(a.owner_id, a.solver_id, a.percent) : null;
    // the rank is the one frozen at finish (rank_pos/rank_total), never recomputed
    const rank = !a.hidden && a.rank_pos && a.rank_total ? { rank: a.rank_pos, total: a.rank_total } : null;
    // for the "mesaj" share text: the solver's own open quiz, so the owner can solve back
    const own = viewer === 'solver' ? db.get("SELECT slug FROM quizzes WHERE owner_id = ? AND status = 'open' AND version_id IS NOT NULL ORDER BY id DESC LIMIT 1", a.solver_id) : null;
    page(ctx, P.resultPage(ctx, { a, rank, viewer, settings, mutual, v, backUrl: own ? `${cfg.publicUrl}/t/${own.slug}` : null }));
  });

  router.get('/kesfet', (ctx) => {
    // ?sayfa=N, 30 per page; one extra row tells whether an older page exists
    const n = /^\d{1,5}$/.test(String(ctx.query.sayfa || '')) ? Number(ctx.query.sayfa) : 1;
    const pageNo = n >= 1 ? n : 1;
    const rows = quizzes.listed(P.EXPLORE_PER_PAGE + 1, (pageNo - 1) * P.EXPLORE_PER_PAGE);
    page(ctx, P.explorePage(ctx, { items: rows.slice(0, P.EXPLORE_PER_PAGE), pageNo, hasMore: rows.length > P.EXPLORE_PER_PAGE }));
  });

  router.get('/u/:nick', (ctx) => {
    const nick = normalizeNick(ctx.params.nick);
    const u = isValidNick(nick) ? auth.userByNick(nick) : null;
    if (!u || u.deleted_at || u.banned) throw new HttpError(404, 'böyle bir kullanıcı yok');
    page(ctx, P.profilePage(ctx, { nick: u.nick, verified: !!u.verified_at, quizzes: quizzes.byOwnerNickPublic(u.id) }));
  });

  router.get('/nasil', (ctx) => page(ctx, P.howPage(ctx)));

  router.get('/admin', (ctx) => {
    requireAdmin(ctx);
    const stats = db.get(
      "SELECT (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) AS users, (SELECT COUNT(*) FROM quizzes WHERE status != 'deleted') AS quizzes, (SELECT COUNT(*) FROM attempts WHERE status = 'done') AS solves",
    );
    const users = db.all('SELECT id, nick, verify_method, banned, created_at FROM users ORDER BY id DESC LIMIT 50');
    const qs = db.all('SELECT q.id, q.slug, q.title, q.status, q.version_id, u.nick AS owner_nick FROM quizzes q JOIN users u ON u.id = q.owner_id ORDER BY q.id DESC LIMIT 50');
    page(ctx, P.adminPage(ctx, { queued: verify.listQueued(), users, quizzes: qs, stats }));
  });

  router.get('/healthz', (ctx) => ctx.send(200, 'ok', { 'Content-Type': 'text/plain' }));
  router.get('/robots.txt', (ctx) =>
    ctx.send(200, 'User-agent: *\nDisallow: /panel\nDisallow: /api/\nDisallow: /s/\nDisallow: /admin\n', { 'Content-Type': 'text/plain; charset=utf-8' }),
  );

  // -------------------------------------------------------------------------
  // api: auth & verification

  // Failed logins count against the account, whichever spelling of the nick was
  // typed, and against the (IP, account) pair. A full account bucket still lets a
  // correct password through from an IP with no recent failures for it, so
  // guessing from elsewhere cannot lock the owner out.
  const LOGIN_FAILS = 6;
  const LOGIN_WINDOW = 10 * 60e3;
  router.post('/api/auth/login', async (ctx) => {
    const nick = String(ctx.body.nick || '');
    limit(ctx, 'login', 10, 10 * 60e3);
    let acct = null;
    for (const n of nickVariants(nick)) if ((acct = auth.userByNick(n))) break;
    const who = acct ? acct.nick_key : normalizeNick(nick);
    const kAcct = `login-acct:${who}`;
    const kPair = `login-pair:${ctx.ip}|${who}`;
    const pairFails = rl.count(kPair);
    if (pairFails >= LOGIN_FAILS || (pairFails > 0 && rl.count(kAcct) >= LOGIN_FAILS)) {
      const wait = pairFails >= LOGIN_FAILS ? rl.retryAfter(kPair) : Math.min(rl.retryAfter(kPair), rl.retryAfter(kAcct));
      throw new HttpError(429, 'çok fazla yanlış deneme, biraz bekle', { retryAfter: wait });
    }
    // count the attempt as a failure up front, so parallel guesses see each other,
    // and take it back unless the password really was wrong
    rl.hit(kAcct, LOGIN_WINDOW);
    rl.hit(kPair, LOGIN_WINDOW);
    let u;
    try {
      u = await auth.login(nick, ctx.body.password);
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 401)) {
        rl.undo(kAcct);
        rl.undo(kPair);
      }
      throw e;
    }
    rl.undo(kAcct);
    rl.clear(kPair);
    auth.createSession(ctx, u.id);
    ctx.json(200, { ok: true, next: safeNext(ctx.body.next) });
  });

  router.post('/api/auth/logout', (ctx) => {
    auth.destroySession(ctx);
    ctx.json(200, { ok: true });
  });

  router.post('/api/auth/password', async (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'pw', 6, 10 * 60e3, u.id);
    await auth.changePassword(u, ctx.body.old, ctx.body.new, ctx.session && ctx.session.token_hash);
    ctx.json(200, { ok: true });
  });

  router.post('/api/auth/delete', (ctx) => {
    const u = requireUser(ctx);
    if (normalizeNick(ctx.body.confirm) !== normalizeNick(u.nick)) throw new HttpError(400, 'onay için nickini aynen yaz');
    auth.deleteAccount(u);
    ctx.clearCookie('uy_sid');
    ctx.json(200, { ok: true });
  });

  router.get('/api/verify', (ctx) => {
    const v = verify.get(ctx.cookies[VERIFY_COOKIE]);
    ctx.json(200, { verification: v && (v.status === 'open' || v.status === 'queued') ? verify.describe(v) : null });
  });

  router.post('/api/verify/start', async (ctx) => {
    limit(ctx, 'vstart', 8, 60 * 60e3);
    const r = await verify.start({ nick: ctx.body.nick, password: ctx.body.password, adult: ctx.body.adult === true });
    ctx.setCookie(VERIFY_COOKIE, r.id, { maxAge: 3600 });
    ctx.json(200, { verification: verify.describe(verify.get(r.id)) });
  });

  router.post('/api/verify/check', async (ctx) => {
    limit(ctx, 'vcheck', 40, 60 * 60e3);
    const id = ctx.cookies[VERIFY_COOKIE];
    const r = await verify.check(id, { method: ctx.body.method, entryRef: ctx.body.entry });
    if (r.ok) {
      ctx.clearCookie(VERIFY_COOKIE);
      auth.createSession(ctx, r.userId);
      return ctx.json(200, { ok: true, next: ctx.body.next ? safeNext(ctx.body.next) : '/panel' });
    }
    ctx.json(200, { ok: false, message: r.message, canQueue: r.canQueue });
  });

  router.post('/api/verify/queue', (ctx) => {
    limit(ctx, 'vqueue', 10, 60 * 60e3);
    verify.queue(ctx.cookies[VERIFY_COOKIE], { method: ctx.body.method, entryRef: ctx.body.entry });
    ctx.json(200, { ok: true, verification: verify.describe(verify.get(ctx.cookies[VERIFY_COOKIE])) });
  });

  router.post('/api/verify/cancel', (ctx) => {
    ctx.clearCookie(VERIFY_COOKIE);
    ctx.json(200, { ok: true });
  });

  // -------------------------------------------------------------------------
  // api: quizzes (owner)

  router.post('/api/quizzes', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'qcreate', 20, 60 * 60e3, u.id);
    let draft = { title: '', intro: '', settings: {}, questions: [] };
    if (ctx.body.starter) {
      const used = new Set();
      const usedOpt = new Set();
      draft.questions = STARTER_KEYS.map((k) => BANK.find((b) => b.key === k))
        .filter(Boolean)
        .map((t) => fromTemplate(t, used, usedOpt));
      draft.title = `@${u.nick} ile uyumlu musun?`;
    }
    const r = quizzes.create(u, draft);
    ctx.json(200, { id: r.id, url: `/panel/test/${r.id}` });
  });

  router.put('/api/quizzes/:id', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'qsave', 240, 60e3, u.id);
    // rev: the draft revision the builder last saw; a mismatch answers 409 (edited in another tab)
    const draft = quizzes.saveDraft(ctx.params.id, u, ctx.body.draft, ctx.body.rev);
    ctx.json(200, { ok: true, savedAt: cfg.now(), questions: draft.questions.length, rev: quizzes.revOf(draft) });
  });

  router.post('/api/quizzes/:id/publish', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'qpub', 40, 60 * 60e3, u.id);
    const r = quizzes.publish(ctx.params.id, u, ctx.body.draft);
    ctx.json(200, { ok: true, ...r, url: `${cfg.publicUrl}/t/${r.slug}` });
  });

  router.post('/api/quizzes/:id/status', (ctx) => {
    const u = requireUser(ctx);
    const status = quizzes.setStatus(ctx.params.id, u, ctx.body.status);
    ctx.json(200, { ok: true, status });
  });

  // -------------------------------------------------------------------------
  // api: attempts (solver)

  router.post('/api/attempts', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'astart', 30, 60 * 60e3, u.id);
    const q = quizzes.bySlug(String(ctx.body.slug || ''));
    if (!q) throw new HttpError(404, 'bu test yok');
    const a = attempts.start(u, q);
    // finished without a public card: a revoked card still has its result (/sonucum), a deleted account's has none
    const kept = a.percent !== null && a.percent !== undefined;
    ctx.json(200, { id: a.id, status: a.status, url: a.status === 'done' ? (a.code ? `/s/${a.code}` : kept ? `/sonucum/${a.id}` : `/t/${q.slug}`) : `/t/${q.slug}/coz` });
  });

  router.get('/api/attempts/:id', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'astate', 240, 60e3, u.id);
    ctx.json(200, attempts.state(ctx.params.id, u));
  });

  router.post('/api/attempts/:id/answer', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'aanswer', 120, 60e3, u.id);
    ctx.json(200, attempts.answer(ctx.params.id, u, { qid: ctx.body.qid, value: ctx.body.value, blur: ctx.body.blur }));
  });

  router.post('/api/attempts/:id/hide', (ctx) => {
    const u = requireUser(ctx);
    attempts.setHidden(ctx.params.id, u, !!ctx.body.hidden);
    ctx.json(200, { ok: true });
  });

  // -------------------------------------------------------------------------
  // api: admin

  router.post('/api/admin/verifications/:id/approve', (ctx) => {
    const admin = requireAdmin(ctx);
    // the author nick the admin read on the evidence page (falls back to the shown nick)
    verify.approve(ctx.params.id, admin, typeof ctx.body.nick === 'string' ? ctx.body.nick : undefined);
    ctx.json(200, { ok: true });
  });

  router.post('/api/admin/verifications/:id/reject', (ctx) => {
    const admin = requireAdmin(ctx);
    verify.reject(ctx.params.id, admin, ctx.body.note);
    ctx.json(200, { ok: true });
  });

  router.post('/api/admin/users/:id/ban', (ctx) => {
    const admin = requireAdmin(ctx);
    const id = Number(ctx.params.id) || 0;
    if (id === admin.id) throw new HttpError(400, 'kendini engelleyemezsin');
    db.tx(() => {
      db.run('UPDATE users SET banned = ? WHERE id = ?', ctx.body.banned ? 1 : 0, id);
      if (ctx.body.banned) {
        db.run('DELETE FROM sessions WHERE user_id = ?', id);
        db.run("UPDATE quizzes SET listed = 0, status = CASE WHEN status = 'open' THEN 'closed' ELSE status END WHERE owner_id = ?", id);
      }
      db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', cfg.now(), admin.id, ctx.body.banned ? 'ban' : 'unban', String(id));
    });
    ctx.json(200, { ok: true });
  });

  router.post('/api/admin/quizzes/:id/remove', (ctx) => {
    const admin = requireAdmin(ctx);
    db.run("UPDATE quizzes SET status = 'deleted', listed = 0 WHERE id = ?", Number(ctx.params.id) || 0);
    db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', cfg.now(), admin.id, 'remove_quiz', String(ctx.params.id));
    ctx.json(200, { ok: true });
  });

  // -------------------------------------------------------------------------
  // feature slots: each workstream adds its routes directly below its own marker

  // @@slot:result
  // solver-only way back to a result whose public card was taken down (code = NULL)
  router.get('/sonucum/:id', (ctx) => {
    const u = requirePageUser(ctx);
    if (!u) return;
    const a = attempts.load(ctx.params.id, u);
    if (a.status !== 'done' || a.percent === null) throw new HttpError(404, 'çözüm bulunamadı');
    if (a.code) return ctx.redirect(`/s/${a.code}`);
    const q = db.get('SELECT title, slug FROM quizzes WHERE id = ?', a.quiz_id);
    page(ctx, P.revokedCardPage(ctx, { a, quiz: q, removedByAdmin: attempts.cardRemovedByAdmin(a) }));
  });

  router.post('/api/attempts/:id/card', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'acard', 20, 60 * 60e3, u.id);
    const r = attempts.card(ctx.params.id, u, ctx.body.action);
    ctx.json(200, { ok: true, code: r.code, url: r.code ? `/s/${r.code}` : null });
  });


  // @@slot:moderation
  const moderation = makeModeration({ cfg, db, auth, quizzes, attempts });
  // views reach moderation data (open reports, block list) through ctx.cfg
  cfg.moderation = moderation;

  router.post('/api/reports', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'report', 30, 60 * 60e3, u.id);
    const r = moderation.report(u, { kind: ctx.body.kind, target: ctx.body.target, reason: ctx.body.reason, note: ctx.body.note });
    ctx.json(200, { ok: r.ok });
  });

  router.get('/admin/sikayetler', (ctx) => {
    requireAdmin(ctx);
    page(ctx, P.reportsPage(ctx, { groups: moderation.openGroups() }));
  });

  router.post('/api/admin/reports/resolve', (ctx) => {
    const admin = requireAdmin(ctx);
    const r = moderation.resolve(admin, { kind: ctx.body.kind, target: ctx.body.target, action: ctx.body.action });
    ctx.json(200, r);
  });

  router.post('/api/blocks', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'block', 60, 60 * 60e3, u.id);
    ctx.json(200, moderation.block(u, ctx.body.attemptId));
  });

  router.post('/api/blocks/remove', (ctx) => {
    const u = requireUser(ctx);
    ctx.json(200, moderation.unblock(u, ctx.body.id));
  });

  router.post('/api/attempts/:id/retry', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'retry', 30, 60 * 60e3, u.id);
    ctx.json(200, attempts.grantRetry(ctx.params.id, u));
  });


  // @@slot:player
  // the "hazırım" tap before a timed question: only now does its clock start
  router.post('/api/attempts/:id/ready', (ctx) => {
    const u = requireUser(ctx);
    limit(ctx, 'aready', 120, 60e3, u.id);
    const index = ctx.body && Number.isInteger(ctx.body.index) ? ctx.body.index : undefined;
    ctx.json(200, attempts.ready(ctx.params.id, u, { index }));
  });


  // @@slot:lint


  // @@slot:ops


  // -------------------------------------------------------------------------
  // request handler

  async function handle(req, res) {
    const ctx = createContext(req, res, cfg);
    ctx.cfg = cfg;
    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (ctx.path.startsWith('/static/') && serveStatic(ctx, ctx.path.slice(8))) return;
        if (ctx.path.startsWith('/shared/') && serveShared(ctx, ctx.path.slice(8))) return;
        if (ctx.path === '/favicon.ico' && serveStatic(ctx, 'img/favicon.svg')) return;
      }
      auth.loadSession(ctx);
      ctx.isAdmin = auth.isAdmin(ctx.user);
      const m = router.match(req.method, ctx.path);
      if (!m) throw new HttpError(404, 'aradığın sayfa yok. (bkz: yanlış link)');
      if (m.methodNotAllowed) throw new HttpError(405, 'bu işlem burada yapılmaz');
      ctx.params = m.params;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        limit(ctx, 'api', 600, 60e3);
        checkCsrf(ctx);
        ctx.body = await readBody(req, ctx.path.startsWith('/api/quizzes') ? 512 * 1024 : 64 * 1024);
      }
      await m.handler(ctx);
      if (!ctx.sent) throw new Error(`no response for ${req.method} ${ctx.path}`);
    } catch (e) {
      handleError(ctx, e);
    }
  }

  function handleError(ctx, e) {
    if (!(e instanceof HttpError) && isDbBusy(e)) {
      // another connection holds the write lock: say "try again" instead of a generic 500
      cfg.log('warn', 'db busy', ctx.req.method, ctx.path);
      e = new HttpError(503, 'şu an çok yoğunuz, bir saniye sonra tekrar dene', { retryAfter: 1 });
    }
    const status = e instanceof HttpError ? e.status : 500;
    const busy = status === 503 && e instanceof HttpError;
    if (status >= 500 && !busy) cfg.log('error', ctx.req.method, ctx.path, e && e.stack ? e.stack : e);
    if (ctx.sent) return;
    const msg = status >= 500 && !busy ? 'sunucuda bir şeyler ters gitti, birazdan tekrar dene' : e.message;
    const headers = e.extra && e.extra.retryAfter ? { 'Retry-After': String(e.extra.retryAfter) } : {};
    if (ctx.path.startsWith('/api/')) {
      const extra = e instanceof HttpError ? { ...e.extra } : {};
      delete extra.retryAfter;
      ctx.json(status, { error: msg, ...extra }, headers);
    } else {
      if (!ctx.csrf) ctx.csrf = '';
      try {
        ctx.html(status, String(P.errorPage(ctx, status, msg)), headers);
      } catch (e2) {
        cfg.log('error page failed', e2);
        ctx.send(status, msg, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
    }
  }

  return { handle, db, auth, verify, quizzes, attempts, cfg, close: () => db.close() };
}
