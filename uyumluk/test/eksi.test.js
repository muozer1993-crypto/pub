import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEntryRef, findEntry, profileInfo, isChallenge, verifyOwnership, makeEksiClient, sameNick, containsCode, nickSlug } from '../server/eksi.js';
import { CODE, entryPage, profilePage, mockFetch } from './_fixtures.js';

const baseCfg = (fetch, extra = {}) => ({
  eksiBaseUrls: ['https://eksisozluk.com'],
  eksiTimeoutMs: 2000,
  eksiMinGapMs: 0,
  eksiUserAgent: 'uyumluk-dogrulama/1.0 (+https://example.test/nasil)',
  now: () => Date.now(),
  log: () => {},
  fetch,
  ...extra,
});

test('entry links: only the number is taken, only from ekşi hosts', () => {
  const bases = ['https://eksisozluk.com'];
  assert.equal(parseEntryRef('https://eksisozluk.com/entry/123456', bases), '123456');
  assert.equal(parseEntryRef('eksisozluk.com/entry/123456?x=1#y', bases), '123456');
  assert.equal(parseEntryRef('https://www.eksisozluk.com/entry/42/', bases), '42');
  assert.equal(parseEntryRef('https://eksisozluk2023.com/entry/42', bases), '42');
  assert.equal(parseEntryRef('#123', bases), '123');
  assert.equal(parseEntryRef(' 0099 ', bases), '99');
  assert.equal(parseEntryRef('https://evil.example/entry/123', bases), null);
  assert.equal(parseEntryRef('https://eksisozluk.com.evil.example/entry/123', bases), null);
  assert.equal(parseEntryRef('https://eksisozluk.com/biri/ssg', bases), null);
  assert.equal(parseEntryRef('javascript:alert(1)', bases), null);
  assert.equal(parseEntryRef('', bases), null);
});

test('nick helpers', () => {
  assert.equal(nickSlug('Hede  Hödö'), 'hede-hödö');
  assert.ok(sameNick('hede-hödö', 'Hede Hödö'));
  assert.ok(!sameNick('hede', 'hödö'));
  assert.ok(!sameNick('', ''));
  assert.ok(containsCode('<b>UYUMLUK K7QM2X</b>', CODE));
  assert.ok(containsCode('edit: uyumluk-k7qm&#8203;2x', CODE));
  assert.ok(!containsCode('uyumluk-k7qm2', CODE));
});

test('findEntry: exact id, own content only, author cross-check', () => {
  const e = findEntry(entryPage({ id: 1 }), '1');
  assert.equal(e.author, 'ssg');
  assert.equal(e.linkAuthor, 'ssg');
  assert.match(e.content, /plastik garip nesne/);
  assert.doesNotMatch(e.content, /yorumu/);
  assert.equal(findEntry(entryPage({ id: 12 }), '1'), null, 'data-id="12" is not entry 1');
  const two = entryPage({ id: 5, extra: '<li data-id="5" data-author="baskasi"><div class="content">x</div></li>' });
  assert.deepEqual(findEntry(two, '5'), { ambiguous: true });
});

test('entry verification: code in own entry passes, canonical nick comes from ekşi', async () => {
  const fetch = mockFetch({ 'https://eksisozluk.com/entry/77': { body: entryPage({ id: 77, author: 'hede hödö', content: `bir şeyler.<br>edit: ${CODE.toUpperCase()}` }) } });
  const r = await verifyOwnership(baseCfg(fetch), { nick: 'Hede-Hödö', code: CODE, method: 'entry', entryRef: 'https://eksisozluk.com/entry/77' });
  assert.deepEqual(r, { ok: true, nick: 'hede hödö', evidence: 'https://eksisozluk.com/entry/77' });
  const h = fetch.calls[0].opts.headers;
  assert.match(h['User-Agent'], /^uyumluk-dogrulama\//);
  assert.equal(fetch.calls[0].opts.redirect, 'manual');
});

test('entry verification: code planted by others (sidebar topic, comments, aside) does not count', async () => {
  const fetch = mockFetch({ 'https://eksisozluk.com/entry/1': { body: entryPage({ id: 1 }) } });
  const r = await verifyOwnership(baseCfg(fetch), { nick: 'ssg', code: CODE, method: 'entry', entryRef: '1' });
  assert.deepEqual(r, { ok: false, reason: 'no_code' });
});

test('entry verification: someone else\'s entry', async () => {
  const fetch = mockFetch({ 'https://eksisozluk.com/entry/1': { body: entryPage({ id: 1, content: CODE }) } });
  const r = await verifyOwnership(baseCfg(fetch), { nick: 'kurban', code: CODE, method: 'entry', entryRef: '1' });
  assert.equal(r.reason, 'wrong_author');
});

test('entry verification: missing, layout change, challenge, bad redirects', async () => {
  const cfg404 = baseCfg(mockFetch({}));
  assert.equal((await verifyOwnership(cfg404, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).reason, 'missing');

  const weird = baseCfg(mockFetch({ 'https://eksisozluk.com/entry/5': { body: '<html><body>yeni tasarım</body></html>' } }));
  assert.equal((await verifyOwnership(weird, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).reason, 'layout');

  const cf = baseCfg(mockFetch({ 'https://eksisozluk.com/entry/5': { status: 403, body: '<title>Just a moment...</title>', headers: { 'cf-mitigated': 'challenge' } } }));
  assert.equal((await verifyOwnership(cf, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).reason, 'unreachable');

  const off = baseCfg(mockFetch({ 'https://eksisozluk.com/entry/5': { status: 302, headers: { location: 'https://evil.example/entry/5' } } }));
  assert.equal((await verifyOwnership(off, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).reason, 'unreachable');

  const loop = baseCfg(mockFetch(() => ({ status: 301, headers: { location: 'https://eksisozluk.com/entry/5' } })));
  assert.equal((await verifyOwnership(loop, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).reason, 'unreachable');

  const net = baseCfg(mockFetch(() => new TypeError('fetch failed')));
  assert.equal((await verifyOwnership(net, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).reason, 'unreachable');

  const okRedirect = baseCfg(
    mockFetch({
      'https://eksisozluk.com/entry/5': { status: 301, headers: { location: '/entry/5?r=1' } },
      'https://eksisozluk.com/entry/5?r=1': { body: entryPage({ id: 5, author: 'a', content: CODE }) },
    }),
  );
  assert.equal((await verifyOwnership(okRedirect, { nick: 'a', code: CODE, method: 'entry', entryRef: '5' })).ok, true);

  const bad = baseCfg(mockFetch({}));
  assert.equal((await verifyOwnership(bad, { nick: 'a', code: CODE, method: 'entry', entryRef: 'https://evil.example/entry/5' })).reason, 'bad_entry');
});

test('challenge detection', () => {
  const H = (o) => new Headers(o);
  assert.ok(isChallenge(200, H({ 'cf-mitigated': 'challenge' }), ''));
  assert.ok(isChallenge(429, H({}), ''));
  assert.ok(isChallenge(200, H({}), '<html><title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/x.js"></script>'));
  assert.ok(!isChallenge(200, H({}), entryPage()));
});

test('profile header: own bio counts, sidebar / topic links / entry list do not', async () => {
  const p = profileInfo(profilePage({ bio: `merhaba ${CODE}` }));
  assert.equal(p.nick, 'hede hödö');
  assert.ok(containsCode(p.region, CODE));

  const url = 'https://eksisozluk.com/biri/hede-h%C3%B6d%C3%B6';
  const ok = baseCfg(mockFetch({ [url]: { body: profilePage({ bio: `kod: ${CODE}` }) } }));
  assert.deepEqual(await verifyOwnership(ok, { nick: 'hede hödö', code: CODE, method: 'bio' }), { ok: true, nick: 'hede hödö', evidence: url });

  const planted = [
    profilePage({ bio: 'sadece ben' }), // code only in sidebar + aside
    profilePage({ bio: 'x', header: `<a href="/uyumluk--55">${CODE}</a>` }), // topic title link in the header
    profilePage({ bio: 'x', after: CODE }), // inside the entry list
  ];
  for (const body of planted) {
    const cfg = baseCfg(mockFetch({ [url]: { body } }));
    assert.equal((await verifyOwnership(cfg, { nick: 'hede hödö', code: CODE, method: 'bio' })).reason, 'no_code');
  }

  const other = baseCfg(mockFetch({ [url]: { body: profilePage({ nick: 'baska biri', bio: CODE }) } }));
  assert.equal((await verifyOwnership(other, { nick: 'hede hödö', code: CODE, method: 'bio' })).reason, 'wrong_profile');

  const noTitle = baseCfg(mockFetch({ [url]: { body: `<html><body>${CODE}</body></html>` } }));
  assert.equal((await verifyOwnership(noTitle, { nick: 'hede hödö', code: CODE, method: 'bio' })).reason, 'layout');
});

test('polite client: pauses after a challenge instead of hammering', async () => {
  let t = 1_000_000;
  const fetch = mockFetch(() => ({ status: 503, body: 'cf-chl-bypass', headers: { 'retry-after': '120' } }));
  const client = makeEksiClient(baseCfg(fetch, { now: () => t }));
  const a = await client.verifyOwnership({ nick: 'a', code: CODE, method: 'entry', entryRef: '5' });
  assert.equal(a.reason, 'unreachable');
  assert.equal(fetch.calls.length, 1);
  const b = await client.verifyOwnership({ nick: 'a', code: CODE, method: 'entry', entryRef: '5' });
  assert.equal(b.reason, 'unreachable');
  assert.equal(fetch.calls.length, 1, 'no request while paused');
  t += 121_000;
  await client.verifyOwnership({ nick: 'a', code: CODE, method: 'entry', entryRef: '5' });
  assert.equal(fetch.calls.length, 2, 'asks again after the pause');
});
