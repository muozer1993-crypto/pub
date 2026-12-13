// Accessibility helpers (focus trap maths) and the page shell's a11y markup.

import test from 'node:test';
import assert from 'node:assert/strict';
import { trapTarget } from '../public/js/lib.js';
import { startApp } from './_helpers.js';

test('focus trap: tab wraps from the last element to the first and back', () => {
  const [a, b, c] = ['a', 'b', 'c'];
  const list = [a, b, c];
  assert.equal(trapTarget(list, c, false), a);
  assert.equal(trapTarget(list, a, true), c);
  // in the middle the browser moves focus by itself
  assert.equal(trapTarget(list, b, false), null);
  assert.equal(trapTarget(list, b, true), null);
  assert.equal(trapTarget(list, a, false), null);
  assert.equal(trapTarget(list, c, true), null);
});

test('focus trap: focus outside the dialog is pulled back in', () => {
  const list = ['x', 'y'];
  assert.equal(trapTarget(list, 'body', false), 'x');
  assert.equal(trapTarget(list, 'body', true), 'y');
  assert.equal(trapTarget([], 'body', false), null);
  // a single element keeps focus on itself
  assert.equal(trapTarget(['only'], 'only', false), 'only');
  assert.equal(trapTarget(['only'], 'only', true), 'only');
});

test('page shell: lang, skip link, color scheme and current nav link', async (t) => {
  const s = await startApp();
  t.after(() => s.close());
  const c = s.client();
  const r = await c.get('/kesfet');
  assert.equal(r.status, 200);
  assert.match(r.text, /<html lang="tr">/);
  assert.match(r.text, /<a class="skip" href="#main">içeriğe geç<\/a>/);
  assert.match(r.text, /<main id="main"/);
  assert.match(r.text, /<meta name="color-scheme" content="light dark">/);
  assert.match(r.text, /<meta name="viewport" content="width=device-width, initial-scale=1[^"]*">/);
  assert.doesNotMatch(r.text, /user-scalable=no|maximum-scale=1/);
  assert.match(r.text, /<a href="\/kesfet" class="on" aria-current="page">keşfet<\/a>/);
  assert.match(r.text, /<a href="\/nasil" class="">nasıl\?<\/a>/);
  const g = await c.get('/giris');
  assert.match(g.text, /<a href="\/giris" class="on" aria-current="page">giriş<\/a>/);
  assert.equal((g.text.match(/aria-current="page"/g) || []).length, 1);
});

test('reduced motion: scroll behaviour follows the media query', async () => {
  const { prefersReducedMotion, scrollBehavior } = await import('../public/js/lib.js');
  const prev = globalThis.matchMedia;
  try {
    delete globalThis.matchMedia;
    assert.equal(prefersReducedMotion(), false);
    assert.equal(scrollBehavior(), 'smooth');
    globalThis.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' });
    assert.equal(prefersReducedMotion(), true);
    assert.equal(scrollBehavior(), 'auto');
    globalThis.matchMedia = () => ({ matches: false });
    assert.equal(scrollBehavior(), 'smooth');
  } finally {
    if (prev) globalThis.matchMedia = prev;
    else delete globalThis.matchMedia;
  }
});
