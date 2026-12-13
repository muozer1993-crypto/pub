import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeQuiz, validateQuiz, recoveryRisk, contactRisk, MSG_RECOVERY, MSG_CONTACT } from '../shared/schema.js';
import { lintQuiz, candidates, mergeWarnings, isSensitive } from '../shared/lint.js';
import { scoreQuiz } from '../shared/scoring.js';
import { BANK } from '../shared/question-bank.js';
import { startApp, register, sampleQuiz } from './_helpers.js';

const filler = (n, extra = {}) =>
  Array.from({ length: n }, (_, i) => ({
    type: 'single',
    prompt: `dolgu sorusu ${i}`,
    importance: 3,
    options: [
      { label: `iyi ${i}`, vibe: 2 },
      { label: `kötü ${i}`, vibe: -1 },
    ],
    ...extra,
  }));
const quizWith = (questions, rest = {}) => sanitizeQuiz({ title: 'lint testi', ...rest, questions });
const codes = (r, qi) => r.warnings.filter((w) => qi === undefined || w.qi === qi).map((w) => w.code);
const errorsOf = (quiz) => validateQuiz(quiz).errors.map((e) => e.msg);
const warnsOf = (quiz) => validateQuiz(quiz).warnings.map((e) => e.msg);

// ---------------------------------------------------------------------------
// hard safety errors

test('account recovery questions block publishing', () => {
  const blocked = [
    'ilk evcil hayvanının adı ne?',
    'annenin kızlık soyadı ne?',
    'doğduğun sokağın adı?',
    'hangi hastanede doğdun?',
    'ilkokulunun adı neydi?',
    'tc kimlik numaran kaç?',
    'T.C. kimlik no?',
    'tam doğum tarihin ne?',
    'telefon numaran kaç?',
    'ev adresin neresi?',
    'adresini yazar mısın?',
    'kredi kartı numaran ne?',
    'kartının son kullanma tarihi?',
    'ekşi şifren ne?',
    'şifreni yaz bakalım',
  ];
  for (const prompt of blocked) {
    const quiz = quizWith([{ type: 'single', prompt, importance: 3, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: 0 }] }, ...filler(3)]);
    const v = validateQuiz(quiz);
    assert.equal(v.ok, false, prompt);
    assert.ok(v.errors.some((e) => e.qi === 0 && e.msg === MSG_RECOVERY), prompt);
  }
});

test('borderline recovery questions only warn; trust questions pass', () => {
  for (const prompt of ['doğduğun şehirde mi yaşıyorsun?', 'kedinin adı ne?', 'nerede doğdun?']) {
    assert.equal(recoveryRisk(prompt), 'warn', prompt);
    const quiz = quizWith([{ type: 'single', prompt, importance: 3, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: 0 }] }, ...filler(3)]);
    assert.equal(validateQuiz(quiz).ok, true, prompt);
    assert.ok(validateQuiz(quiz).warnings.some((w) => w.qi === 0 && /hesap kurtarma/.test(w.msg)), prompt);
  }
  for (const prompt of ['sevgilin telefon şifreni bilmeli mi?', 'boyun kaç?', 'oyun oynar mısın?', 'doğum günü kutlar mısın?', 'ilkokulda ne olmak isterdin?']) {
    assert.equal(recoveryRisk(prompt), null, prompt);
  }
});

test('the question bank never trips a safety error', () => {
  for (const item of BANK) {
    assert.notEqual(recoveryRisk(item.q.prompt), 'error', item.key);
    for (const t of [item.q.note, ...(item.q.options || []).map((o) => o.label)]) assert.notEqual(contactRisk(t), 'error', `${item.key}: ${t}`);
  }
});

test('contact details block publishing wherever a solver can read them', () => {
  const phones = ['0532 123 45 67', '05321234567', '+90 532 123 45 67', '+905321234567', '0090 532 123 4567', '(0532) 123-45-67', '0532.123.45.67', '532 123 45 67', '5321234567', 'yaşım 25 0532 123 45 67', '0212 555 44 33'];
  const mails = ['ahmet@gmail.com', 'yaz: ahmet.yilmaz@hotmail.com.tr', 'ahmet (at) gmail (dot) com'];
  const ibans = ['TR12 0006 1005 1978 6457 8413 26', 'tr120006100519786457841326'];
  for (const s of [...phones, ...mails, ...ibans]) assert.equal(contactRisk(s), 'error', s);
  for (const s of ['1,10 tl', 'saat 23:30', '100 200 300 400', '1990 yılında', 'boyum 180, kilom 75', '40 yaşındayım', 'tr 2', '2024', 'sıradaki sayı: 2 3 5 7 11 13 17 19 23 29', '23 29 31 37 41 43', '0 1 1 2 3 5 8 13 21 34 55']) assert.equal(contactRisk(s), null, s);

  const phone = 'beni ara 0532 123 45 67';
  const where = [
    [{ intro: phone }, -1],
    [{ settings: { outro: phone } }, -1],
    [{ settings: { secretText: 'mail at: ahmet@gmail.com' } }, -1],
    [{ settings: { secretText: 'TR12 0006 1005 1978 6457 8413 26' } }, -1],
  ];
  for (const [rest, qi] of where) {
    const quiz = quizWith(filler(4), rest);
    const v = validateQuiz(quiz);
    assert.equal(v.ok, false, JSON.stringify(rest));
    assert.ok(v.errors.some((e) => e.qi === qi && e.msg === MSG_CONTACT), JSON.stringify(rest));
  }
  const noted = quizWith([...filler(3), { ...filler(1)[0], note: 'whatsapp: 0555 444 33 22' }]);
  assert.ok(validateQuiz(noted).errors.some((e) => e.qi === 3 && e.msg === MSG_CONTACT));
  const opt = quizWith([...filler(3), { type: 'single', prompt: 'ara beni', importance: 2, options: [{ label: '0532 123 45 67', vibe: 2 }, { label: 'arama', vibe: 0 }] }]);
  assert.ok(validateQuiz(opt).errors.some((e) => e.qi === 3 && e.msg === MSG_CONTACT));
});

test('social media handles and links only warn', () => {
  for (const s of ['insta: ahmet.yilmaz', 'ig @ahmet', '@ahmet_yilmaz', 'instagram.com/ahmet', 'twitter.com/ahmet', 't.me/ahmet', 'snap: ahmet42', 'telegram: ahmet']) {
    assert.equal(contactRisk(s), 'warn', s);
  }
  assert.equal(contactRisk("instagram'a story atarım"), null);
  // ekşi-style mentions are not contact details: the default title is "@nick ile uyumlu musun?"
  for (const s of ['@e2e sahip ile uyumlu musun?', '@hede hödö ile uyumlu musun?', "@ssg'ye selam", 'sonunda @kel mahmut.']) {
    assert.equal(contactRisk(s), null, s);
  }
  for (const s of ['@ahmet42', '@ayse.k', 'beni ekle: @mehmet_k.']) assert.equal(contactRisk(s), 'warn', s);
  const quiz = quizWith(filler(4), { intro: 'beni instagram.com/ahmet adresinden takip edin' });
  const v = validateQuiz(quiz);
  assert.equal(v.ok, true);
  assert.ok(v.warnings.some((w) => w.qi === -1 && /sosyal medya/.test(w.msg)));
});

// ---------------------------------------------------------------------------
// best / worst

function brute(quiz) {
  // every combination of every candidate, scored with scoreQuiz
  const lists = quiz.questions.map((q) => candidates(q));
  let best = -1;
  let worst = 101;
  const rec = (i, answers) => {
    if (i === lists.length) {
      const p = scoreQuiz(quiz, answers).percent;
      best = Math.max(best, p);
      worst = Math.min(worst, p);
      return;
    }
    for (const c of lists[i]) rec(i + 1, { ...answers, [quiz.questions[i].id]: c });
  };
  rec(0, {});
  return { best, worst };
}

test('best and worst match an exhaustive search on small quizzes', () => {
  const q1 = { type: 'single', prompt: 'menemen?', importance: 4, options: [{ label: 'soğanlı', vibe: 2 }, { label: 'soğansız', vibe: -2 }, { label: 'fark etmez', vibe: 0 }] };
  const q2 = { type: 'multi', prompt: 'hangileri?', importance: 3, options: [{ label: 'a', vibe: 3 }, { label: 'b', vibe: 1 }, { label: 'c', vibe: -1 }, { label: 'd', vibe: -2 }] };
  const q3 = { type: 'number', prompt: 'kaçta uyursun?', importance: 2, min: 0, max: 10, step: 1, ideal: [4, 5], zero: [2, 8], hardHi: true };
  const q4 = { type: 'rank', prompt: 'sırala', importance: 2, options: [{ label: 'x' }, { label: 'y' }, { label: 'z' }] };
  const q5 = { type: 'text', prompt: 'duktur?', importance: 1, answers: ['lülü'], vibeRight: 3, vibeWrong: -1 };
  const quizzes = [
    quizWith([q1, q2, q3]),
    quizWith([q1, q4, q5]),
    quizWith([q2, q3, q5], { settings: { dealbreakerMode: 'brutal' } }),
    quizWith([q1, q2, q3, q4, q5], { settings: { dealbreakerMode: 'soft' } }),
  ];
  for (const quiz of quizzes) {
    const r = lintQuiz(quiz);
    const b = brute(quiz);
    assert.equal(r.best, b.best);
    assert.equal(r.worst, b.worst);
  }
});

test('best and worst on a tiny quiz equal the scoreQuiz of the obvious answers', () => {
  const quiz = quizWith([
    { type: 'single', prompt: 'a?', importance: 3, options: [{ label: 'iyi', vibe: 2 }, { label: 'kötü', vibe: -1 }] },
    { type: 'single', prompt: 'b?', importance: 5, options: [{ label: 'iyi', vibe: 1 }, { label: 'kötü', vibe: -2 }] },
  ]);
  const [a, b] = quiz.questions;
  const good = scoreQuiz(quiz, { [a.id]: { v: a.options[0].id }, [b.id]: { v: b.options[0].id } }).percent;
  const bad = scoreQuiz(quiz, { [a.id]: { v: a.options[1].id }, [b.id]: { v: b.options[1].id } }).percent;
  const r = lintQuiz(quiz);
  assert.equal(r.best, good);
  assert.equal(r.worst, bad);
});

test('multi candidates respect min/max picks; big multis use greedy candidates', () => {
  const q = sanitizeQuiz({ title: 'x', questions: [{ type: 'multi', prompt: 'm', options: [1, 2, 3, 4, 5].map((i) => ({ label: `o${i}`, vibe: i - 3 })), minPicks: 1, maxPicks: 2 }] }).questions[0];
  const sizes = candidates(q).filter((c) => !c.to).map((c) => c.v.length);
  assert.ok(sizes.every((n) => n >= 1 && n <= 2));
  assert.equal(sizes.length, 5 + 10);
  const big = sanitizeQuiz({ title: 'x', questions: [{ type: 'multi', prompt: 'm', options: Array.from({ length: 20 }, (_, i) => ({ label: `o${i}`, vibe: (i % 6) - 2 })) }] });
  const t0 = Date.now();
  const r = lintQuiz(quizWith(big.questions));
  assert.ok(Date.now() - t0 < 1000);
  assert.ok(r.best >= r.worst);
});

// ---------------------------------------------------------------------------
// warnings

test('flat, no-ideal and one-spelling warnings', () => {
  const quiz = quizWith([
    { type: 'single', prompt: 'göz rengin?', importance: 2, options: [{ label: 'mavi', vibe: 0 }, { label: 'yeşil', vibe: 0 }] },
    { type: 'single', prompt: 'çay?', importance: 2, options: [{ label: 'açık', vibe: 1 }, { label: 'demli', vibe: -1 }] },
    { type: 'text', prompt: 'başkent?', importance: 2, match: 'exact', answers: ['ankara'] },
    { type: 'single', prompt: 'fun', importance: 0, options: [{ label: 'a', vibe: 0 }, { label: 'b', vibe: 0 }] },
  ]);
  const r = lintQuiz(quiz);
  assert.deepEqual(codes(r, 0), ['flat']);
  assert.equal(r.warnings.find((w) => w.code === 'flat').msg, "bu soru uyumu etkilemez, 'sadece eğlence' yapalım mı?");
  assert.deepEqual(codes(r, 1), ['noIdeal']);
  assert.equal(r.warnings.find((w) => w.code === 'noIdeal').msg, "bu soruda 'tam aradığım' yok");
  assert.deepEqual(codes(r, 2), ['oneSpelling']);
  assert.equal(r.warnings.find((w) => w.code === 'oneSpelling').msg, 'farklı yazılışları da ekle');
  assert.deepEqual(codes(r, 3), []);
  const two = lintQuiz(quizWith([{ type: 'text', prompt: 'başkent?', importance: 2, match: 'exact', answers: ['ankara', 'ANKARA!'] }]));
  assert.ok(!codes(two).includes('oneSpelling'));
});

test('few questions, many red lines and range warnings', () => {
  const r = lintQuiz(quizWith(filler(3)));
  assert.ok(r.warnings.some((w) => w.qi === -1 && w.code === 'few' && w.msg === 'az soru: sonuç şansa kalır'));
  assert.ok(!codes(lintQuiz(quizWith(filler(6))), -1).includes('few'));

  const deal = (i) => ({ type: 'single', prompt: `ç${i}`, importance: 3, options: [{ label: 'evet', vibe: 2 }, { label: 'hayır', vibe: -2 }] });
  assert.ok(!codes(lintQuiz(quizWith([0, 1, 2].map(deal))), -1).includes('manyDeal'));
  const many = lintQuiz(quizWith([0, 1, 2, 3].map(deal)));
  assert.ok(many.warnings.some((w) => w.qi === -1 && w.code === 'manyDeal' && w.msg === 'herkes uzak dur çıkabilir'));

  // only neutral/green answers: each question's best answer is a full point (top
  // normalisation), so 100 is reachable, but the worst answers still score
  const meh = lintQuiz(quizWith(filler(6).map((q) => ({ ...q, options: [{ label: 'a', vibe: 1 }, { label: 'b', vibe: 0 }] }))));
  assert.equal(meh.best, 100);
  assert.ok(!codes(meh).includes('bestLow'));
  const high = meh.warnings.find((w) => w.code === 'worstHigh');
  assert.ok(meh.worst > 10);
  assert.equal(high.msg, `en kötü cevaplarla bile %${meh.worst} çıkıyor`);

  const fine = lintQuiz(quizWith(filler(6).map((q) => ({ ...q, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: -2 }] }))));
  assert.ok(!codes(fine).includes('bestLow'));
  assert.ok(!codes(fine).includes('worstHigh'));
});

test('timer on a preference question with a red line', () => {
  const r = lintQuiz(quizWith([
    { type: 'single', prompt: 'hızlı seç', importance: 3, timeLimit: 10, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: -2 }] },
    { type: 'single', prompt: 'süresiz', importance: 3, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: -2 }] },
    { type: 'text', prompt: 'bil bakalım', importance: 3, timeLimit: 20, answers: ['x'], vibeWrong: -2 },
  ]));
  const w = r.warnings.find((x) => x.code === 'timerDeal');
  assert.equal(w.qi, 0);
  assert.equal(w.msg, 'süre dolarsa en kötü cevap sayılır; tercih sorusunda süre sadece stres');
  assert.equal(r.warnings.filter((x) => x.code === 'timerDeal').length, 1);
});

test('hard red lines on body measurements', () => {
  const r = lintQuiz(quizWith([
    { type: 'number', prompt: 'boyun kaç?', importance: 3, min: 140, max: 210, unit: 'cm', ideal: [170, 190], zero: [160, 200], hardLo: true },
    { type: 'number', prompt: 'kaç kilosun?', importance: 3, min: 40, max: 160, ideal: [50, 90], zero: [45, 120], hardHi: true },
    { type: 'single', prompt: 'kaç yaşındasın?', importance: 3, options: [{ label: '18-25', vibe: 2 }, { label: '40+', vibe: -2 }] },
    { type: 'number', prompt: 'boyun kaç?', importance: 3, min: 140, max: 210, unit: 'cm', ideal: [170, 190], zero: [150, 205] },
    { type: 'number', prompt: 'kaçta uyursun?', importance: 3, min: 0, max: 10, ideal: [4, 5], zero: [2, 8], hardHi: true },
    { type: 'single', prompt: 'hayat boyunca ne yaparsın?', importance: 3, options: [{ label: 'a', vibe: 2 }, { label: 'b', vibe: -2 }] },
  ]));
  const body = r.warnings.filter((w) => w.code === 'body').map((w) => w.qi);
  const fun = lintQuiz(quizWith([{ type: 'number', prompt: 'boyun kaç?', importance: 0, min: 140, max: 210, unit: 'cm', ideal: [170, 190], zero: [160, 200], hardLo: true, timeLimit: 10 }]));
  assert.ok(!codes(fun).includes('body') && !codes(fun).includes('timerDeal'), 'red lines on "just for fun" questions do not count');
  assert.deepEqual(body, [0, 1, 2]);
  assert.equal(r.warnings.find((w) => w.code === 'body').msg, 'vücut ölçüsünde sert kırmızı çizgi kırıcı olabilir, aralığı geniş tut');
});

test('sensitive topics, with turkish suffixes and without false hits', () => {
  const hits = ['dinin ne?', 'namaz kılar mısın?', 'oruç tutar mısın?', 'inancın var mı?', 'mezhebin ne?', 'ateist misin?', 'siyasi görüşün?', 'siyasetle ilgilenir misin?', 'sağlığına dikkat eder misin?', 'kronik hastalığın var mı?', 'düzenli ilaç kullanır mısın?', 'terapiye gider misin?', 'depresyon geçirdin mi?', 'cinsel tercihin?', 'başörtüsü hakkında ne düşünüyorsun?', 'türbanlı biriyle olur musun?', 'dindar mısın?', 'saglik sorunun var mi?'];
  for (const s of hits) assert.ok(isSensitive(s), s);
  const misses = ['oyun oynar mısın?', 'seçim yapamıyorum', 'müzik dinler misin?', 'dinlenmeyi sever misin?', 'dinozor mu dinamit mi?', 'sağlıklı beslenir misin?', 'futbol hastası mısın?', 'ilave ister misin?', 'hangisine inanırsın?', 'kahve mi çay mı?', 'dertleşme köşesi, terapist gibiyim'];
  for (const s of misses) assert.ok(!isSensitive(s), s);
  const quiz = quizWith([{ type: 'single', prompt: 'oruç tutar mısın?', importance: 3, options: [{ label: 'evet', vibe: 2 }, { label: 'hayır', vibe: 0 }] }, ...filler(5)]);
  const r = lintQuiz(quiz);
  const w = r.warnings.find((x) => x.code === 'sensitive');
  assert.equal(w.qi, 0);
  assert.equal(w.msg, "hassas konu: çözenler cevabını senin göreceğini bilir; istersen 'cevapları gör' ayarını kapat");
  assert.equal(w.level, 'info');
  const hidden = lintQuiz(sanitizeQuiz({ ...quiz, settings: { ...quiz.settings, ownerSeesAnswers: false } }));
  assert.ok(!codes(hidden).includes('sensitive'));
});

test('every warning has a known level and the bank lints without throwing', () => {
  const quiz = sanitizeQuiz({ title: 'banka', questions: BANK.slice(0, 40).map((b) => b.q) });
  const r = lintQuiz(quiz);
  assert.ok(r.best >= r.worst);
  for (const w of r.warnings) {
    assert.ok(['info', 'warn'].includes(w.level));
    assert.ok(typeof w.msg === 'string' && w.msg);
    assert.ok(Number.isInteger(w.qi));
  }
  assert.deepEqual(lintQuiz(sanitizeQuiz({ title: '', questions: [] })), { best: 0, worst: 0, warnings: [] });
});

test('mergeWarnings drops duplicates', () => {
  const m = mergeWarnings([{ qi: 0, msg: 'a' }, { qi: -1, msg: 'b' }, { qi: 2, code: 'flat', msg: 'c' }], [{ qi: 0, msg: 'a', code: 'x' }, { qi: 1, msg: 'a' }, { qi: 2, code: 'flat', msg: 'd' }]);
  assert.deepEqual(m.map((w) => `${w.qi}${w.msg}`), ['0a', '-1b', '2c', '1a']);
});

// ---------------------------------------------------------------------------
// publish

let t;
before(async () => {
  t = await startApp();
});
after(() => t.close());

test('publishing returns lint warnings with the validation warnings; safety errors block it', async () => {
  const c = t.client();
  await register(t, c, 'lintci');
  const q = await c.post('/api/quizzes', {});
  assert.equal(q.status, 200, q.text);
  const quiz = sampleQuiz({ questions: [{ type: 'single', prompt: 'oruç tutar mısın?', importance: 2, options: [{ label: 'evet', vibe: 2 }, { label: 'hayır', vibe: 2 }] }] });
  const p = await c.post(`/api/quizzes/${q.json.id}/publish`, { draft: quiz });
  assert.equal(p.status, 200, p.text);
  const ws = p.json.warnings;
  assert.ok(ws.some((w) => w.code === 'sensitive' && w.qi === 5));
  assert.ok(ws.some((w) => w.code === 'flat' && w.qi === 5));
  assert.ok(!ws.some((w) => /aynı işaretli/.test(w.msg)), 'the friendlier lint message replaces the plain one');
  assert.equal(new Set(ws.map((w) => `${w.qi}|${w.msg}`)).size, ws.length);
  assert.ok(Number.isInteger(p.json.best) && Number.isInteger(p.json.worst));

  const bad = await c.post(`/api/quizzes/${q.json.id}/publish`, { draft: { ...quiz, intro: 'ara: 0532 123 45 67' } });
  assert.equal(bad.status, 422);
  assert.ok(bad.text.includes('iletişim bilgisi yazma'));
  const rec = sampleQuiz({ questions: [{ type: 'text', prompt: 'annenin kızlık soyadı?', importance: 1, answers: ['x'] }] });
  const bad2 = await c.post(`/api/quizzes/${q.json.id}/publish`, { draft: rec });
  assert.equal(bad2.status, 422);
  assert.ok(bad2.text.includes('hesap kurtarma'));
});
