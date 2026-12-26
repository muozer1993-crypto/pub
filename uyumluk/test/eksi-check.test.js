import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCheck, parseArgs } from '../scripts/eksi-check.js';
import { CODE, entryPage, profilePage, mockFetch } from './_fixtures.js';

const EKSI = 'https://eksisozluk.com';
const cfgWith = (routes) => ({
  eksiBaseUrls: [EKSI],
  eksiTimeoutMs: 2000,
  eksiMinGapMs: 0,
  eksiUserAgent: 'uyumluk-dogrulama/1.0 (+https://example.test/nasil)',
  fetch: mockFetch(routes),
});

test('eksi-check: entry and profile read and parsed', async () => {
  const cfg = cfgWith({
    [`${EKSI}/entry/1`]: { body: entryPage({ content: `pena. edit: ${CODE}` }) },
    [`${EKSI}/biri/ssg`]: { body: profilePage({ nick: 'ssg', bio: 'merhaba' }) },
  });
  const r = await runCheck(cfg, { entry: 'eksisozluk.com/entry/1', nick: 'ssg', code: CODE });
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines.map((l) => [l.page, l.status]), [['entry', 'tamam'], ['profil', 'tamam']]);
  assert.match(r.lines[0].detail, /yazar: ssg/);
  assert.match(r.lines[0].detail, /kod metinde bulundu/);
  assert.equal(cfg.fetch.calls.length, 2, 'one GET per page');
});

test('eksi-check: bot wall, changed layout, missing page and network failure are told apart', async () => {
  const wall = await runCheck(cfgWith({ [`${EKSI}/entry/1`]: { status: 403, body: '<title>Just a moment...</title>', headers: { 'cf-mitigated': 'challenge' } } }), { entry: '1' });
  assert.equal(wall.ok, false);
  assert.equal(wall.lines[0].status, 'engel');
  assert.match(wall.lines[0].detail, /EKSI_VERIFY=manual/);

  const layout = await runCheck(cfgWith({ [`${EKSI}/entry/1`]: { body: '<html><body><article data-entry="1">pena</article></body></html>' } }), { entry: '1' });
  assert.equal(layout.lines[0].status, 'yapı');

  const missing = await runCheck(cfgWith({}), { entry: '1' });
  assert.equal(missing.lines[0].status, 'yok');

  const net = await runCheck(cfgWith({ [`${EKSI}/entry/1`]: new TypeError('fetch failed') }), { entry: '1' });
  assert.equal(net.lines[0].status, 'ağ');

  const profile = await runCheck(
    cfgWith({ [`${EKSI}/entry/1`]: { body: entryPage() }, [`${EKSI}/biri/ssg`]: { body: '<html><body><h1>ssg</h1></body></html>' } }),
    { entry: '1', nick: 'ssg' },
  );
  assert.equal(profile.ok, false);
  assert.deepEqual(profile.lines.map((l) => l.status), ['tamam', 'yapı']);
});

test('eksi-check: a missing code fails the check; bad entry refs are a usage error', async () => {
  const r = await runCheck(cfgWith({ [`${EKSI}/entry/1`]: { body: entryPage() } }), { entry: '1', code: CODE });
  assert.equal(r.ok, false);
  assert.equal(r.lines[0].status, 'kod yok');
  const bad = await runCheck(cfgWith({}), { entry: 'https://evil.example/entry/1' });
  assert.equal(bad.usage, true);
  assert.equal(bad.lines.length, 0);
});

test('eksi-check: arguments', () => {
  assert.deepEqual(parseArgs(['1', 'hede', 'hödö', '--kod', CODE]), { entry: '1', nick: 'hede hödö', code: CODE });
  assert.deepEqual(parseArgs([`--kod=${CODE}`, '42']), { entry: '42', nick: '', code: CODE });
});
