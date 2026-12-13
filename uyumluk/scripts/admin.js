#!/usr/bin/env node
// Admin command line: npm run admin -- <komut> [argümanlar]
//
// Works on the same database as the server (same env: DATA_DIR, DB_FILE,
// SECRET...), without a running server. Safe while the server runs: the
// database is in WAL mode with a busy timeout and every change is one short
// transaction.
//
// Exit codes: 0 ok, 1 the command failed (not found, banned...), 2 bad usage.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../server/config.js';
import { openDb } from '../server/db.js';
import { makeAuth } from '../server/services/auth.js';
import { makeVerify } from '../server/services/verify.js';
import { hashPassword, randomCode, nickKey, normalizeNick, nickVariants, isValidNick } from '../server/security.js';

const USAGE = `kullanım: npm run admin -- <komut> [argümanlar]

komutlar:
  stats                          genel sayılar
  queue                          admin onayı bekleyen doğrulamalar
  approve <doğrulama-id>         bekleyen doğrulamayı onayla
  reject <doğrulama-id> [not]    bekleyen doğrulamayı reddet
  verify <nick>                  hesabı elle aç ya da doğrula, tek seferlik şifre yazar
  reset-password <nick>          yeni şifre yazar, açık oturumları kapatır
  ban <nick>                     hesabı engelle (oturumlar kapanır, testler kapanır)
  unban <nick>                   engeli kaldır
  remove-quiz <slug>             testi kaldır
  delete-user <nick>             hesabı sil (kullanıcının kendi silmesiyle aynı)
  help                           bu yardım`;

class CliError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

const usage = (msg) => new CliError(`${msg}\n\n${USAGE}`, 2);
const CLI_ACTOR = { id: null }; // audit rows from the command line have no actor

function fmtTime(ms) {
  if (!ms) return '-';
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
}

/** A strong, readable one-time password (unambiguous alphabet, 16 chars). */
function newPassword() {
  return randomCode(16);
}

export async function run(argv, { env = process.env, out = (s) => console.log(s) } = {}) {
  const [cmd, ...args] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    out(USAGE);
    return 0;
  }
  const commands = {
    stats: 0,
    queue: 0,
    approve: 1,
    reject: 1,
    verify: 1,
    'reset-password': 1,
    ban: 1,
    unban: 1,
    'remove-quiz': 1,
    'delete-user': 1,
  };
  if (!(cmd in commands)) throw usage(`bilinmeyen komut: ${cmd}`);
  if (args.length < commands[cmd] || !args.slice(0, commands[cmd]).every((a) => String(a).trim())) throw usage(`eksik argüman: ${cmd}`);

  const cfg = loadConfig(env, { log: () => {} });
  const db = openDb(cfg.dbFile);
  try {
    const auth = makeAuth({ cfg, db });
    const verify = makeVerify({ cfg, db, auth });
    const audit = (action, detail) => db.run('INSERT INTO audit(at, actor_id, action, detail) VALUES (?,?,?,?)', cfg.now(), null, action, `cli: ${detail}`);

    // A multi-word nick may come as several arguments: "ban ali veli" = "ali veli"
    const nickArg = () => args.join(' ').trim();
    const findUser = (raw, { allowDeleted = false } = {}) => {
      let u = null;
      for (const n of nickVariants(raw)) if ((u = auth.userByNick(n))) break;
      if (!u || (!allowDeleted && u.deleted_at)) throw new CliError(`böyle bir kullanıcı yok: ${normalizeNick(raw)}`);
      return u;
    };

    switch (cmd) {
      case 'stats': {
        const ts = cfg.now();
        const s = db.get(
          `SELECT (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) AS users,
                  (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND verified_at IS NOT NULL) AS verified,
                  (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND banned = 1) AS banned,
                  (SELECT COUNT(*) FROM users WHERE deleted_at IS NOT NULL) AS deleted,
                  (SELECT COUNT(*) FROM quizzes WHERE status != 'deleted') AS quizzes,
                  (SELECT COUNT(*) FROM quizzes WHERE status = 'open') AS open,
                  (SELECT COUNT(*) FROM quizzes WHERE status = 'closed') AS closed,
                  (SELECT COUNT(*) FROM quizzes WHERE status = 'draft') AS drafts,
                  (SELECT COUNT(*) FROM attempts WHERE status = 'done' AND percent IS NOT NULL) AS solves,
                  (SELECT COUNT(*) FROM attempts WHERE status = 'active') AS active,
                  (SELECT COUNT(*) FROM verifications WHERE status = 'queued') AS queued,
                  (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS sessions`,
          ts,
        );
        out(`kullanıcı: ${s.users} (doğrulanmış ${s.verified}, engelli ${s.banned}, silinmiş ${s.deleted})`);
        out(`test: ${s.quizzes} (açık ${s.open}, kapalı ${s.closed}, taslak ${s.drafts})`);
        out(`çözüm: ${s.solves} (devam eden ${s.active})`);
        out(`onay bekleyen doğrulama: ${s.queued}`);
        out(`açık oturum: ${s.sessions}`);
        return 0;
      }

      case 'queue': {
        const rows = verify.listQueued();
        if (!rows.length) {
          out('onay bekleyen doğrulama yok');
          return 0;
        }
        out(`onay bekleyen doğrulama: ${rows.length}`);
        for (const r of rows) {
          out('');
          out(`id:     ${r.id}`);
          out(`nick:   ${r.nick} (${r.purpose === 'reset' ? 'şifre sıfırlama' : 'kayıt'})`);
          out(`kod:    ${r.code}`);
          out(`yöntem: ${r.method === 'bio' ? 'biyografi' : 'entry'} ${r.evidence || ''}`.trimEnd());
          out(`tarih:  ${fmtTime(r.created_at)}`);
        }
        return 0;
      }

      case 'approve': {
        const v = db.get("SELECT nick FROM verifications WHERE id = ? AND status = 'queued'", args[0]);
        if (!v) throw new CliError(`bekleyen doğrulama yok: ${args[0]}`);
        verify.approve(args[0], CLI_ACTOR);
        out(`onaylandı: ${v.nick} artık kendi şifresiyle girebilir`);
        return 0;
      }

      case 'reject': {
        const v = db.get("SELECT nick FROM verifications WHERE id = ? AND status = 'queued'", args[0]);
        if (!v) throw new CliError(`bekleyen doğrulama yok: ${args[0]}`);
        verify.reject(args[0], CLI_ACTOR, args.slice(1).join(' '));
        out(`reddedildi: ${v.nick}`);
        return 0;
      }

      case 'verify': {
        const raw = nickArg();
        if (!isValidNick(raw)) throw new CliError(`bu bir ekşi nicki gibi durmuyor: ${raw}`);
        if (/I/.test(raw)) throw new CliError('nicki ekşi\'deki gibi küçük harfle yaz (büyük "I" ı mı i mi anlaşılmıyor)');
        const nick = normalizeNick(raw);
        const key = nickKey(cfg.secret, nick);
        const before = db.get('SELECT banned, deleted_at FROM users WHERE nick_key = ?', key);
        if (before && before.banned) throw new CliError(`bu nick engellenmiş, önce: npm run admin -- unban ${nick}`);
        const password = newPassword();
        // same path as a successful ekşi check: create or take over the account, close other verifications
        verify.finalize({ id: '', nick, nick_key: key, pass_hash: await hashPassword(password) }, 'cli');
        audit('cli_verify', nick);
        out(before && !before.deleted_at ? `doğrulandı: ${nick} (mevcut hesap, eski oturumlar kapandı)` : `hesap açıldı: ${nick}`);
        out(`şifre: ${password}`);
        out('bu şifre bir daha gösterilmeyecek; kullanıcıya güvenli bir yoldan ilet, girince değiştirsin.');
        return 0;
      }

      case 'reset-password': {
        const u = findUser(nickArg());
        const password = newPassword();
        const h = await hashPassword(password);
        const killed = db.tx(() => {
          db.run('UPDATE users SET pass_hash = ? WHERE id = ?', h, u.id);
          const r = db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
          audit('cli_reset_password', u.nick);
          return Number(r.changes);
        });
        out(`yeni şifre: ${u.nick}`);
        out(`şifre: ${password}`);
        out(`kapatılan oturum: ${killed}`);
        if (u.banned) out('not: bu hesap engelli, giriş yapamaz.');
        return 0;
      }

      case 'ban':
      case 'unban': {
        const u = findUser(nickArg());
        const banned = cmd === 'ban';
        if (!!u.banned === banned) {
          out(banned ? `zaten engelli: ${u.nick}` : `zaten engelli değil: ${u.nick}`);
          return 0;
        }
        db.tx(() => {
          // same effect as the admin panel's ban button
          db.run('UPDATE users SET banned = ? WHERE id = ?', banned ? 1 : 0, u.id);
          if (banned) {
            db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
            db.run("UPDATE quizzes SET listed = 0, status = CASE WHEN status = 'open' THEN 'closed' ELSE status END WHERE owner_id = ?", u.id);
          }
          audit(banned ? 'ban' : 'unban', String(u.id));
        });
        out(banned ? `engellendi: ${u.nick} (oturumları kapandı, açık testleri kapatıldı)` : `engel kaldırıldı: ${u.nick} (kapanan testleri kendisi açabilir)`);
        return 0;
      }

      case 'remove-quiz': {
        const slug = String(args[0]).trim().toLowerCase();
        const q = db.get('SELECT q.id, q.slug, q.title, q.status, u.nick AS owner_nick FROM quizzes q JOIN users u ON u.id = q.owner_id WHERE q.slug = ?', slug);
        if (!q || q.status === 'deleted') throw new CliError(`böyle bir test yok: ${slug}`);
        db.tx(() => {
          db.run("UPDATE quizzes SET status = 'deleted', listed = 0 WHERE id = ?", q.id);
          audit('remove_quiz', String(q.id));
        });
        out(`test kaldırıldı: ${q.slug} "${q.title || 'başlıksız'}" (sahibi: ${q.owner_nick || 'silinmiş hesap'})`);
        return 0;
      }

      case 'delete-user': {
        const u = findUser(nickArg());
        auth.deleteAccount(u);
        audit('delete_user', String(u.id));
        out(`hesap silindi: ${u.nick} (testleri ve cevapları silindi; bu nick aynı testleri bir daha çözemez)`);
        return 0;
      }
    }
    return 0;
  } finally {
    db.close();
  }
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
if (isMain) {
  run(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      if (e instanceof CliError) {
        console.error(e.message);
        process.exit(e.code);
      }
      // service errors (HttpError) carry a user-facing Turkish message
      if (e && typeof e.status === 'number') {
        console.error(`hata: ${e.message}`);
        process.exit(1);
      }
      // e.g. a bad configuration (NODE_ENV=production with EKSI_VERIFY=dev); DEBUG=1 shows the stack
      console.error(`hata: ${e && e.message ? e.message : e}`);
      if (process.env.DEBUG && e && e.stack) console.error(e.stack);
      process.exit(1);
    },
  );
}
