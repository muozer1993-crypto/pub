// scripts/admin.js as a child process against a temp DATA_DIR, next to a live app
// on the same database (like running it while the server runs).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startApp, login } from './_helpers.js';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'admin.js');
const SECRET = 'cli-test-secret-'.padEnd(48, 'x');
let dir;
let t;

function cli(...args) {
  const env = { ...process.env, DATA_DIR: dir, SECRET, EKSI_VERIFY: 'dev', NODE_ENV: '' };
  delete env.DB_FILE;
  return new Promise((resolve) => {
    execFile(process.execPath, ['--disable-warning=ExperimentalWarning', SCRIPT, ...args], { env, timeout: 30000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

const passwordOf = (r) => {
  const m = /^şifre: (\S+)$/m.exec(r.stdout);
  assert.ok(m, `no password in output:\n${r.stdout}${r.stderr}`);
  return m[1];
};

const sessionsOf = (nick) => t.app.db.get('SELECT COUNT(*) AS c FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.nick = ?', nick).c;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uyumluk-cli-'));
  t = await startApp({ DATA_DIR: dir, SECRET });
});

after(async () => {
  await t.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cli: help, unknown commands and missing arguments', async () => {
  const help = await cli('help');
  assert.equal(help.code, 0);
  assert.match(help.stdout, /reset-password <nick>/);
  const none = await cli();
  assert.equal(none.code, 0);
  const bad = await cli('yokboylekomut');
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /bilinmeyen komut/);
  const missing = await cli('ban');
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /eksik argüman/);
});

test('cli: stats on an empty database', async () => {
  const r = await cli('stats');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /kullanıcı: 0/);
  assert.match(r.stdout, /test: 0/);
  assert.match(r.stdout, /onay bekleyen doğrulama: 0/);
});

test('cli: verify creates an account with a one-time password', async () => {
  const r = await cli('verify', 'cli kisi');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /hesap açıldı: cli kisi/);
  const pw = passwordOf(r);
  assert.ok(pw.length >= 12);
  const u = t.app.db.get("SELECT * FROM users WHERE nick = 'cli kisi'");
  assert.equal(u.verify_method, 'cli');
  assert.ok(u.verified_at);
  assert.ok(t.app.db.get("SELECT 1 FROM audit WHERE action = 'cli_verify'"));

  const c = t.client();
  assert.equal((await login(c, 'cli kisi', pw)).status, 200);
  assert.equal((await login(t.client(), 'cli kisi', 'yanlis-sifre')).status, 401);

  const stats = await cli('stats');
  assert.match(stats.stdout, /kullanıcı: 1 \(doğrulanmış 1/);
  assert.match(stats.stdout, /açık oturum: \d+/); // the app runs on a fake clock, so no exact count

  // bad nicks are refused with exit code 1
  assert.equal((await cli('verify', 'Büyük I')).code, 1);
  assert.equal((await cli('verify', 'a<b')).code, 1);
});

test('cli: ban kills sessions and blocks login, unban lets the user back', async () => {
  const pw = passwordOf(await cli('verify', 'yasakli'));
  const c = t.client();
  assert.equal((await login(c, 'yasakli', pw)).status, 200);
  assert.equal(sessionsOf('yasakli'), 1);
  const quiz = await c.post('/api/quizzes', {});
  assert.equal(quiz.status, 200);

  const ban = await cli('ban', 'yasakli');
  assert.equal(ban.code, 0, ban.stderr);
  assert.match(ban.stdout, /engellendi: yasakli/);
  assert.equal(t.app.db.get("SELECT banned FROM users WHERE nick = 'yasakli'").banned, 1);
  assert.equal(sessionsOf('yasakli'), 0);
  assert.match((await c.get('/panel')).location || '', /\/giris/, 'old session no longer works');
  assert.equal((await login(t.client(), 'yasakli', pw)).status, 403);
  assert.match((await cli('ban', 'yasakli')).stdout, /zaten engelli/);
  assert.equal((await cli('verify', 'yasakli')).code, 1, 'a banned nick cannot be re-verified');
  assert.match((await cli('stats')).stdout, /engelli 1/);

  const unban = await cli('unban', 'yasakli');
  assert.equal(unban.code, 0, unban.stderr);
  assert.match(unban.stdout, /engel kaldırıldı: yasakli/);
  assert.equal((await login(t.client(), 'yasakli', pw)).status, 200);

  assert.equal((await cli('ban', 'hic olmayan')).code, 1);
  assert.match((await cli('unban', 'hic olmayan')).stderr, /böyle bir kullanıcı yok/);
});

test('cli: reset-password prints a new password and kills sessions', async () => {
  const oldPw = passwordOf(await cli('verify', 'unutkan'));
  const c = t.client();
  assert.equal((await login(c, 'unutkan', oldPw)).status, 200);
  assert.equal(sessionsOf('unutkan'), 1);

  const r = await cli('reset-password', 'unutkan');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /kapatılan oturum: 1/);
  const newPw = passwordOf(r);
  assert.notEqual(newPw, oldPw);
  assert.equal(sessionsOf('unutkan'), 0);
  assert.match((await c.get('/panel')).location || '', /\/giris/, 'old session no longer works');
  assert.equal((await login(t.client(), 'unutkan', oldPw)).status, 401);
  assert.equal((await login(t.client(), 'unutkan', newPw)).status, 200);

  assert.equal((await cli('reset-password', 'hic olmayan')).code, 1);
});

test('cli: queue, approve, reject, remove-quiz and delete-user', async () => {
  assert.match((await cli('queue')).stdout, /onay bekleyen doğrulama yok/);
  assert.equal((await cli('approve', 'yok')).code, 1);
  assert.equal((await cli('reject', 'yok')).code, 1);
  assert.equal((await cli('remove-quiz', 'yokyok1')).code, 1);

  const pw = passwordOf(await cli('verify', 'silinecek'));
  const c = t.client();
  assert.equal((await login(c, 'silinecek', pw)).status, 200);
  const q = await c.post('/api/quizzes', {});
  const slug = t.app.db.get('SELECT slug FROM quizzes WHERE id = ?', q.json.id).slug;
  const rm = await cli('remove-quiz', slug);
  assert.equal(rm.code, 0, rm.stderr);
  assert.equal(t.app.db.get('SELECT status FROM quizzes WHERE id = ?', q.json.id).status, 'deleted');

  const del = await cli('delete-user', 'silinecek');
  assert.equal(del.code, 0, del.stderr);
  const u = t.app.db.get('SELECT * FROM users WHERE id = (SELECT owner_id FROM quizzes WHERE id = ?)', q.json.id);
  assert.equal(u.nick, null);
  assert.ok(u.deleted_at);
  assert.equal((await login(t.client(), 'silinecek', pw)).status, 401);
  assert.equal((await cli('delete-user', 'silinecek')).code, 1);
});

test('cli: queued verifications are listed, approved and rejected', async () => {
  const queueOne = async (nick) => {
    const c = t.client();
    await c.page('/kayit');
    assert.equal((await c.post('/api/verify/start', { nick, password: 'sifre12345', adult: true })).status, 200);
    assert.equal((await c.post('/api/verify/queue', { method: 'entry', entry: '123' })).status, 200);
  };
  await queueOne('onayci');
  await queueOne('redci');
  const q = await cli('queue');
  assert.equal(q.code, 0, q.stderr);
  assert.match(q.stdout, /onay bekleyen doğrulama: 2/);
  const ids = Object.fromEntries([...q.stdout.matchAll(/^id:\s+(\S+)\nnick:\s+(\S+)/gm)].map((m) => [m[2], m[1]]));
  assert.ok(ids.onayci && ids.redci, q.stdout);

  const ok = await cli('approve', ids.onayci);
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(ok.stdout, /onaylandı: onayci/);
  assert.equal(t.app.db.get("SELECT verify_method FROM users WHERE nick = 'onayci'").verify_method, 'manual');
  assert.equal((await login(t.client(), 'onayci', 'sifre12345')).status, 200);
  assert.equal((await cli('approve', ids.onayci)).code, 1, 'only once');

  const no = await cli('reject', ids.redci, 'kod', 'yok');
  assert.equal(no.code, 0, no.stderr);
  const v = t.app.db.get('SELECT status, note FROM verifications WHERE id = ?', ids.redci);
  assert.deepEqual({ ...v }, { status: 'rejected', note: 'kod yok' });
  assert.match((await cli('queue')).stdout, /onay bekleyen doğrulama yok/);
});
