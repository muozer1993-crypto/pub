// Proving ownership of an ekşi nick (registration and password reset share it).
//
// 1. start: user picks nick + password, gets a one-time code (bound to their browser)
// 2. they put the code in one of their entries (or their ekşi biography)
// 3. check: we fetch the public page and look for the code in their own content
//    (EKSI_VERIFY=manual or when ekşi is unreachable: queue for an admin instead)
// 4. success: the account is created, or taken over by the proven owner. The
//    account is keyed by the nick exactly as ekşi prints it, not as typed.

import { HttpError } from '../http.js';
import { hashPassword, randomCode, token, nickKey, normalizeNick, isValidNick, hasForeignLetters } from '../security.js';
import { checkPassword } from './auth.js';
import { makeEksiClient, profileUrl, parseEntryRef, failMessage } from '../eksi.js';

export const VERIFY_COOKIE = 'uy_vf';
const TTL_MS = 60 * 60 * 1000;
const MAX_CHECKS = 12;
const CHECK_GAP_MS = 4000;
const MAX_OPEN = 5;

// a failed check whose cause may be on our side (ekşi unreachable, page layout
// changed, bio markup unknown): only then may it go to the admin queue
const OURS = new Set(['unreachable', 'layout', 'busy']);
const isOurs = (reason, method) => OURS.has(reason) || (method === 'bio' && reason === 'no_code');

/** verifications.note of an open row holds the last check as "<reason>:<method>". */
export function lastCheck(v) {
  const m = /^([a-z_]+):(entry|bio)$/.exec(String((v && v.note) || ''));
  return m ? { reason: m[1], method: m[2] } : null;
}

const NICK_FORMAT = 'bu bir ekşi nick\'i gibi durmuyor (harf, rakam, boşluk ve . _ \' - olabilir; en fazla 60 karakter)';
const NICK_FOREIGN = 'nick\'inde ekşi\'nin kullanmadığı bir harf var (kiril ya da tam genişlikli harf gibi). nick\'ini ekşi\'de göründüğü gibi, latin harflerle yaz.';

export function makeVerify({ cfg, db, auth }) {
  const now = () => cfg.now();
  const eksi = makeEksiClient(cfg);

  rekeyNicks();

  async function start({ nick, password, adult }) {
    if (!isValidNick(nick)) throw new HttpError(400, hasForeignLetters(nick) ? NICK_FOREIGN : NICK_FORMAT);
    if (/I/.test(String(nick))) throw new HttpError(400, 'nick\'ini ekşi\'deki gibi küçük harfle yaz (büyük "I" ı mı, i mi, anlaşılmıyor)');
    checkPassword(password);
    if (adult !== true) throw new HttpError(400, '18 yaşını doldurduğunu onaylaman lazım');
    const n = normalizeNick(nick);
    const key = nickKey(cfg.secret, n);
    const existing = db.get('SELECT banned FROM users WHERE nick_key = ?', key);
    if (existing && existing.banned) throw new HttpError(403, 'bu nick engellenmiş');
    // a stranger's open verifications must not lock the real owner out: instead of
    // refusing, the oldest open ones for this nick expire (the per-IP limits still apply)
    const open = db.all("SELECT id FROM verifications WHERE nick_key = ? AND status = 'open' AND expires_at > ? ORDER BY created_at, rowid", key, now());
    for (const o of open.slice(0, Math.max(0, open.length - (MAX_OPEN - 1)))) {
      db.run("UPDATE verifications SET expires_at = ? WHERE id = ? AND status = 'open'", now(), o.id);
    }
    const id = token(24);
    const code = `uyumluk-${randomCode(6)}`;
    const ts = now();
    db.run(
      "INSERT INTO verifications(id, nick_key, nick, typed_nick, code, pass_hash, purpose, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,'open',?,?)",
      id,
      key,
      n,
      String(nick).normalize('NFC').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim(),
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
      nick: v.typed_nick || v.nick, // as typed; the account itself always gets the canonical v.nick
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
    // always the canonical form: the stored nick and its key can never disagree
    const nick = normalizeNick(proven || v.nick);
    const key = nickKey(cfg.secret, nick);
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
    if (v.last_check_at && now() - v.last_check_at < CHECK_GAP_MS) throw new HttpError(429, 'biraz yavaş ol, birkaç saniye sonra tekrar dene');
    db.run('UPDATE verifications SET checks = checks + 1, last_check_at = ? WHERE id = ?', now(), v.id);

    if (cfg.verify === 'dev') return { ok: true, userId: finalize(v, 'dev') };

    const r = await eksi.verifyOwnership({ nick: v.nick, code: v.code, method, entryRef });
    db.run('UPDATE verifications SET note = ? WHERE id = ?', `${r.ok ? 'ok' : r.reason}:${method}`, v.id);
    if (r.ok) {
      const fresh = get(id);
      if (!fresh || fresh.status !== 'open') throw new HttpError(409, 'bu doğrulama kapandı');
      return { ok: true, userId: finalize(fresh, method, r.nick, r.evidence) };
    }
    // our side might be the problem (ekşi unreachable, page layout changed, bio markup unknown): let a human look
    return { ok: false, reason: r.reason, message: failMessage(r.reason, method), canQueue: cfg.manualFallback && isOurs(r.reason, method) };
  }

  function queue(id, { method, entryRef }) {
    const v = requireOpen(id);
    if (cfg.verify !== 'manual' && !cfg.manualFallback) throw new HttpError(403, 'admin onayı kapalı');
    if (!cfg.eksiMethods.includes(method)) throw new HttpError(400, 'yöntem seç');
    if (method === 'entry' && !parseEntryRef(entryRef, cfg.eksiBaseUrls)) throw new HttpError(400, failMessage('bad_entry'));
    if (cfg.verify === 'auto') {
      // the server enforces what canQueue promised: only checks that failed on our side
      const last = lastCheck(v);
      if (!last || !isOurs(last.reason, last.method) || (last.reason === 'no_code' && method !== 'bio')) {
        throw new HttpError(403, 'admin onayına ancak sorun bizdeyse gönderebilirsin (ekşi\'ye ulaşamadıysak ya da sayfa beklediğimiz gibi gelmediyse). önce kontrol et; entry ya da kod yanlışsa düzeltip tekrar dene.');
      }
    }
    const evidence = method === 'entry' ? `${cfg.eksiBaseUrls[0]}/entry/${parseEntryRef(entryRef, cfg.eksiBaseUrls)}` : profileUrl(cfg.eksiBaseUrls[0], v.nick);
    db.run("UPDATE verifications SET status = 'queued', method = ?, evidence = ?, expires_at = ? WHERE id = ?", method === 'entry' ? 'entry' : 'bio', evidence, now() + 14 * 864e5, v.id);
    return { queued: true };
  }

  function listQueued() {
    return db
      .all("SELECT id, nick, code, method, evidence, purpose, note, created_at FROM verifications WHERE status = 'queued' ORDER BY created_at LIMIT 200")
      .map((v) => ({ ...v, lastReason: lastCheck(v) ? lastCheck(v).reason : null }));
  }

  /**
   * The admin types (or confirms) the author nick shown on the evidence page; the
   * account is keyed by that canonical nick. It has to be the nick being verified:
   * an entry by somebody else is a reject, never someone else's account.
   */
  function approve(id, admin, authorNick) {
    const v = db.get("SELECT * FROM verifications WHERE id = ? AND status = 'queued'", id);
    if (!v) throw new HttpError(404, 'bekleyen doğrulama yok');
    const typed = authorNick == null || String(authorNick).trim() === '' ? v.nick : String(authorNick);
    if (!isValidNick(typed)) throw new HttpError(400, hasForeignLetters(typed) ? NICK_FOREIGN : 'kanıt sayfasındaki yazar nick\'ini ekşi\'de göründüğü gibi yaz');
    if (normalizeNick(typed) !== normalizeNick(v.nick)) throw new HttpError(400, 'kanıttaki yazar bu doğrulamanın nicki değil: onaylama, reddet');
    const userId = finalize(v, 'manual', typed);
    // no plain nicks in the audit log (they would outlive a deleted account)
    db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', now(), admin.id, 'approve_verification', `user:${userId}`);
    return userId;
  }

  function reject(id, admin, note) {
    const r = db.run("UPDATE verifications SET status = 'rejected', note = ? WHERE id = ? AND status = 'queued'", String(note || '').slice(0, 200), id);
    if (!r.changes) throw new HttpError(404, 'bekleyen doğrulama yok');
    db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', now(), admin.id, 'reject_verification', id);
  }

  /**
   * Migration 3: users and verifications move to the canonical nick key. It needs
   * the HMAC secret, so it runs here once (meta nick_rekey = pending -> done).
   * When two accounts collapse to one key the older keeps it and the newer gets a
   * suffixed key (still unique, no longer reachable by nick); nothing is deleted.
   */
  function rekeyNicks() {
    const flag = db.get("SELECT value FROM meta WHERE key = 'nick_rekey'");
    if (!flag || flag.value !== 'pending') return;
    db.tx(() => {
      const ts = now();
      const users = db.all(
        "SELECT u.id, u.nick_key, u.nick, COALESCE(u.nick, (SELECT v.nick FROM verifications v WHERE v.nick_key = u.nick_key AND v.nick != '' ORDER BY v.created_at LIMIT 1)) AS known FROM users u ORDER BY u.created_at, u.id",
      );
      const owner = new Map(); // final key -> user id
      const plan = [];
      for (const u of users) {
        const canon = u.known ? normalizeNick(u.known) : null;
        let key = canon ? nickKey(cfg.secret, canon) : u.nick_key;
        if (owner.has(key)) {
          db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', ts, null, 'rekey_collision', JSON.stringify({ kept: owner.get(key), renamed: u.id }));
          key = `${key}:dup:${u.id}`;
          plan.push({ id: u.id, key, nick: u.nick });
        } else {
          plan.push({ id: u.id, key, nick: u.nick == null ? null : canon });
        }
        owner.set(key, u.id);
      }
      // move every key out of the way first so the UNIQUE index holds while keys swap
      db.run("UPDATE users SET nick_key = 'rekey:' || id");
      for (const p of plan) db.run('UPDATE users SET nick_key = ?, nick = ? WHERE id = ?', p.key, p.nick, p.id);
      for (const v of db.all("SELECT id, nick FROM verifications WHERE nick != ''")) {
        const canon = normalizeNick(v.nick);
        db.run('UPDATE verifications SET nick = ?, nick_key = ? WHERE id = ?', canon, nickKey(cfg.secret, canon), v.id);
      }
      for (const b of db.all('SELECT owner_id, nick_key, nick FROM quiz_blocks WHERE nick IS NOT NULL')) {
        const canon = normalizeNick(b.nick);
        db.run('UPDATE OR IGNORE quiz_blocks SET nick_key = ?, nick = ? WHERE owner_id = ? AND nick_key = ?', nickKey(cfg.secret, canon), canon, b.owner_id, b.nick_key);
      }
      db.run("UPDATE meta SET value = 'done' WHERE key = 'nick_rekey'");
    });
  }

  return { start, get, describe, check, queue, listQueued, approve, reject, finalize, rekeyNicks, auth };
}
