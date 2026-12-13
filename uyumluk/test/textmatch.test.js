import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, collapseRepeats, minimalPeriod, fuzzyScore, parseNumberTr, extractNumbers, matchText, trLower } from '../shared/textmatch.js';

test('turkish lowercase and folding', () => {
  assert.equal(trLower('IŞIK İzmir'), 'ışık izmir');
  assert.equal(normalizeText('Lülü Lülü!'), 'lulululu');
  assert.equal(normalizeText('ÇĞİÖŞÜ çğıöşü'), 'cgiosucgiosu');
  assert.equal(collapseRepeats('looool'), 'lol');
  assert.equal(minimalPeriod('lulululu'), 'lu');
  assert.equal(minimalPeriod('hahah'), 'ha');
  assert.equal(minimalPeriod('abc'), 'abc');
});

test('meme answers forgive repeated syllables but not a lone unit', () => {
  const q = { match: 'fuzzy', answers: ['lülülülülülü'] };
  for (const ok of ['lülülü', 'LÜLÜLÜLÜ', 'lu lu lu lu', 'lülülülülülülülü', 'lululululu', 'Lü-lü-lü!']) assert.equal(matchText(q, ok), true, ok);
  for (const no of ['lu', 'lü', 'lalala', 'duktur', '', '   ']) assert.equal(matchText(q, no), false, no);
});

test('fuzzy matching tolerates small typos, short words must be exact', () => {
  assert.equal(matchText({ match: 'fuzzy', answers: ['istanbul'] }, 'İstanbul'), true);
  assert.equal(matchText({ match: 'fuzzy', answers: ['istanbul'] }, 'istanbl'), true);
  assert.equal(matchText({ match: 'fuzzy', answers: ['istanbul'] }, 'ankara'), false);
  assert.equal(matchText({ match: 'fuzzy', answers: ['abc'] }, 'abd'), false);
  assert.equal(matchText({ match: 'fuzzy', answers: ['mustafa kemal atatürk'] }, 'mustafa kemal ataturk'), true);
  assert.ok(fuzzyScore('menemen', 'menemen') === 1);
  // stricter threshold
  assert.equal(matchText({ match: 'fuzzy', answers: ['istanbul'], tolerance: 1 }, 'istanbl'), false);
});

test('exact and contains modes', () => {
  assert.equal(matchText({ match: 'exact', answers: ['3,14'] }, '3.14'), true);
  assert.equal(matchText({ match: 'exact', answers: ['pi'] }, 'pii'), false);
  assert.equal(matchText({ match: 'contains', answers: ['pamuk'] }, 'orhan pamuk tabii'), true);
  assert.equal(matchText({ match: 'contains', answers: ['pamuk'] }, 'yaşar kemal'), false);
});

test('contains mode does not reward pasting a list of guesses', () => {
  const q = { match: 'contains', answers: ['pamuk'] };
  const spam = 'orhan pamuk yaşar kemal sait faik ahmet hamdi oğuz atay sabahattin ali nazım hikmet';
  assert.equal(matchText(q, spam), false);
});

test('turkish number words and digits', () => {
  const cases = {
    dokuz: 9,
    'kırk yedi': 47,
    onbir: 11,
    ikinci: 2,
    üçüncü: 3,
    dördüncü: 4,
    'bin dokuz yüz doksan dokuz': 1999,
    'iki bin yirmi altı': 2026,
    'iki buçuk': 2.5,
    '0,05': 0.05,
    '1.250': 1250,
    '%50': 50,
    "5'inci": 5,
    altmışbeş: 65,
    dokuzdur: 9,
    'önce 9 dedim': 9,
    '-3': -3,
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(parseNumberTr(text), want, text);
  assert.deepEqual(extractNumbers('bir dokuz'), [1, 9]);
  assert.equal(parseNumberTr('hiç'), null);
});

test('number mode with tolerance and spam guard', () => {
  const q = { match: 'number', answers: ['5', '0.05'], tolerance: 0 };
  assert.equal(matchText(q, '5 kuruş'), true);
  assert.equal(matchText(q, 'beş'), true);
  assert.equal(matchText(q, '10 kuruş'), false);
  assert.equal(matchText(q, '1 2 3 4 5'), false);
  assert.equal(matchText({ match: 'number', answers: ['100'], tolerance: 2 }, '98'), true);
  assert.equal(matchText({ match: 'number', answers: ['100'], tolerance: 2 }, '97'), false);
});
