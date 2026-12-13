// Solve-side fixes: /kesfet paging, the panel's capped solved list, the share card's text
// fitting helpers and the player's Enter rule (pure helpers, run without a browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register as registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { startApp, register, publishQuiz, sampleQuiz } from './_helpers.js';

const ROOT = pathToFileURL(path.resolve(import.meta.dirname, '..') + path.sep).href;
// the browser modules import '/shared/…' (a URL path); map it onto the repo for node
registerHooks(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ${JSON.stringify(ROOT)}).href, context);
      return next(specifier, context);
    }`)}`,
);

const cards = (text) => (text.match(/class="card qcard"/g) || []).length;

test('/kesfet pages by 30 with a "daha eski testler" link, none on the last page', async (t) => {
  const env = await startApp();
  t.after(() => env.close());
  // a user may have at most 12 quizzes, so three owners take turns
  const owners = [];
  for (const nick of ['vitrinci', 'vitrinci2', 'vitrinci3']) {
    const o = env.client();
    await register(env, o, nick);
    owners.push(o);
  }
  const c = owners[0];
  for (let i = 1; i <= 32; i++) {
    env.tick(1000);
    await publishQuiz(owners[i % 3], { ...sampleQuiz({ settings: { listed: true } }), title: `vitrin testi no ${i}` });
  }

  const p1 = await c.get('/kesfet');
  assert.equal(p1.status, 200);
  assert.equal(cards(p1.text), 30);
  assert.ok(p1.text.indexOf('vitrin testi no 32') < p1.text.indexOf('vitrin testi no 31'), 'newest first');
  assert.ok(!p1.text.includes('vitrin testi no 2<'), 'the oldest two are on page 2');
  assert.match(p1.text, /href="\/kesfet\?sayfa=2"[^>]*>daha eski testler/);
  assert.ok(!p1.text.includes('daha yeni testler'));

  const p2 = await c.get('/kesfet?sayfa=2');
  assert.equal(p2.status, 200);
  assert.equal(cards(p2.text), 2);
  assert.ok(p2.text.includes('vitrin testi no 1<') && p2.text.includes('vitrin testi no 2<'));
  assert.ok(!p2.text.includes('daha eski testler'), 'no next link on the last page');
  assert.match(p2.text, /href="\/kesfet"[^>]*>← daha yeni testler/);
  assert.ok(p2.text.includes('keşfet · sayfa 2'));

  const p3 = await c.get('/kesfet?sayfa=3');
  assert.equal(p3.status, 200);
  assert.equal(cards(p3.text), 0);
  assert.ok(p3.text.includes('burada test kalmamış'));
  assert.ok(!p3.text.includes('daha eski testler'));

  // junk page numbers fall back to the first page
  for (const q of ['abc', '0', '-1', '1e3', '9999999', '2%20']) {
    const r = await c.get(`/kesfet?sayfa=${q}`);
    assert.equal(r.status, 200, q);
    assert.equal(cards(r.text), 30, q);
  }

  // the service itself: limit + offset
  assert.equal(env.app.quizzes.listed(5, 30).length, 2);
  assert.equal(env.app.quizzes.listed(5, 0).length, 5);
  assert.equal(env.app.quizzes.listed(5, 0)[0].title, 'vitrin testi no 32');
  assert.equal(env.app.quizzes.listed(5, 31)[0].title, 'vitrin testi no 1');
});

test('/kesfet with only a few quizzes has no pager at all', async (t) => {
  const env = await startApp();
  t.after(() => env.close());
  const c = env.client();
  await register(env, c, 'tekcitest');
  await publishQuiz(c, { ...sampleQuiz({ settings: { listed: true } }), title: 'yalnız test' });
  const r = await c.get('/kesfet');
  assert.equal(cards(r.text), 1);
  assert.ok(!r.text.includes('class="pager"'));
});

test('the panel says when the solved list is cut at 100', async (t) => {
  const env = await startApp();
  t.after(() => env.close());
  const c = env.client();
  await register(env, c, 'cokcozen');
  const few = await c.get('/panel');
  assert.equal(few.status, 200);
  assert.ok(!few.text.includes('solved-cut'));

  const real = env.app.attempts.listForSolver;
  t.after(() => {
    env.app.attempts.listForSolver = real;
  });
  const now = env.clock.t;
  env.app.attempts.listForSolver = () =>
    Array.from({ length: 100 }, (_, i) => ({ id: i + 1, status: 'done', percent: 50, code: `kod${i}`, finished_at: now - i * 1000, started_at: now - i * 1000 - 5000, slug: `slug${i}`, title: `test ${i}`, quiz_status: 'open', owner_id: 10_000 + i, owner_nick: `sahip${i}` }));
  const many = await c.get('/panel');
  assert.equal(many.status, 200);
  assert.ok(many.text.includes('son 100 çözümün görünüyor'), 'the cut is said out loud');
});

// ---------------------------------------------------------------- share card text

// a fake 2d context: every character is 0.6 em wide, the size comes from ctx.font
function fakeCtx() {
  return {
    font: '10px sans-serif',
    measureText(t) {
      const size = Number(/(\d+)px/.exec(this.font)[1]);
      return { width: Array.from(String(t)).length * size * 0.6 };
    },
  };
}
const sizeOf = (ctx) => Number(/(\d+)px/.exec(ctx.font)[1]);
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test('fitText leaves the font at the size it settled on and ellipsizes below the minimum', async () => {
  const { fitText, fitSize } = await import('../public/js/result.js');
  const ctx = fakeCtx();
  // fits at 54px
  assert.equal(fitText(ctx, 'kısa', 800, 54, 800), 'kısa');
  assert.equal(sizeOf(ctx), 54);
  // shrinks: 40 chars * 0.6 * s <= 600 -> s <= 25 -> 24
  const mid = 'x'.repeat(40);
  assert.equal(fitText(ctx, mid, 600, 54, 800), mid);
  assert.equal(sizeOf(ctx), 24);
  assert.ok(ctx.measureText(mid).width <= 600);
  assert.equal(fitSize(ctx, mid, 600, 54, 800), 24);
  // never fits: stops at 18px and cuts with an ellipsis that fits
  const long = 'y'.repeat(200);
  const out = fitText(ctx, long, 500, 54, 800);
  assert.equal(sizeOf(ctx), 18);
  assert.ok(out.endsWith('…'));
  assert.ok(ctx.measureText(out).width <= 500, `${ctx.measureText(out).width}`);
  assert.ok(out.length > 20);
});

test('wrap hard-breaks words wider than the line and keeps emoji whole', async () => {
  const { wrap, graphemes } = await import('../public/js/result.js');
  const ctx = fakeCtx();
  ctx.font = '600 34px x'; // 20.4 px a char
  const maxW = 800; // 39 chars
  const title = 'a'.repeat(80);
  const lines = wrap(ctx, title, maxW, 3);
  assert.ok(lines.length >= 2);
  for (const ln of lines) assert.ok(ctx.measureText(ln).width <= maxW, ln);
  assert.equal(lines.join(''), title);

  const emoji = '😀🎉👍🏽👨‍👩‍👧'.repeat(20);
  const el = wrap(ctx, emoji, maxW, 10);
  for (const ln of el) {
    assert.ok(ctx.measureText(ln).width <= maxW);
    assert.ok(!LONE_SURROGATE.test(ln), 'no half emoji');
  }
  assert.equal(el.join(''), emoji);
  assert.deepEqual(graphemes('a👨‍👩‍👧b'), ['a', '👨‍👩‍👧', 'b']);

  // cut to maxLines with an ellipsis, still inside the line
  const cut = wrap(ctx, 'b'.repeat(400), maxW, 2);
  assert.equal(cut.length, 2);
  assert.ok(cut[1].endsWith('…'));
  for (const ln of cut) assert.ok(ctx.measureText(ln).width <= maxW);
  const words = wrap(ctx, 'menemen soğanlı olur mu olmaz mı bunu tartışacağız uzun uzun ve hiç bitmeyecek bu tartışma asla ama asla', 300, 2);
  assert.equal(words.length, 2);
  assert.ok(words[1].endsWith('…'));
  for (const ln of words) assert.ok(ctx.measureText(ln).width <= 300);
});

test('a long nick pair goes on two lines, each inside the card', async () => {
  const { pairLines } = await import('../public/js/result.js');
  const ctx = fakeCtx();
  const short = pairLines(ctx, 'ssg', 'kanzuk', 820);
  assert.equal(short.lines.length, 1);
  assert.equal(short.size, 54);
  const a = 'a'.repeat(60);
  const b = 'b'.repeat(60);
  const long = pairLines(ctx, a, b, 820);
  assert.equal(long.lines.length, 2);
  assert.ok(long.lines[0].startsWith(`@${'a'.repeat(10)}`));
  assert.ok(long.lines[1].startsWith(`@${'b'.repeat(10)}`));
  for (const ln of long.lines) assert.ok(ctx.measureText(ln).width <= 820, ln);
  assert.equal(sizeOf(ctx), long.size);
});

// ---------------------------------------------------------------- player Enter rule

// a tiny element: closest() understands "tag", "tag[attr]", "[attr=value]" and ".class"
function el(tagName, attrs = {}, parent = null) {
  const node = { tagName: tagName.toUpperCase(), attrs, parent, isContentEditable: attrs.contenteditable === 'true' };
  const matches = (n, sel) => {
    const m = /^([a-z0-9]*)(?:\[([a-z-]+)(?:=([a-z-]+))?\])?$|^\.([a-z-]+)$/.exec(sel.trim());
    if (!m) return false;
    if (m[4]) return String(n.attrs.class || '').split(' ').includes(m[4]);
    if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !(m[2] in n.attrs)) return false;
    if (m[3] && n.attrs[m[2]] !== m[3]) return false;
    return Boolean(m[1] || m[2]);
  };
  node.closest = (sel) => {
    for (let n = node; n; n = n.parent) if (sel.split(',').some((s) => matches(n, s))) return n;
    return null;
  };
  return node;
}

test('Enter locks in only from the answer field or a non-interactive spot', async () => {
  const { enterSubmits } = await import('../public/js/player.js');
  const root = el('div', { id: 'player' });
  root.contains = (n) => {
    for (let x = n; x; x = x.parent) if (x === root) return true;
    return false;
  };
  const card = el('div', { class: 'pcard' }, root);
  const pqInput = el('div', { class: 'pq-input opts' }, card);
  const body = el('body');

  // nothing focused / the page / the card or its heading: the shortcut works
  assert.equal(enterSubmits(null, root), true);
  assert.equal(enterSubmits(body, root), true);
  assert.equal(enterSubmits(el('html'), root), true);
  assert.equal(enterSubmits(card, root), true);
  assert.equal(enterSubmits(el('h2', { class: 'pq-prompt', tabindex: '-1' }, card), root), true);
  assert.equal(enterSubmits(el('span', { class: 'opt-label' }, card), root), true);

  // the answer fields: text, number, slider
  const field = el('input', { type: 'text', class: 'input text-input' }, el('div', { class: 'pq-input' }, card));
  assert.equal(enterSubmits(field, root), true);
  assert.equal(enterSubmits(el('input', { type: 'range', class: 'range' }, el('div', { class: 'pq-input num' }, card)), root), true);

  // controls keep their own Enter: option, chip, rank arrow, lock, bilmiyorum, hazırım, retry, links
  assert.equal(enterSubmits(el('button', { type: 'button', class: 'opt', role: 'radio' }, pqInput), root), false);
  assert.equal(enterSubmits(el('button', { type: 'button', class: 'opt opt-chip' }, pqInput), root), false);
  assert.equal(enterSubmits(el('button', { type: 'button', class: 'icon-btn' }, el('li', { class: 'rank-item' }, pqInput)), root), false);
  assert.equal(enterSubmits(el('button', { class: 'btn btn-lg pq-lock' }, card), root), false);
  assert.equal(enterSubmits(el('button', { class: 'btn btn-ghost' }, card), root), false);
  assert.equal(enterSubmits(el('a', { href: '/' }, body), root), false);
  assert.equal(enterSubmits(el('span', {}, el('button', { class: 'opt' }, pqInput)), root), false, 'inside a button counts as the button');
  assert.equal(enterSubmits(el('div', { role: 'radio' }, card), root), false);
  assert.equal(enterSubmits(el('div', { contenteditable: 'true' }, body), root), false);

  // an input that is not the question's answer field (outside the player)
  assert.equal(enterSubmits(el('input', { type: 'search' }, body), root), false);
  assert.equal(enterSubmits(el('input', { type: 'checkbox' }, card), root), false);
});
