// Accounts and sessions. An account is an ekşi nick whose ownership was proven
// (see verify.js); afterwards the user logs in with the password they chose.

import { HttpError } from '../http.js';
import { hashPassword, verifyPassword, token, sha256, nickKey, normalizeNick, nickVariants, csrfToken } from '../security.js';

export const SESSION_COOKIE = 'uy_sid';
export const ANON_COOKIE = 'uy_anon';
const SESSION_DAYS = 60;

export function makeAuth({ cfg, db }) {
  const now = () => cfg.now();

  function isAdmin(user) {
    return !!user && !!user.nick && cfg.adminNicks.some((n) => normalizeNick(n) === normalizeNick(user.nick));
  }

  function publicUser(u) {
    if (!u) return null;
    return { id: u.id, nick: u.nick, verified: !!u.verified_at, admin: isAdmin(u) };
  }

  function userById(id) {
    return db.get('SELECT * FROM users WHERE id = ?', id) || null;
  }

  function userByNick(nick) {
    return db.get('SELECT * FROM users WHERE nick_key = ?', nickKey(cfg.secret, nick)) || null;
  }

  function loadSession(ctx) {
    const t = ctx.cookies[SESSION_COOKIE];
    if (t && t.length <= 100) {
      const s = db.get('SELECT * FROM sessions WHERE token_hash = ?', sha256(t));
      if (s && s.expires_at > now()) {
        const u = userById(s.user_id);
        if (u && !u.deleted_at && !u.banned) {
          ctx.session = s;
          ctx.user = u;
          if (now() - s.last_seen_at > 10 * 60 * 1000) {
            db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?', now(), now() + SESSION_DAYS * 864e5, s.token_hash);
          }
        }
      }
      if (!ctx.user) ctx.clearCookie(SESSION_COOKIE);
    }
    let anon = ctx.cookies[ANON_COOKIE];
    if (!anon || !/^[A-Za-z0-9_-]{16,64}$/.test(anon)) {
      anon = token(18);
      ctx.setCookie(ANON_COOKIE, anon, { maxAge: 365 * 86400 });
      ctx.cookies[ANON_COOKIE] = anon;
    }
    ctx.csrf = csrfToken(cfg.secret, ctx.session ? `s:${ctx.session.token_hash}` : `a:${anon}`);
  }

  function createSession(ctx, userId) {
    const t = token(32);
    const ts = now();
    db.run('INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?,?,?,?,?)', sha256(t), userId, ts, ts + SESSION_DAYS * 864e5, ts);
    ctx.setCookie(SESSION_COOKIE, t, { maxAge: SESSION_DAYS * 86400 });
    // keep session count bounded
    db.run(
      'DELETE FROM sessions WHERE user_id = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 10)',
      userId,
      userId,
    );
  }

  function destroySession(ctx) {
    if (ctx.session) db.run('DELETE FROM sessions WHERE token_hash = ?', ctx.session.token_hash);
    ctx.clearCookie(SESSION_COOKIE);
  }

  async function login(nick, password) {
    let u = null;
    for (const n of nickVariants(nick)) if ((u = userByNick(n))) break;
    const ok = await verifyPassword(String(password || ''), u && !u.deleted_at ? u.pass_hash : null);
    if (!u || u.deleted_at || !ok) throw new HttpError(401, 'nick ya da şifre yanlış');
    if (u.banned) throw new HttpError(403, 'bu hesap engellenmiş');
    return u;
  }

  /** New password; every other session of the user ends (keepTokenHash is the current one). */
  async function changePassword(user, oldPw, newPw, keepTokenHash = '') {
    checkPassword(newPw);
    if (!(await verifyPassword(String(oldPw || ''), user.pass_hash))) throw new HttpError(400, 'mevcut şifre yanlış');
    const h = await hashPassword(newPw);
    db.tx(() => {
      db.run('UPDATE users SET pass_hash = ? WHERE id = ?', h, user.id);
      db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, String(keepTokenHash || ''));
    });
  }

  /**
   * Delete an account: personal data goes, but the nick key stays so the same
   * ekşi nick cannot come back for a second attempt at the same quizzes.
   */
  function deleteAccount(user) {
    const ts = now();
    db.tx(() => {
      db.run(
        "UPDATE quiz_versions SET data = '{\"title\":\"\",\"intro\":\"\",\"settings\":{},\"questions\":[]}' WHERE quiz_id IN (SELECT id FROM quizzes WHERE owner_id = ?)",
        user.id,
      );
      db.run(
        "UPDATE quizzes SET status = 'deleted', listed = 0, draft = '{}', title = '', updated_at = ? WHERE owner_id = ?",
        ts,
        user.id,
      );
      db.run(
        // the row itself stays (quiz_id, solver_id) so the same nick can never solve that quiz again; nothing else does
        "UPDATE attempts SET answers = '{}', breakdown = NULL, code = NULL, percent = NULL, raw = NULL, deal = 0, gold = 0, blur_total = 0, scrubbed = 1, status = 'done', served_at = NULL WHERE solver_id = ?",
        user.id,
      );
      db.run('UPDATE users SET nick = NULL, pass_hash = NULL, verified_at = NULL, deleted_at = ? WHERE id = ?', ts, user.id);
      db.run('DELETE FROM sessions WHERE user_id = ?', user.id);
      db.run("UPDATE verifications SET status = 'rejected', note = 'hesap silindi' WHERE nick_key = ? AND status IN ('open','queued')", user.nick_key);
      // the nick, password hash, code and evidence of every verification go too (the key stays, like users.nick_key)
      db.run("UPDATE verifications SET nick = '', typed_nick = NULL, pass_hash = '', evidence = NULL, code = '' WHERE nick_key = ?", user.nick_key);
    });
  }

  return { isAdmin, publicUser, userById, userByNick, loadSession, createSession, destroySession, login, changePassword, deleteAccount };
}

export function checkPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8) throw new HttpError(400, 'şifre en az 8 karakter olsun');
  if (s.length > 200) throw new HttpError(400, 'şifre çok uzun');
}
