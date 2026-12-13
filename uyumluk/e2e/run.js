// End-to-end run in a real browser: npm run e2e
//
// Starts a fresh server (random free port, temp DATA_DIR, EKSI_VERIFY=dev),
// registers two users through the UI, builds and publishes a quiz, solves it
// as the other user, then checks the result, the one-attempt rule and the
// owner's pages. Fails on any console error, page error or HTTP status >= 500.
// Screenshots (deviceScaleFactor 2) go to e2e/shots/.
//
// Needs Playwright with Chromium (not a dependency of the app).

import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'e2e', 'shots');
const require = createRequire(import.meta.url);

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('playwright bulunamadı: bu komut için playwright ve chromium kurulu olmalı');
  process.exit(2);
}

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 };
const PASSWORD = 'e2e-sifre-12345';
const problems = [];
const log = (...a) => console.log('·', ...a);

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function startServer() {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uyumluk-e2e-'));
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', PUBLIC_URL: base, DATA_DIR: dataDir, EKSI_VERIFY: 'dev', NODE_ENV: '' };
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const stop = () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`sunucu açılmadı:\n${output}`);
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) return { base, stop, output: () => output };
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  stop();
  throw new Error(`sunucu zamanında açılmadı:\n${output}`);
}

function watch(page, who) {
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${who} console: ${m.text()} (${page.url()})`);
  });
  page.on('pageerror', (e) => problems.push(`${who} pageerror: ${e.message} (${page.url()})`));
  page.on('response', (r) => {
    if (r.status() >= 500) problems.push(`${who} http ${r.status()}: ${r.request().method()} ${r.url()}`);
  });
  return page;
}

async function shot(page, name) {
  await page.waitForTimeout(250); // let transitions settle
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  log('ekran görüntüsü', `${name}.png`);
}

function check(cond, msg) {
  if (!cond) throw new Error(`kontrol başarısız: ${msg}`);
}

async function register(page, base, nick) {
  await page.goto(`${base}/kayit`);
  await page.fill('input[name="nick"]', nick);
  await page.fill('input[name="password"]', PASSWORD);
  await page.check('input[name="adult"]');
  await page.click('form button[type="submit"]');
  const entry = page.getByPlaceholder('https://eksisozluk.com/entry/123456');
  await entry.waitFor();
  await entry.fill('https://eksisozluk.com/entry/123');
  await page.getByRole('button', { name: /kontrol et/ }).click();
  await page.waitForURL(/\/panel/);
  log('kayıt tamam:', nick);
}

/**
 * Answer questions inside `rootSel` until `isDone()` says so. Works for every
 * question type without knowing the quiz: first option, nudged slider, a number
 * in range, one rank swap, some text. Presses a "hazır" button when a timed
 * question asks for one first (optional step).
 */
async function solveAll(page, rootSel, isDone, label) {
  const root = page.locator(rootSel);
  let answered = 0;
  for (let step = 0; step < 400; step++) {
    if (await isDone()) return answered;
    if (await root.locator('.pcard-msg').count()) throw new Error(`${label}: oyuncu hata gösterdi: ${await root.locator('.pcard-msg').innerText()}`);
    const readyBtn = root.locator('button:visible').filter({ hasText: /^\s*hazır/i });
    if (await readyBtn.count()) {
      await readyBtn.first().click().catch(() => {});
      await page.waitForTimeout(100);
      continue;
    }
    const lock = root.locator('.pq-lock');
    if (!(await lock.count())) {
      await page.waitForTimeout(100);
      continue;
    }
    const before = await root.locator('.pq-count').first().textContent().catch(() => null);
    try {
      await answerOne(page, root);
      if (await lock.isEnabled({ timeout: 1000 }).catch(() => false)) await lock.click({ timeout: 2000 });
      else if (await root.locator('.pq-actions .btn-ghost').count()) await root.locator('.pq-actions .btn-ghost').first().click({ timeout: 2000 }); // "bilmiyorum"
    } catch (e) {
      if (await isDone()) return answered;
      // the question may have moved on by itself (timer ran out); look again
      if (!/detached|not attached|Target closed|context was destroyed|Timeout/i.test(String(e.message))) throw e;
    }
    answered++;
    await page
      .waitForFunction(
        ([sel, prev]) => {
          const r = document.querySelector(sel);
          if (!r) return true;
          const c = r.querySelector('.pq-count');
          return !c || c.textContent !== prev || !r.querySelector('.pq-lock');
        },
        [rootSel, before],
        { timeout: 15000 },
      )
      .catch(() => {});
  }
  throw new Error(`${label}: sorular bitmedi`);
}

async function answerOne(page, root) {
  const card = root.locator('.pcard').first();
  const multi = card.locator('.opts-multi .opt-chip');
  if (await multi.count()) return multi.first().click();
  const single = card.locator('.opts .opt');
  if (await single.count()) return single.first().click();
  const range = card.locator('input[type="range"]');
  if (await range.count()) {
    await range.first().focus();
    const atMax = await range.first().evaluate((el) => Number(el.value) >= Number(el.max));
    await page.keyboard.press(atMax ? 'ArrowLeft' : 'ArrowRight');
    return;
  }
  const num = card.locator('.num-input');
  if (await num.count()) {
    const ph = (await num.first().getAttribute('placeholder')) || '';
    const m = ph.match(/-?\d+(?:[.,]\d+)?/);
    return num.first().fill(m ? m[0] : '1');
  }
  const rank = card.locator('.rank-item');
  if (await rank.count()) {
    const down = card.locator('button[aria-label="aşağı"]:not([disabled])');
    if (await down.count()) return down.first().click();
    return;
  }
  const text = card.locator('.text-input');
  if (await text.count()) return text.first().fill('bilmem ki');
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startServer();
  const { base } = server;
  log('sunucu:', base);
  let browser;
  try {
    browser = await chromium.launch();
    const ownerCtx = await browser.newContext(PHONE);
    const solverCtx = await browser.newContext(PHONE);
    const owner = watch(await ownerCtx.newPage(), 'sahip');
    const solver = watch(await solverCtx.newPage(), 'çözen');

    // 1. two users register through the UI
    await owner.goto(`${base}/`);
    await shot(owner, '01-ana-sayfa');
    await register(owner, base, 'e2e sahip');
    await register(solver, base, 'e2e cozen');

    // 2. quiz from the starter pack, plus questions from the bank
    await owner.goto(`${base}/panel/yeni`);
    await shot(owner, '02-yeni-test');
    await owner.click('[data-new="starter"]');
    await owner.waitForURL(/\/panel\/test\/\d+/);
    const quizId = owner.url().match(/\/panel\/test\/(\d+)/)[1];
    await owner.locator('.add-bank').first().click();
    const bank = owner.locator('.modal');
    await bank.waitFor();
    const addBtns = bank.locator('button.btn-sm:not([disabled])').filter({ hasText: /^ekle$/ });
    await addBtns.first().waitFor();
    const before = await addBtns.count();
    await addBtns.first().click();
    await owner.waitForTimeout(150);
    await bank.locator('button.btn-sm:not([disabled])').filter({ hasText: /^ekle$/ }).first().click();
    await owner.waitForTimeout(150);
    check((await bank.locator('button.btn-sm:not([disabled])').filter({ hasText: /^ekle$/ }).count()) <= before - 2, 'bankadan iki soru eklendi');
    await shot(owner, '03-hazir-sorular');
    await bank.locator('.icon-btn[aria-label="kapat"]').click();
    await owner.waitForTimeout(800); // autosave
    await shot(owner, '04-duzenleyici');

    // preview: the same player, scored locally
    await owner.getByRole('button', { name: 'önizle' }).first().click();
    await owner.locator('.preview-player').waitFor();
    const n = await solveAll(owner, '.preview-player', async () => (await owner.locator('.preview-result').count()) > 0, 'önizleme');
    await owner.locator('.preview-result').waitFor();
    log('önizleme tamam:', n, 'soru');
    await shot(owner, '05-onizleme-sonuc');
    await owner.locator('.modal .icon-btn[aria-label="kapat"]').click();

    // publish
    await owner.locator('.btn-publish').first().click();
    const share = owner.locator('.modal .linkbox input');
    await share.waitFor({ timeout: 10000 });
    const link = await share.inputValue();
    const slug = link.match(/\/t\/([a-z0-9]+)/)[1];
    log('yayında:', link);
    await shot(owner, '06-yayinda');
    await owner.locator('.modal .icon-btn[aria-label="kapat"]').click();

    // 3. the other user solves it through the UI
    await solver.goto(`${base}/t/${slug}`);
    await shot(solver, '07-test-sayfasi');
    await solver.click('#start');
    await solver.waitForURL(/\/t\/[a-z0-9]+\/coz/);
    await solver.locator('#player .pcard').first().waitFor();
    await shot(solver, '08-soru');
    const solved = await solveAll(solver, '#player', async () => /\/s\/[^/]+$/.test(solver.url()), 'çözüm');
    await solver.waitForURL(/\/s\/[^/]+$/, { timeout: 20000 });
    await solver.waitForLoadState('networkidle');
    log('çözüm tamam:', solved, 'soru');

    // 4. result page and the one-attempt rule
    const resultText = await solver.locator('main').innerText();
    check(/%\s?\d+|\d+\s?%/.test(resultText), 'sonuç sayfasında yüzde var');
    await shot(solver, '09-sonuc');
    await solver.goto(`${base}/t/${slug}`);
    check((await solver.locator('#start').count()) === 0, 'ikinci kez başlat butonu yok');
    check(/tek hak/.test(await solver.locator('main').innerText()), 'tek hak notu görünüyor');
    await shot(solver, '10-tek-hak');
    const again = await solver.goto(`${base}/t/${slug}/coz`);
    check(again.status() < 500, 'çözüm sayfası tekrar açılınca hata yok');
    check(!(await solver.locator('#player .pq-lock').count()), 'ikinci denemede soru gelmiyor');

    // 5. owner's panel and results
    await owner.goto(`${base}/panel`);
    check(/e2e|test/i.test(await owner.locator('main').innerText()), 'panel açıldı');
    await shot(owner, '11-panel');
    await owner.goto(`${base}/panel/test/${quizId}/sonuclar`);
    check(/e2e cozen/.test(await owner.locator('main').innerText()), 'sonuçlarda çözen görünüyor');
    await shot(owner, '12-sonuclar');
    const detail = owner.locator('a[href^="/panel/sonuc/"]').first();
    if (await detail.count()) {
      await detail.click();
      await owner.waitForURL(/\/panel\/sonuc\/\d+/);
      await shot(owner, '13-sonuc-detay');
    }

    // one desktop page
    const deskCtx = await browser.newContext(DESKTOP);
    await deskCtx.addCookies(await ownerCtx.cookies());
    const desk = watch(await deskCtx.newPage(), 'masaüstü');
    await desk.goto(`${base}/panel/test/${quizId}/sonuclar`);
    await shot(desk, '14-masaustu-sonuclar');
    await desk.goto(`${base}/panel/test/${quizId}`);
    await desk.locator('.btn-publish').first().waitFor();
    await shot(desk, '15-masaustu-duzenleyici');
    await deskCtx.close();
    await ownerCtx.close();
    await solverCtx.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.stop();
  }
  if (problems.length) throw new Error(`tarayıcıda sorun var:\n  ${problems.join('\n  ')}`);
}

main().then(
  () => {
    console.log(`e2e tamam. ekran görüntüleri: ${path.relative(process.cwd(), SHOTS) || SHOTS}`);
    process.exit(0);
  },
  (e) => {
    console.error(`e2e başarısız: ${e && e.stack ? e.stack : e}`);
    if (problems.length) console.error(`tarayıcı sorunları:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  },
);
