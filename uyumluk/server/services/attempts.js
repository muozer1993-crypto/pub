// Solving a quiz. Anti-cheat lives here:
// - one attempt per account per quiz (DB unique key, survives account deletion)
// - questions are served one at a time, the client never sees scoring data
// - answers lock immediately; no going back, no re-answering
// - per-question timers are measured on the server (served_at), not the client
// - nothing is scored until the very end, and the solver only learns the total

import { HttpError } from '../http.js';
import { randomCode } from '../security.js';
import { publicQuestion, attemptOrder, validateAnswer } from '../../shared/schema.js';
import { scoreQuiz } from '../../shared/scoring.js';
import { TIME_GRACE_MS, mutualPercent } from '../../shared/vibes.js';

/** An active attempt counts as "şu an çözüyor" only if it was started or served this recently. */
export const ACTIVE_WINDOW_MS = 2 * 60 * 60e3;

export function makeAttempts({ cfg, db, quizzes }) {
  const now = () => cfg.now();

  function load(id, user) {
    const a = db.get('SELECT * FROM attempts WHERE id = ?', Number(id) || 0);
    if (!a || !user || a.solver_id !== user.id) throw new HttpError(404, 'çözüm bulunamadı');
    return a;
  }

  function start(user, quiz) {
    if (!user.verified_at) throw new HttpError(403, 'çözmek için ekşi nick\'ini doğrulaman lazım');
    if (quiz.owner_id === user.id) throw new HttpError(403, 'kendi testini çözemezsin: düzenleme ekranındaki önizlemeyi kullan');
    if (db.get('SELECT 1 AS x FROM quiz_blocks b JOIN users u ON u.nick_key = b.nick_key WHERE b.owner_id = ? AND u.id = ?', quiz.owner_id, user.id)) {
      throw new HttpError(403, 'test sahibi seni bu testten uzak tutmak istemiş. sözlük geniş.');
    }
    const existing = db.get('SELECT id, status, code, percent FROM attempts WHERE quiz_id = ? AND solver_id = ?', quiz.id, user.id);
    if (existing) return existing;
    if (quiz.status !== 'open' || !quiz.version_id) throw new HttpError(403, 'bu test şu an yeni çözüm kabul etmiyor');
    const v = quizzes.version(quiz.version_id);
    if (!v || !v.data.questions.length) throw new HttpError(410, 'bu test artık yok');
    const seed = randomCode(12);
    const order = attemptOrder(v.data, seed);
    try {
      const r = db.run(
        "INSERT INTO attempts(quiz_id, version_id, solver_id, status, seed, qorder, cur, answers, started_at) VALUES (?,?,?,'active',?,?,0,'{}',?)",
        quiz.id,
        v.id,
        user.id,
        seed,
        JSON.stringify(order),
        now(),
      );
      return { id: Number(r.lastInsertRowid), status: 'active', code: null, percent: null };
    } catch (e) {
      if (/UNIQUE/.test(String(e.message))) {
        return db.get('SELECT id, status, code, percent FROM attempts WHERE quiz_id = ? AND solver_id = ?', quiz.id, user.id);
      }
      throw e;
    }
  }

  function context(a) {
    const v = quizzes.version(a.version_id);
    const quiz = db.get('SELECT status FROM quizzes WHERE id = ?', a.quiz_id);
    if (!v || !quiz || quiz.status === 'deleted' || !v.data.questions.length) throw new HttpError(410, 'bu test silinmiş');
    const order = JSON.parse(a.qorder);
    const byId = new Map(v.data.questions.map((q) => [q.id, q]));
    return { v, order, byId };
  }

  /** Mark expired timed questions as timeouts and advance. Returns the fresh row. */
  function settle(a, ctx) {
    let row = a;
    for (let guard = 0; guard < 100 && row.status === 'active'; guard++) {
      const q = ctx.byId.get(ctx.order[row.cur]);
      if (!q || !row.served_at || !q.timeLimit) break;
      const elapsed = now() - row.served_at;
      if (elapsed <= q.timeLimit * 1000 + TIME_GRACE_MS) break;
      row = advance(row, ctx, q, { to: 1, ms: q.timeLimit * 1000 }, 0);
    }
    return row;
  }

  function advance(a, ctx, q, rec, blur) {
    const answers = JSON.parse(a.answers);
    answers[q.id] = rec;
    const cur = a.cur + 1;
    if (cur >= ctx.order.length) return finish(a, ctx, answers, blur);
    const r = db.run(
      "UPDATE attempts SET answers = ?, cur = ?, served_at = NULL, blur_total = blur_total + ? WHERE id = ? AND cur = ? AND status = 'active'",
      JSON.stringify(answers),
      cur,
      blur,
      a.id,
      a.cur,
    );
    if (!r.changes) throw new HttpError(409, 'bu soru zaten cevaplandı', { stale: true });
    return db.get('SELECT * FROM attempts WHERE id = ?', a.id);
  }

  function finish(a, ctx, answers, blur) {
    const result = scoreQuiz(ctx.v.data, answers);
    const breakdown = result.items.map((it) => ({
      id: it.id,
      w: it.w,
      s: Math.round(it.score * 1000) / 1000,
      d: it.deal ? 1 : 0,
      g: it.gold || 0,
      l: it.lost,
      ...(it.correct !== undefined ? { c: it.correct ? 1 : 0 } : {}),
      ...(it.timeout ? { t: 1 } : {}),
    }));
    for (let i = 0; i < 6; i++) {
      const code = randomCode(8);
      try {
        const r = db.run(
          `UPDATE attempts SET answers = ?, cur = ?, served_at = NULL, status = 'done', percent = ?, raw = ?, deal = ?, gold = ?,
                  breakdown = ?, code = ?, finished_at = ?, blur_total = blur_total + ?
            WHERE id = ? AND cur = ? AND status = 'active'`,
          JSON.stringify(answers),
          ctx.order.length,
          result.percent,
          result.raw,
          result.deal,
          result.gold,
          JSON.stringify(breakdown),
          code,
          now(),
          blur,
          a.id,
          a.cur,
        );
        if (!r.changes) throw new HttpError(409, 'bu soru zaten cevaplandı', { stale: true });
        // freeze the rank as of this moment, so a screenshot and the verify page never disagree later
        const done = db.get('SELECT * FROM attempts WHERE id = ?', a.id);
        const rk = rank(done);
        db.run('UPDATE attempts SET rank_pos = ?, rank_total = ? WHERE id = ?', rk.rank, rk.total, a.id);
        return { ...done, rank_pos: rk.rank, rank_total: rk.total };
      } catch (e) {
        if (!/UNIQUE/.test(String(e.message))) throw e;
      }
    }
    throw new HttpError(500, 'sonuç kaydedilemedi');
  }

  /**
   * What the player sees right now. Untimed questions are served here; a timed
   * question that has not been shown yet only announces its limit (pending) and
   * waits for the solver's "hazırım" (POST /ready), so a GET never starts a clock.
   */
  function state(id, user) {
    let a = load(id, user);
    if (a.status === 'done') return doneState(a);
    const ctx = context(a);
    return db.tx(() => {
      a = settle(db.get('SELECT * FROM attempts WHERE id = ?', a.id), ctx);
      if (a.status === 'done') return doneState(a);
      const q = ctx.byId.get(ctx.order[a.cur]);
      if (!q) throw new HttpError(410, 'bu test bozulmuş');
      if (!a.served_at) {
        if (q.timeLimit) return { status: 'active', attemptId: a.id, index: a.cur, total: ctx.order.length, pending: { timeLimit: q.timeLimit } };
        db.run('UPDATE attempts SET served_at = ? WHERE id = ? AND served_at IS NULL', now(), a.id);
        a = db.get('SELECT * FROM attempts WHERE id = ?', a.id);
      }
      const limitMs = q.timeLimit ? q.timeLimit * 1000 : 0;
      return {
        status: 'active',
        attemptId: a.id,
        index: a.cur,
        total: ctx.order.length,
        question: publicQuestion(q, a.seed),
        limitMs,
        remainingMs: limitMs ? Math.max(0, limitMs - (now() - a.served_at)) : 0,
      };
    });
  }

  function doneState(a) {
    return { status: 'done', attemptId: a.id, code: a.code };
  }

  function answer(id, user, { qid, value, blur }) {
    const a0 = load(id, user);
    if (a0.status === 'done') return { ...doneState(a0), stale: true };
    const ctx = context(a0);
    const outcome = db.tx(() => {
      const a = settle(db.get('SELECT * FROM attempts WHERE id = ?', a0.id), ctx);
      const prev = typeof qid === 'string' ? JSON.parse(a.answers)[qid] : undefined;
      // already closed: by its timer (late) or by an earlier copy of this request (double tap)
      if (prev) return prev.to ? 'late' : 'dup';
      if (a.status === 'done') return 'dup';
      const q = ctx.byId.get(ctx.order[a.cur]);
      if (!q || q.id !== qid || !a.served_at) throw new HttpError(409, 'bu soru artık geçerli değil', { stale: true });
      const elapsed = now() - a.served_at;
      // past the limit (+ network grace), or the client's own timer ran out with nothing selected
      const timedOut = q.timeLimit > 0 && (elapsed > q.timeLimit * 1000 + TIME_GRACE_MS || (value === null && elapsed >= q.timeLimit * 1000 - 1500));
      const b = q.timeLimit > 0 ? Math.min(99, Math.max(0, Math.round(Number(blur) || 0))) : 0;
      let rec;
      if (timedOut) {
        rec = { to: 1, ms: q.timeLimit * 1000 };
      } else {
        const chk = validateAnswer(q, value);
        if (!chk.ok) throw new HttpError(400, chk.error);
        rec = { v: chk.value, ms: elapsed };
      }
      if (b) rec.b = b;
      advance(a, ctx, q, rec, b);
      return timedOut ? 'late' : 'ok';
    });
    const s = state(id, user);
    if (outcome === 'late') return { ...s, late: true };
    // an earlier copy of this answer already closed the question: the first value stands
    return outcome === 'dup' ? { ...s, dup: true } : s;
  }

  // -------------------------------------------------------------------------
  // results

  function byCode(code) {
    if (typeof code !== 'string' || !/^[a-z0-9]{6,12}$/.test(code)) return null;
    return (
      db.get(
        `SELECT a.*, q.slug, q.title AS quiz_title, q.status AS quiz_status, q.owner_id,
                o.nick AS owner_nick, s.nick AS solver_nick
           FROM attempts a JOIN quizzes q ON q.id = a.quiz_id
           JOIN users o ON o.id = q.owner_id JOIN users s ON s.id = a.solver_id
          WHERE a.code = ? AND a.status = 'done'`,
        code,
      ) || null
    );
  }

  function rank(a) {
    const total = db.get("SELECT COUNT(*) AS c FROM attempts WHERE quiz_id = ? AND status = 'done' AND percent IS NOT NULL AND hidden = 0", a.quiz_id).c;
    const better = db.get("SELECT COUNT(*) AS c FROM attempts WHERE quiz_id = ? AND status = 'done' AND percent > ? AND hidden = 0", a.quiz_id, a.percent).c;
    return { rank: better + 1, total: Math.max(total, better + 1) };
  }

  /** The other direction: did the quiz owner solve one of the solver's quizzes? */
  function reverse(ownerId, solverId) {
    return (
      db.get(
        `SELECT a.percent, a.code, q.slug FROM attempts a JOIN quizzes q ON q.id = a.quiz_id
          WHERE a.solver_id = ? AND q.owner_id = ? AND a.status = 'done' AND a.percent IS NOT NULL
          ORDER BY a.finished_at DESC LIMIT 1`,
        ownerId,
        solverId,
      ) || null
    );
  }

  function mutual(ownerId, solverId, percent) {
    const r = reverse(ownerId, solverId);
    return r ? { percent: mutualPercent(percent, r.percent), back: r.percent } : null;
  }

  function listForQuiz(quizId) {
    return db
      .all(
        `SELECT a.id, a.percent, a.deal, a.gold, a.finished_at, a.started_at, a.blur_total, a.hidden, a.scrubbed, a.code, a.solver_id,
                u.nick AS solver_nick, v.num AS version_num
           FROM attempts a JOIN users u ON u.id = a.solver_id JOIN quiz_versions v ON v.id = a.version_id
          WHERE a.quiz_id = ? AND a.status = 'done' AND a.percent IS NOT NULL
          ORDER BY a.percent DESC, a.finished_at ASC`,
        quizId,
      )
      .map((r) => ({ ...r, active: false }));
  }

  /** Attempts in progress right now: abandoned ones (untouched for 2 hours) do not count. */
  function activeCount(quizId) {
    const since = now() - ACTIVE_WINDOW_MS;
    return db.get(
      "SELECT COUNT(*) AS c FROM attempts WHERE quiz_id = ? AND status = 'active' AND (started_at >= ? OR served_at >= ?)",
      quizId,
      since,
      since,
    ).c;
  }

  function listForSolver(userId) {
    return db.all(
      `SELECT a.id, a.status, a.percent, a.code, a.finished_at, a.started_at, q.slug, q.title, q.status AS quiz_status, q.owner_id, u.nick AS owner_nick
         FROM attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN users u ON u.id = q.owner_id
        WHERE a.solver_id = ? AND (a.status = 'active' OR a.percent IS NOT NULL)
        ORDER BY COALESCE(a.finished_at, a.started_at) DESC LIMIT 100`,
      userId,
    );
  }

  function recentOnOwner(ownerId, limit = 20) {
    return db.all(
      `SELECT a.id, a.percent, a.finished_at, a.solver_id, a.hidden, q.title, q.id AS quiz_id, u.nick AS solver_nick
         FROM attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN users u ON u.id = a.solver_id
        WHERE q.owner_id = ? AND a.status = 'done' AND a.percent IS NOT NULL AND a.hidden = 0
        ORDER BY a.finished_at DESC LIMIT ?`,
      ownerId,
      limit,
    );
  }

  /** Owner's view of one attempt (with answers if the solver was told). */
  function ownerView(attemptId, owner) {
    const a = db.get(
      `SELECT a.*, q.owner_id, q.title AS quiz_title, q.id AS quiz_id, q.slug, u.nick AS solver_nick, v.num AS version_num
         FROM attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN users u ON u.id = a.solver_id JOIN quiz_versions v ON v.id = a.version_id
        WHERE a.id = ?`,
      Number(attemptId) || 0,
    );
    if (!a || a.owner_id !== owner.id || a.status !== 'done' || a.percent === null) throw new HttpError(404, 'sonuç bulunamadı');
    return { a, v: quizzes.version(a.version_id) };
  }

  function setHidden(attemptId, owner, hidden) {
    const r = db.run(
      'UPDATE attempts SET hidden = ? WHERE id = ? AND quiz_id IN (SELECT id FROM quizzes WHERE owner_id = ?)',
      hidden ? 1 : 0,
      Number(attemptId) || 0,
      owner.id,
    );
    if (!r.changes) throw new HttpError(404, 'sonuç bulunamadı');
  }

  const api = { start, state, answer, byCode, rank, reverse, mutual, listForQuiz, activeCount, listForSolver, recentOnOwner, ownerView, setHidden, load };

  // feature slots: add new functions as `api.name = function name(...) {...}` directly below your marker

  // @@slot:result
  /** Solver-only: take the public card down (code = NULL) or issue a fresh link. */
  /** An admin took this result's card down after reports (see moderation.resolve). */
  function cardRemovedByAdmin(a) {
    return !!db.get("SELECT 1 AS x FROM audit WHERE action = 'card_removed' AND detail = ? LIMIT 1", `${a.id}:${a.try_num}`);
  }
  api.cardRemovedByAdmin = cardRemovedByAdmin;

  api.card = function card(id, user, action) {
    const a = load(id, user);
    if (a.status !== 'done' || a.percent === null) throw new HttpError(404, 'çözüm bulunamadı');
    if (action === 'revoke') {
      db.run('UPDATE attempts SET code = NULL WHERE id = ?', a.id);
      return { code: null };
    }
    if (action !== 'new') throw new HttpError(400, 'ne yapacağımı anlamadım');
    if (cardRemovedByAdmin(a)) throw new HttpError(403, 'bu kart şikayet üzerine yönetici tarafından kaldırıldı, yeni link verilemiyor');
    for (let i = 0; i < 6; i++) {
      const code = randomCode(8);
      try {
        db.run('UPDATE attempts SET code = ? WHERE id = ?', code, a.id);
        return { code };
      } catch (e) {
        if (!/UNIQUE/.test(String(e.message))) throw e;
      }
    }
    throw new HttpError(500, 'yeni link üretilemedi');
  };


  // @@slot:moderation
  /** Owner grants one more try ("bir hak daha"): archive the result, reset the same row. */
  api.grantRetry = function grantRetry(attemptId, owner) {
    return db.tx(() => {
      const a = db.get(
        `SELECT a.*, q.owner_id, q.status AS quiz_status, q.version_id AS quiz_version_id, u.nick AS solver_nick
           FROM attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN users u ON u.id = a.solver_id WHERE a.id = ?`,
        Number(attemptId) || 0,
      );
      if (!a || a.owner_id !== owner.id) throw new HttpError(404, 'sonuç bulunamadı');
      if (a.status !== 'done') throw new HttpError(400, 'bu çözüm daha bitmemiş, zaten devam edebilir');
      if (a.scrubbed || !a.solver_nick) throw new HttpError(400, 'bu nick hesabını silmiş');
      if ((a.try_num || 1) >= 3) throw new HttpError(400, 'bir kişiye en fazla 2 kez ek hak verilebilir. (bkz: üç kere maşallah)');
      if (a.quiz_status === 'deleted' || !a.quiz_version_id) throw new HttpError(400, 'bu test kaldırılmış');
      if (db.get('SELECT 1 AS x FROM quiz_blocks b JOIN users u ON u.nick_key = b.nick_key WHERE b.owner_id = ? AND u.id = ?', owner.id, a.solver_id)) {
        throw new HttpError(400, 'bu nick engelli. önce engeli kaldır');
      }
      const v = quizzes.version(a.quiz_version_id);
      if (!v || !v.data.questions.length) throw new HttpError(400, 'bu testte soru kalmamış');
      db.run(
        `INSERT INTO attempt_archive(attempt_id, quiz_id, version_id, solver_id, try_num, percent, answers, breakdown, code, finished_at, archived_at, archived_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        a.id,
        a.quiz_id,
        a.version_id,
        a.solver_id,
        a.try_num || 1,
        a.percent,
        a.answers,
        a.breakdown,
        a.code,
        a.finished_at,
        now(),
        owner.id,
      );
      const seed = randomCode(12);
      db.run(
        `UPDATE attempts SET status = 'active', seed = ?, qorder = ?, cur = 0, answers = '{}', served_at = NULL, percent = NULL, raw = NULL, deal = NULL,
                gold = NULL, breakdown = NULL, code = NULL, finished_at = NULL, rank_pos = NULL, rank_total = NULL, blur_total = 0,
                try_num = try_num + 1, version_id = ?, started_at = ?
          WHERE id = ? AND status = 'done'`,
        seed,
        JSON.stringify(attemptOrder(v.data, seed)),
        v.id,
        now(),
        a.id,
      );
      db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', now(), owner.id, 'grant_retry', String(a.id));
      return { ok: true, tryNum: (a.try_num || 1) + 1, left: 3 - ((a.try_num || 1) + 1) };
    });
  };


  // @@slot:player
  /**
   * The solver tapped "hazırım": serve the current question and start its clock
   * (once; a repeat or a reload keeps the original served_at). `index`, when
   * given, must be the question the solver saw announced, so a stale tap from
   * another tab never starts the clock of a question nobody has looked at.
   */
  api.ready = function ready(id, user, { index } = {}) {
    const a0 = load(id, user);
    if (a0.status === 'done') return doneState(a0);
    const ctx = context(a0);
    db.tx(() => {
      const a = settle(db.get('SELECT * FROM attempts WHERE id = ?', a0.id), ctx);
      if (a.status !== 'active' || a.served_at) return;
      if (Number.isInteger(index) && index !== a.cur) return;
      if (!ctx.byId.get(ctx.order[a.cur])) throw new HttpError(410, 'bu test bozulmuş');
      db.run("UPDATE attempts SET served_at = ? WHERE id = ? AND cur = ? AND status = 'active' AND served_at IS NULL", now(), a.id, a.cur);
    });
    return state(id, user);
  };


  return api;
}
