// Copy smoke tests: the pages whose microcopy lives in the "copy" workstream
// render, keep the markup hooks the client scripts use, and keep their anchors.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, register, publishQuiz } from './_helpers.js';
import { BANDS, band } from '../shared/vibes.js';
import { errorPage } from '../server/views/pages.js';

let t;
before(async () => {
  t = await startApp();
});
after(() => t.close());

const noInline = (text, label) => {
  assert.doesNotMatch(text, /<script(?![^>]*\b(?:src=|type="application\/json"))[^>]*>/i, `${label}: inline script`);
  assert.doesNotMatch(text, /\sstyle="/i, `${label}: inline style`);
};

test('home: hero, both buttons, trust line and the not-affiliated footer', async () => {
  const c = t.client();
  const r = await c.page('/');
  assert.equal(r.status, 200);
  noInline(r.text, '/');
  assert.match(r.text, /kafa dengini bul/);
  assert.match(r.text, /menemen kavgasını sonra yaparsınız/);
  assert.match(r.text, /href="\/kayit\?next=%2Fpanel%2Fyeni">testimi yazayım</);
  assert.match(r.text, /href="\/kesfet">birinin testini çözeyim</);
  assert.match(r.text, /kim çözdü belli, kaç aldı belli/);
  // the demo card follows the real bands
  const b = band(87);
  assert.match(r.text, new RegExp(`${b.emoji} ${b.label}`));
  // footer: not official, not affiliated, links to the how-page anchors
  assert.match(r.text, /resmi bir parçası değildir/);
  assert.match(r.text, /hiçbir bağı/);
  for (const id of ['hile', 'gizlilik', 'kurallar', 'resmi']) assert.match(r.text, new RegExp(`href="/nasil#${id}"`), id);
});

test('logged-in home sends the creator to the builder', async () => {
  const c = t.client();
  await register(t, c, 'anasayfaci');
  const r = await c.page('/');
  assert.match(r.text, /href="\/panel\/yeni">testimi yazayım</);
  assert.match(r.text, /href="\/kesfet">birinin testini çözeyim</);
});

test('/nasil: every anchor other pages link to exists, the new scoring rules are explained', async () => {
  const c = t.client();
  const how = await c.page('/nasil');
  assert.equal(how.status, 200);
  noInline(how.text, '/nasil');
  const ids = new Set([...how.text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const id of ['sahip', 'puan', 'hile', 'dogrulama', 'gizlilik', 'kurallar', 'resmi']) assert.ok(ids.has(id), `#${id} exists`);
  // links into /nasil from any page point at a real anchor
  for (const url of ['/', '/nasil', '/kesfet', '/giris', '/kayit']) {
    const r = await c.page(url);
    for (const m of r.text.matchAll(/href="\/nasil#([^"]+)"/g)) assert.ok(ids.has(m[1]), `${url} links to #${m[1]}`);
  }
  const text = how.text;
  // scoring
  assert.match(text, /0 ile 1 arasında/);
  assert.match(text, /0 \/ 1 \/ 2 \/ 4 \/ 7 \/ 12/, 'importance weights');
  assert.match(text, /\+7 puan/);
  assert.match(text, /en fazla \+20/);
  assert.match(text, /yumuşak<\/strong> ×0,75/);
  assert.match(text, /normal<\/strong> ×0,5/);
  assert.match(text, /acımasız<\/strong> ×0,2/);
  assert.match(text, /önce altın cevaplar/);
  assert.match(text, /sonra kırmızı çizgiler/);
  assert.match(text, /en kötü cevap sayılır/, 'timeouts');
  assert.match(text, /hazırım/, 'timed questions wait for a tap');
  assert.match(text, /sayılmaz/, 'questions where every answer is the same');
  assert.match(text, /en iyi cevap tam puandır/);
  // verification
  assert.match(text, /önce entry yolu/);
  assert.match(text, /olmazsa biyografi/);
  assert.match(text, /admin onayına gönder/);
  assert.match(text, /ekşi şifreni asla sormayız/);
  // privacy
  assert.match(text, /scrypt/);
  assert.match(text, /hmac/);
  assert.match(text, /noindex/);
  assert.match(text, /href="\/panel#hesap"/);
  // rules
  assert.match(text, /18 yaş ve üstü/);
  assert.match(text, /iletişim bilgisi/);
  assert.match(text, /taciz/);
  assert.match(text, /başkası gibi davranma/);
  assert.match(text, /şikayet/);
  assert.match(text, /adminler/);
  assert.match(text, /resmi bir parçası değildir/);
});

test('login and register keep the hooks the client scripts use', async () => {
  const c = t.client();
  const login = await c.page('/giris');
  assert.equal(login.status, 200);
  noInline(login.text, '/giris');
  for (const hook of ['id="login-form"', 'name="next"', 'name="nick"', 'name="password"', 'class="form-error"']) assert.ok(login.text.includes(hook), hook);
  assert.match(login.text, /href="\/kayit"/);
  assert.match(login.text, /href="\/kayit\?sifre=1"/);

  const reg = await c.page('/kayit');
  assert.equal(reg.status, 200);
  noInline(reg.text, '/kayit');
  assert.ok(reg.text.includes('id="register-app"'));
  assert.match(reg.text, /<script type="application\/json" id="page-data">/);
  assert.match(reg.text, /ekşi şifreni asla sormayız/);
  assert.match(reg.text, /admin onayına gönder/);

  const reset = await c.page('/kayit?sifre=1');
  assert.match(reset.text, /şifremi unuttum/);
});

test('panel: empty states, hooks, then a published quiz with its copy button', async () => {
  const c = t.client();
  await register(t, c, 'bospanel');
  const empty = await c.page('/panel');
  assert.equal(empty.status, 200);
  noInline(empty.text, '/panel');
  assert.match(empty.text, /daha testin yok\. kendini anlatamıyorsan sorularla anlat\./);
  assert.match(empty.text, /henüz kimse çözmedi\. linki bir entry'ye göm, sabret\./);
  assert.match(empty.text, /daha kimsenin testini çözmedin\. hiç mi merak etmedin\?/);
  for (const hook of ['id="hesap"', 'id="pw-form"', 'name="old"', 'name="new"', 'id="delete-account"', 'id="logout"', 'href="/panel/yeni"']) assert.ok(empty.text.includes(hook), hook);
  assert.doesNotMatch(empty.text, /karşılıklı uyumlar/, 'no mutual section without mutuals');

  const quiz = await publishQuiz(c);
  const full = await c.page('/panel');
  assert.match(full.text, new RegExp(`data-copy="${t.base}/t/${quiz.slug}"`));
  assert.match(full.text, new RegExp(`href="/panel/test/${quiz.id}/sonuclar"`));
  assert.doesNotMatch(full.text, /daha testin yok/);
});

test('keşfet: the empty state', async () => {
  const c = t.client();
  const r = await c.page('/kesfet');
  assert.equal(r.status, 200);
  noInline(r.text, '/kesfet');
  assert.match(r.text, /keşfet bomboş\. ya herkes utangaç ya da sen çok erken geldin\./);
  assert.match(r.text, /\(bkz: <a href="\/panel\/yeni">ilk olmak<\/a>\)/);
});

test('error pages: 404 for pages and tests, 429 and 500 copy', async () => {
  const c = t.client();
  const nf = await c.page('/yok-boyle-bir-sayfa');
  assert.equal(nf.status, 404);
  noInline(nf.text, '404');
  assert.match(nf.text, /böyle bir şey yok/);
  assert.match(nf.text, /ya silindi ya hiç var olmadı/);
  assert.match(nf.text, /<meta name="robots" content="noindex, nofollow">/);

  const quiz = await c.page('/t/aaaaaaa');
  assert.equal(quiz.status, 404);
  assert.match(quiz.text, /<h1>böyle bir test yok<\/h1>/);
  assert.match(quiz.text, /ya silindi ya hiç var olmadı\./);

  const ctx = { cfg: t.cfg, user: null, path: '/bir-yer', csrf: '' };
  const slow = String(errorPage(ctx, 429, 'çok hızlı gidiyorsun, biraz bekle'));
  assert.match(slow, /yavaş ol hocam/);
  assert.match(slow, /sunucu da insan/);
  assert.match(slow, /çok hızlı gidiyorsun/, '4xx keep the specific reason');
  const boom = String(errorPage(ctx, 500, 'sunucuda bir şeyler ters gitti, birazdan tekrar dene'));
  assert.match(boom, /bir şeyler patladı/);
  assert.match(boom, /sözlük gibi biz de ara ara çöküyoruz, birazdan tekrar dene/);
  const odd = String(errorPage(ctx, 418, '<b>çaydanlık</b>'));
  assert.match(odd, /&lt;b&gt;çaydanlık&lt;\/b&gt;/, 'messages are escaped');
});

test('bands: same thresholds and api, fresh lowercase copy with a (bkz: ...)', () => {
  assert.deepEqual(
    BANDS.map((b) => b.min),
    [97, 90, 80, 70, 60, 50, 40, 30, 15, 0],
  );
  for (const b of BANDS) {
    for (const k of ['label', 'emoji', 'bkz', 'line']) assert.ok(typeof b[k] === 'string' && b[k].trim(), `${b.min}.${k}`);
    for (const k of ['label', 'bkz', 'line']) assert.equal(b[k], b[k].toLocaleLowerCase('tr'), `${b.min}.${k} is lowercase`);
    assert.doesNotMatch(`${b.label} ${b.line}`, /doğru|yanlış/, 'no right/wrong talk');
    // the share PNG draws these on one line without wrapping: keep them short
    assert.ok(b.line.length <= 40, `${b.min}.line fits the card`);
    assert.ok(b.bkz.length <= 32, `${b.min}.bkz fits the card`);
    assert.ok(b.label.length <= 18, `${b.min}.label fits the card`);
  }
  assert.equal(new Set(BANDS.map((b) => b.label)).size, BANDS.length, 'labels are unique');
  assert.equal(band(100), BANDS[0]);
  assert.equal(band(97), BANDS[0]);
  assert.equal(band(96), BANDS[1]);
  assert.equal(band(50), BANDS[5]);
  assert.equal(band(14), BANDS[BANDS.length - 1]);
  assert.equal(band(-5), BANDS[BANDS.length - 1]);
  assert.equal(band('x'), BANDS[BANDS.length - 1]);
});
