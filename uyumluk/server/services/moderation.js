// Moderation: user reports (şikayet), the admin queue that resolves them and
// owner-side nick blocks. Report rules:
// - one report per (reporter, kind, target): UNIQUE in the reports table
// - a daily cap per reporter
// - a quiz reported by AUTO_UNLIST_AT distinct users leaves keşfet until an admin decides

import { HttpError } from '../http.js';
import { normalizeNick, isValidNick } from '../security.js';

export const REPORT_REASONS = {
  ifsa: 'kişisel bilgi ifşası',
  hakaret: 'hakaret/taciz',
  mustehcen: 'müstehcen',
  resit: 'reşit olmayan',
  taklit: 'sahte nick/taklit',
  spam: 'spam',
  diger: 'diğer',
};
export const REPORT_KINDS = ['quiz', 'result', 'user'];
export const REPORTS_PER_DAY = 10;
export const AUTO_UNLIST_AT = 3;
export const NOTE_MAX = 300;

export function makeModeration({ cfg, db, auth, quizzes, attempts }) {
  const now = () => cfg.now();
  const audit = (actorId, action, detail) =>
    db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', now(), actorId || null, action, String(detail));

  /** Resolve a report target to its canonical form, or throw 404. */
  function resolveTarget(user, kind, target) {
    if (kind === 'quiz') {
      const q = quizzes.bySlug(target);
      if (!q || !q.version_id) throw new HttpError(404, 'bu test yok');
      if (q.owner_id === user.id) throw new HttpError(400, 'kendi testini şikayet edemezsin. (bkz: öz eleştiri)');
      return q.slug;
    }
    if (kind === 'result') {
      const a = attempts.byCode(target);
      if (!a) throw new HttpError(404, 'böyle bir sonuç yok');
      if (a.solver_id === user.id) throw new HttpError(400, 'kendi sonucunu şikayet edemezsin');
      return a.code;
    }
    const nick = normalizeNick(target);
    const u = isValidNick(nick) ? auth.userByNick(nick) : null;
    if (!u || u.deleted_at) throw new HttpError(404, 'böyle bir kullanıcı yok');
    if (u.id === user.id) throw new HttpError(400, 'kendini şikayet edemezsin. (bkz: iç hesaplaşma)');
    return u.nick;
  }

  function report(user, { kind, target, reason, note }) {
    if (!user.verified_at) throw new HttpError(403, 'şikayet için ekşi nickini doğrulaman lazım');
    if (!REPORT_KINDS.includes(kind)) throw new HttpError(400, 'neyi şikayet ettiğin anlaşılmadı');
    if (typeof target !== 'string' || !target.trim() || target.length > 80) throw new HttpError(400, 'şikayet edilen şey bulunamadı');
    if (typeof reason !== 'string' || !Object.hasOwn(REPORT_REASONS, reason)) throw new HttpError(400, 'bir sebep seç');
    const n = typeof note === 'string' ? note.trim() : '';
    if ([...n].length > NOTE_MAX) throw new HttpError(400, `not en fazla ${NOTE_MAX} karakter olabilir`);
    const t = resolveTarget(user, kind, target.trim());
    return db.tx(() => {
      const today = db.get('SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ? AND at > ?', user.id, now() - 24 * 3600e3).c;
      if (today >= REPORTS_PER_DAY) throw new HttpError(429, 'bugünlük şikayet hakkın doldu. yarın yine bekleriz');
      try {
        db.run('INSERT INTO reports(at, reporter_id, kind, target, reason, note) VALUES (?,?,?,?,?,?)', now(), user.id, kind, t, reason, n || null);
      } catch (e) {
        if (/UNIQUE/.test(String(e.message))) throw new HttpError(409, 'bunu zaten şikayet etmişsin, sırada');
        throw e;
      }
      let unlisted = false;
      if (kind === 'quiz') {
        const c = db.get("SELECT COUNT(DISTINCT reporter_id) AS c FROM reports WHERE kind = 'quiz' AND target = ? AND status = 'open'", t).c;
        if (c >= AUTO_UNLIST_AT) {
          const r = db.run('UPDATE quizzes SET listed = 0 WHERE slug = ? AND listed = 1', t);
          if (r.changes) {
            audit(null, 'auto_unlist', t);
            unlisted = true;
          }
        }
      }
      return { ok: true, unlisted };
    });
  }

  /** Open reports grouped by target, most reported first. */
  function openGroups(limit = 200) {
    const rows = db.all(
      `SELECT r.id, r.at, r.kind, r.target, r.reason, r.note, u.nick AS reporter_nick
         FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
        WHERE r.status = 'open' ORDER BY r.at ASC LIMIT 2000`,
    );
    const groups = new Map();
    for (const r of rows) {
      const k = `${r.kind}:${r.target}`;
      let g = groups.get(k);
      if (!g) {
        g = { kind: r.kind, target: r.target, count: 0, reasons: {}, notes: [], first: r.at, last: r.at, info: null };
        groups.set(k, g);
      }
      g.count++;
      g.last = r.at;
      const label = REPORT_REASONS[r.reason] || r.reason;
      g.reasons[label] = (g.reasons[label] || 0) + 1;
      if (r.note) g.notes.push({ nick: r.reporter_nick, note: r.note });
    }
    const list = [...groups.values()].sort((a, b) => b.count - a.count || a.first - b.first).slice(0, limit);
    for (const g of list) g.info = describe(g.kind, g.target);
    return list;
  }

  function describe(kind, target) {
    if (kind === 'quiz') {
      const q = db.get('SELECT q.id, q.slug, q.title, q.status, q.listed, u.nick AS owner_nick FROM quizzes q JOIN users u ON u.id = q.owner_id WHERE q.slug = ?', target);
      return q ? { title: q.title || '(başlıksız)', status: q.status, listed: !!q.listed, owner: q.owner_nick, href: `/t/${q.slug}` } : null;
    }
    if (kind === 'result') {
      const a = db.get(
        `SELECT a.percent, s.nick AS solver_nick, q.title FROM attempts a JOIN users s ON s.id = a.solver_id JOIN quizzes q ON q.id = a.quiz_id WHERE a.code = ?`,
        target,
      );
      return a ? { title: `${a.title || '(başlıksız)'} · %${a.percent}`, owner: a.solver_nick, href: `/s/${target}` } : null;
    }
    const u = auth.userByNick(target);
    return u && !u.deleted_at ? { title: `@${u.nick}`, banned: !!u.banned, href: `/u/${encodeURIComponent(u.nick)}`, userId: u.id } : null;
  }

  /** Admin decision on every open report about one target. action: remove | dismiss */
  function resolve(admin, { kind, target, action }) {
    if (!REPORT_KINDS.includes(kind) || typeof target !== 'string') throw new HttpError(400, 'geçersiz şikayet');
    if (action !== 'remove' && action !== 'dismiss') throw new HttpError(400, 'geçersiz işlem');
    return db.tx(() => {
      const open = db.get("SELECT COUNT(*) AS c FROM reports WHERE kind = ? AND target = ? AND status = 'open'", kind, target).c;
      if (!open) throw new HttpError(404, 'açık şikayet yok');
      if (action === 'remove') {
        if (kind === 'quiz') {
          db.run("UPDATE quizzes SET status = 'deleted', listed = 0 WHERE slug = ?", target);
        } else if (kind === 'result') {
          const a = db.get('SELECT id, try_num FROM attempts WHERE code = ?', target);
          db.run('UPDATE attempts SET code = NULL WHERE code = ?', target);
          // remembered so the solver cannot simply issue a fresh link for the same result
          if (a) audit(admin.id, 'card_removed', `${a.id}:${a.try_num}`);
        } else {
          const u = auth.userByNick(target);
          if (u) {
            if (u.id === admin.id) throw new HttpError(400, 'kendini engelleyemezsin');
            db.run('UPDATE users SET banned = 1 WHERE id = ?', u.id);
            db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
            db.run("UPDATE quizzes SET listed = 0, status = CASE WHEN status = 'open' THEN 'closed' ELSE status END WHERE owner_id = ?", u.id);
            audit(admin.id, 'ban', u.id);
          }
        }
      } else if (kind === 'quiz') {
        // auto-unlisted by reports and the admin found nothing: back to keşfet,
        // but only if that unlisting is the latest word and the owner still wants it listed
        const last = db.get("SELECT action FROM audit WHERE action IN ('auto_unlist', 'relist') AND detail = ? ORDER BY id DESC LIMIT 1", target);
        const q = db.get("SELECT id, version_id FROM quizzes WHERE slug = ? AND status = 'open' AND listed = 0", target);
        const v = last && last.action === 'auto_unlist' && q && q.version_id ? quizzes.version(q.version_id) : null;
        if (v && v.data.settings.listed) {
          db.run('UPDATE quizzes SET listed = 1 WHERE id = ?', q.id);
          audit(admin.id, 'relist', target);
        }
      }
      db.run(
        "UPDATE reports SET status = ?, resolved_by = ?, resolved_at = ? WHERE kind = ? AND target = ? AND status = 'open'",
        action === 'remove' ? 'done' : 'dismissed',
        admin.id,
        now(),
        kind,
        target,
      );
      audit(admin.id, action === 'remove' ? `report_remove_${kind}` : `report_dismiss_${kind}`, target);
      return { ok: true, resolved: open };
    });
  }

  // -------------------------------------------------------------------------
  // owner blocks

  function isBlocked(ownerId, userId) {
    return !!db.get('SELECT 1 AS x FROM quiz_blocks b JOIN users u ON u.nick_key = b.nick_key WHERE b.owner_id = ? AND u.id = ?', ownerId, userId);
  }

  /** Owner blocks the solver of one of their attempts. Hides that solver's results on the owner's quizzes. */
  function block(owner, attemptId) {
    const a = db.get(
      `SELECT a.solver_id, u.nick_key, u.nick FROM attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN users u ON u.id = a.solver_id
        WHERE a.id = ? AND q.owner_id = ?`,
      Number(attemptId) || 0,
      owner.id,
    );
    if (!a) throw new HttpError(404, 'sonuç bulunamadı');
    if (a.solver_id === owner.id) throw new HttpError(400, 'kendini engelleyemezsin');
    return db.tx(() => {
      db.run('INSERT INTO quiz_blocks(owner_id, nick_key, nick, at) VALUES (?,?,?,?) ON CONFLICT(owner_id, nick_key) DO NOTHING', owner.id, a.nick_key, a.nick, now());
      db.run('UPDATE attempts SET hidden = 1 WHERE solver_id = ? AND quiz_id IN (SELECT id FROM quizzes WHERE owner_id = ?)', a.solver_id, owner.id);
      audit(owner.id, 'block', a.solver_id);
      return { ok: true, nick: a.nick };
    });
  }

  function unblock(owner, id) {
    const r = db.run('DELETE FROM quiz_blocks WHERE owner_id = ? AND rowid = ?', owner.id, Number(id) || 0);
    if (!r.changes) throw new HttpError(404, 'bu nick zaten engelli değil');
    audit(owner.id, 'unblock', Number(id));
    return { ok: true };
  }

  function listBlocks(ownerId) {
    return db.all('SELECT b.rowid AS id, COALESCE(u.nick, b.nick) AS nick, b.at FROM quiz_blocks b LEFT JOIN users u ON u.nick_key = b.nick_key WHERE b.owner_id = ? ORDER BY b.at DESC', ownerId);
  }

  /** user ids of the nicks this owner blocked (accounts that still exist) */
  function blockedUserIds(ownerId) {
    return new Set(db.all('SELECT u.id FROM quiz_blocks b JOIN users u ON u.nick_key = b.nick_key WHERE b.owner_id = ?', ownerId).map((r) => r.id));
  }

  /** An active attempt reset by an owner-granted retry: { tryNum, fresh } or null. */
  function retryOf(attemptId) {
    const a = db.get("SELECT try_num, cur, served_at FROM attempts WHERE id = ? AND status = 'active'", Number(attemptId) || 0);
    return a && a.try_num > 1 ? { tryNum: a.try_num, fresh: a.cur === 0 && !a.served_at } : null;
  }

  /** attempt id -> try_num for one quiz (owner's results page) */
  function tryNums(quizId) {
    return new Map(db.all('SELECT id, try_num FROM attempts WHERE quiz_id = ?', quizId).map((r) => [r.id, r.try_num || 1]));
  }

  return { report, openGroups, resolve, isBlocked, block, unblock, listBlocks, blockedUserIds, tryNums, retryOf };
}
