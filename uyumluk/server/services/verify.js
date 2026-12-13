// Proving ownership of an ekşi nick (registration and password reset share it).
//
// 1. start: user picks nick + password, gets a one-time code (bound to their browser)
// 2. they put the code in one of their entries (or their ekşi biography)
// 3. check: we fetch the public page and look for the code in their own content
//    (EKSI_VERIFY=manual or when ekşi is unreachable: queue for an admin instead)
// 4. success: the account is created, or taken over by the proven owner. The
//    account is keyed by the nick exactly as ekşi prints it, not as typed.

import { HttpError } from '../http.js';
import { hashPassword, randomCode, token, nickKey, normalizeNick, isValidNick } from '../security.js';
import { checkPassword } from './auth.js';
import { makeEksiClient, profileUrl, parseEntryRef, failMessage } from '../eksi.js';

export const VERIFY_COOKIE = 'uy_vf';
const TTL_MS = 60 * 60 * 1000;
const MAX_CHECKS = 12;
const CHECK_GAP_MS = 4000;

export function makeVerify({ cfg, db, auth }) {
  const now = () => cfg.now();
  const eksi = makeEksiClient(cfg);

  async function start({ nick, password, adult }) {
    if (!isValidNick(nick)) throw new HttpError(400, 'bu bir ekşi nicki gibi durmuyor (harf, rakam ve tek boşluklar; en fazla 60 karakter)');
    if (/I/.test(String(nick))) throw new HttpError(400, 'nickini ekşi\'deki gibi küçük harfle yaz (büyük "I" ı mı i mi anlaşılmıyor)');
    checkPassword(password);
    if (adult !== true) throw new HttpError(400, '18 yaşından büyük olduğunu onaylaman lazım');
    const n = normalizeNick(nick);
    const key = nickKey(cfg.secret, n);
    const existing = db.get('SELECT banned FROM users WHERE nick_key = ?', key);
    if (existing && existing.banned) throw new HttpError(403, 'bu nick engellenmiş');
    const open = db.get("SELECT COUNT(*) AS c FROM verifications WHERE nick_key = ? AND status = 'open' AND expires_at > ?", key, now()).c;
    if (open >= 5) throw new HttpError(429, 'bu nick için çok fazla açık doğrulama var, biraz bekle');
    const id = token(24);
    const code = `uyumluk-${randomCode(6)}`;
    const ts = now();
    db.run(
      "INSERT INTO verifications(id, nick_key, nick, code, pass_hash, purpose, status, created_at, expires_at) VALUES (?,?,?,?,?,?,'open',?,?)",
      id,
      key,
      n,
      code,
      await hashPassword(password),
      existing ? 'reset' : 'register',
      ts,
      ts + TTL_MS,
    );
    return { id, nick: n, code, purpose: existing ? 'reset' : 'register', expiresAt: ts + TTL_MS };
  }

  function get(id) {
    if (typeof id !== 'string' || id.length > 64) return null;
    const v = db.get('SELECT * FROM verifications WHERE id = ?', id);
    if (!v) return null;
    if (v.status === 'open' && v.expires_at <= now()) return { ...v, status: 'expired' };
    return v;
  }

  function describe(v) {
    if (!v) return null;
    return {
      nick: v.nick,
      code: v.code,
      status: v.status,
      purpose: v.purpose,
      expiresAt: v.expires_at,
      profileUrl: profileUrl(cfg.eksiBaseUrls[0], v.nick),
      mode: cfg.verify,
      manualFallback: cfg.manualFallback,
      methods: cfg.eksiMethods,
    };
  }

  /**
   * Create or take over the account for a proven nick. `proven` is the nick as
   * ekşi printed it (entry author / profile title); it wins over what was typed.
   */
  function finalize(v, method, proven, evidence) {
    const nick = proven ? normalizeNick(proven) : v.nick;
    const key = proven ? nickKey(cfg.secret, nick) : v.nick_key;
    return db.tx(() => {
      const ts = now();
      const u = db.get('SELECT * FROM users WHERE nick_key = ?', key);
      if (u && u.banned) throw new HttpError(403, 'bu nick engellenmiş');
      let userId;
      if (u) {
        db.run('UPDATE users SET nick = ?, pass_hash = ?, verified_at = ?, verify_method = ?, deleted_at = NULL WHERE id = ?', nick, v.pass_hash, ts, method, u.id);
        db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
        userId = u.id;
      } else {
        userId = Number(
          db.run(
            'INSERT INTO users(nick_key, nick, pass_hash, verified_at, verify_method, created_at) VALUES (?,?,?,?,?,?)',
            key,
            nick,
            v.pass_hash,
            ts,
            method,
            ts,
          ).lastInsertRowid,
        );
      }
      db.run("UPDATE verifications SET status = 'done', method = ?, evidence = COALESCE(?, evidence) WHERE id = ?", method, evidence || null, v.id);
      db.run(
        "UPDATE verifications SET status = 'rejected', note = 'aynı nick için başka bir doğrulama tamamlandı' WHERE nick_key IN (?, ?) AND id != ? AND status IN ('open','queued')",
        key,
        v.nick_key,
        v.id,
      );
      db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', ts, userId, u ? 'verify_takeover' : 'verify_register', method);
      return userId;
    });
  }

  function requireOpen(id) {
    const v = get(id);
    if (!v) throw new HttpError(404, 'doğrulama bulunamadı, baştan başla');
    if (v.status === 'expired') throw new HttpError(410, 'kodun süresi doldu, baştan başla');
    if (v.status !== 'open') throw new HttpError(409, v.status === 'queued' ? 'zaten admin onayına gönderildi' : 'bu doğrulama kapandı');
    return v;
  }

  /** -> { ok: true, userId } | { ok: false, message, canQueue } */
  async function check(id, { method, entryRef }) {
    const v = requireOpen(id);
    if (!cfg.eksiMethods.includes(method)) throw new HttpError(400, 'yöntem seç');
    if (method === 'entry' && !parseEntryRef(entryRef, cfg.eksiBaseUrls)) throw new HttpError(400, failMessage('bad_entry'));
    if (cfg.verify === 'manual') return { ok: false, message: 'doğrulama şu an admin onayıyla yapılıyor: kodu yerleştirdiysen onaya gönder.', canQueue: true };
    if (v.checks >= MAX_CHECKS) throw new HttpError(429, 'çok fazla deneme, baştan başla');
    if (v.last_check_at && now() - v.last_check_at < CHECK_GAP_MS) throw new HttpError(429, 'biraz yavaş, birkaç saniye sonra tekrar dene');
    db.run('UPDATE verifications SET checks = checks + 1, last_check_at = ? WHERE id = ?', now(), v.id);

    if (cfg.verify === 'dev') return { ok: true, userId: finalize(v, 'dev') };

    const r = await eksi.verifyOwnership({ nick: v.nick, code: v.code, method, entryRef });
    db.run('UPDATE verifications SET note = ? WHERE id = ?', r.ok ? 'ok' : r.reason, v.id);
    if (r.ok) {
      const fresh = get(id);
      if (!fresh || fresh.status !== 'open') throw new HttpError(409, 'bu doğrulama kapandı');
      return { ok: true, userId: finalize(fresh, method, r.nick, r.evidence) };
    }
    // our side might be the problem (ekşi unreachable, page layout changed, bio markup unknown): let a human look
    const ours = r.reason === 'unreachable' || r.reason === 'layout' || r.reason === 'busy' || (method === 'bio' && r.reason === 'no_code');
    return { ok: false, reason: r.reason, message: failMessage(r.reason, method), canQueue: cfg.manualFallback && ours };
  }

  function queue(id, { method, entryRef }) {
    const v = requireOpen(id);
    if (cfg.verify !== 'manual' && !cfg.manualFallback) throw new HttpError(403, 'admin onayı kapalı');
    if (!cfg.eksiMethods.includes(method)) throw new HttpError(400, 'yöntem seç');
    if (method === 'entry' && !parseEntryRef(entryRef, cfg.eksiBaseUrls)) throw new HttpError(400, failMessage('bad_entry'));
    const evidence = method === 'entry' ? `${cfg.eksiBaseUrls[0]}/entry/${parseEntryRef(entryRef, cfg.eksiBaseUrls)}` : profileUrl(cfg.eksiBaseUrls[0], v.nick);
    db.run("UPDATE verifications SET status = 'queued', method = ?, evidence = ?, expires_at = ? WHERE id = ?", method === 'entry' ? 'entry' : 'bio', evidence, now() + 14 * 864e5, v.id);
    return { queued: true };
  }

  function listQueued() {
    return db.all("SELECT id, nick, code, method, evidence, purpose, created_at FROM verifications WHERE status = 'queued' ORDER BY created_at LIMIT 200");
  }

  function approve(id, admin) {
    const v = db.get("SELECT * FROM verifications WHERE id = ? AND status = 'queued'", id);
    if (!v) throw new HttpError(404, 'bekleyen doğrulama yok');
    const userId = finalize(v, 'manual');
    db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', now(), admin.id, 'approve_verification', v.nick);
    return userId;
  }

  function reject(id, admin, note) {
    const r = db.run("UPDATE verifications SET status = 'rejected', note = ? WHERE id = ? AND status = 'queued'", String(note || '').slice(0, 200), id);
    if (!r.changes) throw new HttpError(404, 'bekleyen doğrulama yok');
    db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', now(), admin.id, 'reject_verification', id);
  }

  return { start, get, describe, check, queue, listQueued, approve, reject, finalize, auth };
}
