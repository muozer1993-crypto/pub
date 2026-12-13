// Quiz builder: questions, hidden importance and vibes, numeric ideal ranges
// with a live score curve, question bank, local preview and publishing.

import { h, $, clear, api, pageData, toast, copyText, debounce, modal, confirmBox, busy } from './lib.js';
import {
  sanitizeQuiz,
  sanitizeQuestion,
  validateQuiz,
  blankQuestion,
  cloneQuestion,
  fromTemplate,
  uid,
  fmtNumber,
  fmtTime,
  LIMITS,
  MATCH_MODES,
} from '/shared/schema.js';
import { VIBES, IMPORTANCE, DEAL_MODES, TYPES, CATEGORIES, TIME_LIMITS, band } from '/shared/vibes.js';
import { numberScore } from '/shared/scoring.js';
import { matchText } from '/shared/textmatch.js';
import { BANK } from '/shared/question-bank.js';
import { lintQuiz } from '/shared/lint.js';
import { mountPlayer, localAdapter } from './player.js';

const data = pageData();
const meta = data.quiz;
const draft = data.draft;
const root = document.getElementById('builder-app');
const expanded = new Set();
let saveState = 'saved';
let rev = 0; // bumped on every edit
let savedRev = 0; // last revision the server has
let inflight = null;
let lastIssues = { errors: [], warnings: [] };
let lastLint = { best: 0, worst: 0, warnings: [] };
let lintAll = false;
let serverRev = draftRev(JSON.stringify(draft || {})); // the stored draft's revision, as this tab last saw it
let conflict = false; // another tab saved a newer draft: stop autosaving
const badScale = new Map(); // number question id -> inline error while the typed scale is invalid
const goodScale = new Map(); // number question id -> last valid { min, max, step, ideal, zero }
const anchorScale = new Map(); // number question id -> scale + ideal/zero as the creator last set ideal or red lines

/** Content hash of a draft's JSON (cyrb53); same function as draftRev in server/services/quizzes.js. */
function draftRev(json) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** What gets saved: number questions whose typed scale is invalid keep their last valid scale. */
function draftForSave() {
  if (!badScale.size) return sanitizeQuiz(draft);
  return sanitizeQuiz({ ...draft, questions: draft.questions.map((q) => (badScale.has(q.id) && goodScale.has(q.id) ? { ...q, ...goodScale.get(q.id) } : q)) });
}

/** validateQuiz plus the builder's own errors (number scales typed into an invalid state). */
function checkQuiz(quiz) {
  const v = validateQuiz(quiz);
  draft.questions.forEach((q, qi) => {
    if (badScale.has(q.id)) v.errors.push({ qi, msg: badScale.get(q.id) });
  });
  v.ok = v.errors.length === 0;
  return v;
}

function onConflict(msg) {
  conflict = true;
  saveSoon.cancel();
  setSave('error', 'başka sekmede değişmiş');
  if (root.querySelector('.b-conflict')) return;
  root.prepend(
    h('div', { class: 'b-conflict', role: 'alert' },
      h('p', { text: msg || 'bu test başka bir sekmede değişmiş, sayfayı yenile' }),
      h('p', { class: 'small', text: 'buradaki son değişikliklerin kaydedilmedi; üstüne yazmamak için otomatik kayıt durdu.' }),
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => location.reload() }, 'sayfayı yenile'),
    ),
  );
}

// --------------------------------------------------------------------------- saving

const statusEl = h('span', { class: 'save-status', 'aria-live': 'polite' });
function setSave(s, text) {
  saveState = s;
  statusEl.textContent = text || { saved: 'kaydedildi ✓', dirty: 'kaydedilecek…', saving: 'kaydediliyor…', error: 'kaydedilemedi!' }[s];
  statusEl.className = `save-status save-${s}`;
}

async function saveNow() {
  if (inflight) await inflight;
  if (conflict) return false;
  if (savedRev === rev) {
    setSave('saved');
    return true;
  }
  const r = rev;
  setSave('saving');
  inflight = api('PUT', `/api/quizzes/${meta.id}`, { draft: draftForSave(), rev: serverRev })
    .then((res) => {
      if (res && res.rev) serverRev = res.rev;
      savedRev = Math.max(savedRev, r);
      return true;
    })
    .catch((err) => {
      if (err.status === 409) onConflict(err.message);
      else setSave('error', `kaydedilemedi: ${err.message}`);
      return false;
    })
    .finally(() => {
      inflight = null;
    });
  const ok = await inflight;
  if (!ok) return false;
  if (meta.published && !meta.dirty) {
    meta.dirty = true;
    updateStatusBar();
  }
  if (savedRev === rev) setSave('saved');
  else {
    setSave('dirty');
    saveSoon();
  }
  return true;
}
const saveSoon = debounce(saveNow, 900);
const unsaved = () => rev !== savedRev || !!inflight;

function touch({ qid } = {}) {
  rev++;
  if (!conflict) setSave('dirty'); // after a conflict the notice stays
  saveSoon();
  validateSoon();
  if (qid) refreshHead(qid);
}

// last-chance save when the tab is hidden or closed (keepalive survives unload)
const KEEPALIVE_MAX = 60 * 1024; // browsers refuse keepalive bodies over 64 KiB
function beaconSave() {
  if (rev === savedRev || conflict || inflight) return; // a running save reschedules itself
  const body = JSON.stringify({ draft: draftForSave(), rev: serverRev });
  if (new TextEncoder().encode(body).length > KEEPALIVE_MAX) {
    // too big for keepalive: save normally while the page is still alive
    saveSoon.cancel();
    saveNow();
    return;
  }
  saveSoon.cancel();
  const csrf = document.querySelector('meta[name="csrf"]')?.content || '';
  const r = rev;
  const retry = () => {
    if (rev !== savedRev && !conflict) {
      setSave('dirty');
      saveSoon();
    }
    return false;
  };
  try {
    inflight = fetch(`/api/quizzes/${meta.id}`, {
      method: 'PUT',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, accept: 'application/json' },
      body,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (res.ok) {
          if (data && data.rev) serverRev = data.rev;
          savedRev = Math.max(savedRev, r);
          if (savedRev === rev) setSave('saved');
          return true;
        }
        if (res.status === 409) {
          onConflict(data && data.error);
          return false;
        }
        return retry();
      }, retry)
      .finally(() => {
        inflight = null;
      });
  } catch {
    inflight = null;
    retry(); // the beforeunload prompt stays as the last fallback
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') beaconSave();
  else if (rev !== savedRev && !conflict) saveSoon();
});
window.addEventListener('pagehide', beaconSave);
window.addEventListener('beforeunload', (e) => {
  if (unsaved()) {
    beaconSave();
    e.preventDefault();
    e.returnValue = '';
  }
});

// --------------------------------------------------------------------------- validation

const validateSoon = debounce(runValidation, 250);
function runValidation() {
  lastIssues = checkQuiz(sanitizeQuiz(draft));
  runLint(); // edits reach here through validateSoon, so lint is debounced (250 ms) too
  const sum = $('.b-issues', root);
  if (sum) renderIssues(sum);
  for (const q of draft.questions) {
    const li = root.querySelector(`.qc[data-id="${q.id}"]`);
    if (!li) continue;
    const i = draft.questions.indexOf(q);
    const errs = lastIssues.errors.filter((x) => x.qi === i);
    const warns = lastIssues.warnings.filter((x) => x.qi === i);
    li.classList.toggle('has-err', errs.length > 0);
    li.classList.toggle('has-warn', !errs.length && warns.length > 0);
    const box = li.querySelector('.qc-issues');
    if (box) {
      clear(box);
      for (const e of errs) box.appendChild(h('li', { class: 'err', text: e.msg }));
      for (const w of warns) box.appendChild(h('li', { class: 'warn', text: w.msg }));
    }
  }
}

function renderIssues(box) {
  clear(box);
  const errs = lastIssues.errors;
  const warns = lastIssues.warnings;
  if (!errs.length && !warns.length) {
    box.appendChild(h('p', { class: 'ok small', text: draft.questions.length ? '✓ yayınlamaya hazır' : '' }));
    return;
  }
  const item = (x, cls) =>
    h(
      'li',
      { class: cls },
      x.qi >= 0 ? h('a', { href: `#q-${draft.questions[x.qi]?.id}`, onclick: (e) => { e.preventDefault(); openQuestion(draft.questions[x.qi]?.id); } }, `soru ${x.qi + 1}: `) : null,
      x.msg,
    );
  box.appendChild(h('ul', { class: 'issues' }, errs.map((x) => item(x, 'err')), warns.map((x) => item(x, 'warn'))));
}

// --------------------------------------------------------------------------- test health (lint)

function runLint() {
  try {
    lastLint = lintQuiz(sanitizeQuiz(draft));
  } catch {
    lastLint = { best: 0, worst: 0, warnings: [] };
  }
  const card = $('.b-health', root);
  if (card) fillHealth(card);
}

function warnItem(w, onPick) {
  const q = w.qi >= 0 ? draft.questions[w.qi] : null;
  const label = q ? `soru ${w.qi + 1}: ` : '';
  const body = [h('span', { class: `lint-dot lint-${w.level}`, 'aria-hidden': 'true' }), label, w.msg];
  if (!q) return h('li', { class: `lint-item lint-${w.level}` }, body);
  return h(
    'li',
    { class: `lint-item lint-${w.level}` },
    h('a', { href: `#q-${q.id}`, onclick: (e) => { e.preventDefault(); if (onPick) onPick(); openQuestion(q.id); } }, body),
  );
}

function healthCard() {
  const card = h('section', { class: 'card b-health', 'aria-live': 'polite' });
  fillHealth(card);
  return card;
}

function fillHealth(card) {
  clear(card);
  const n = draft.questions.length;
  card.appendChild(h('h2', { class: 'b-health-title', text: 'test sağlığı' }));
  if (!n) {
    card.appendChild(h('p', { class: 'small muted', text: 'soru ekleyince burada testin röntgeni çıkacak. (bkz: check-up)' }));
    return;
  }
  const range = h(
    'p',
    { class: 'b-health-range' },
    'bu testte alınabilecek en yüksek uyum ',
    h('b', { class: 'b-health-best', text: `%${lastLint.best}` }),
    ', en düşük ',
    h('b', { class: 'b-health-worst', text: `%${lastLint.worst}` }),
  );
  const bar = h('div', { class: 'b-health-bar', 'aria-hidden': 'true' }, h('span', { class: 'b-health-fill' }));
  const fill = bar.firstChild;
  fill.style.left = `${lastLint.worst}%`;
  fill.style.width = `${Math.max(1, lastLint.best - lastLint.worst)}%`;
  card.append(range, bar);
  const ws = lastLint.warnings.slice().sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1));
  if (!ws.length) {
    card.appendChild(h('p', { class: 'ok small', text: '✓ göze batan bir şey yok' }));
    return;
  }
  const shown = lintAll ? ws : ws.slice(0, 3);
  card.appendChild(h('ul', { class: 'lint-list' }, shown.map((w) => warnItem(w))));
  if (ws.length > 3) {
    card.appendChild(
      h('button', { class: 'btn btn-sm btn-ghost b-health-more', type: 'button', onclick: () => { lintAll = !lintAll; fillHealth(card); } }, lintAll ? 'daha az göster' : `hepsini gör (${ws.length})`),
    );
  }
}

/** Before publishing: show the lint warnings and let the owner go on or fix. -> Promise<boolean> */
function lintConfirm(quiz) {
  let lint;
  try {
    lint = lintQuiz(quiz);
  } catch {
    return Promise.resolve(true);
  }
  lastLint = lint;
  const ws = lint.warnings.filter((w) => w.level === 'warn');
  if (!ws.length) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    const m = modal({
      title: 'yayınlamadan önce bir bak',
      body: [
        h('p', { class: 'small', text: `en yüksek uyum %${lint.best}, en düşük %${lint.worst}. bunlar engel değil, sadece tavsiye:` }),
        h('ul', { class: 'lint-list' }, ws.map((w) => warnItem(w, () => finish(false)))),
      ],
      actions: [
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => finish(false) }, 'düzelteyim'),
        h('button', { class: 'btn btn-publish-anyway', type: 'button', onclick: () => finish(true) }, 'yine de yayınla'),
      ],
      onClose: () => {
        if (!done) {
          done = true;
          resolve(false);
        }
      },
    });
  });
}

// --------------------------------------------------------------------------- small widgets

function vibePicker(value, onPick, { compact = true, allow = [-2, -1, 0, 1, 2, 3] } = {}) {
  const wrap = h('div', { class: `vibes ${compact ? 'vibes-compact' : ''}`, role: 'radiogroup', 'aria-label': 'gizli işaret' });
  for (const v of VIBES.filter((x) => allow.includes(x.v))) {
    const b = h('button', { type: 'button', class: `vibe vibe-${v.key}`, title: `${v.label}: ${v.hint}`, role: 'radio', 'aria-checked': v.v === value ? 'true' : 'false', 'aria-label': v.label }, v.emoji, compact ? null : h('span', { class: 'vibe-l', text: v.label }));
    b.addEventListener('click', () => {
      for (const x of wrap.children) x.setAttribute('aria-checked', x === b ? 'true' : 'false');
      onPick(v.v);
    });
    wrap.appendChild(b);
  }
  return wrap;
}

function importancePicker(q) {
  const wrap = h('div', { class: 'imp', role: 'radiogroup', 'aria-label': 'önem' });
  for (const im of IMPORTANCE) {
    const b = h('button', { type: 'button', class: 'imp-b', role: 'radio', 'aria-checked': im.v === q.importance ? 'true' : 'false', title: im.hint || im.label }, h('span', { class: 'imp-dots', text: im.v ? '●'.repeat(im.v) : '○' }), h('span', { class: 'imp-l', text: im.label }));
    b.addEventListener('click', () => {
      q.importance = im.v;
      for (const x of wrap.children) x.setAttribute('aria-checked', x === b ? 'true' : 'false');
      const li = root.querySelector(`.qc[data-id="${q.id}"]`);
      if (li) li.classList.toggle('is-fun', q.importance === 0);
      touch({ qid: q.id });
    });
    wrap.appendChild(b);
  }
  return wrap;
}

function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { text: label }), input, hint ? h('small', { class: 'muted', text: hint }) : null);
}

function textInput(value, onInput, attrs = {}) {
  const el = h('input', { class: 'input', type: 'text', value: value ?? '', ...attrs });
  el.addEventListener('input', () => onInput(el.value));
  return el;
}

function numInput(value, onInput, { allowEmpty = false, ...attrs } = {}) {
  const el = h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: value ?? '', ...attrs });
  el.addEventListener('input', () => {
    const raw = el.value.trim();
    if (raw === '') {
      if (allowEmpty) onInput(null);
      return;
    }
    const v = Number(raw.replace(',', '.'));
    if (Number.isFinite(v)) onInput(v);
  });
  return el;
}

function toggle(label, checked, onChange, hint) {
  const input = h('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'toggle' }, input, h('span', { class: 'toggle-ui', 'aria-hidden': 'true' }), h('span', { class: 'toggle-l' }, label, hint ? h('small', { class: 'muted', text: hint }) : null));
}

function select(options, value, onChange, attrs = {}) {
  const el = h('select', { class: 'input', ...attrs }, options.map(([v, l]) => h('option', { value: String(v), selected: String(v) === String(value) }, l)));
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

// --------------------------------------------------------------------------- page

function render() {
  clear(root);
  root.appendChild(header());
  root.appendChild(statusBar());
  root.appendChild(generalCard());
  root.appendChild(healthCard());
  root.appendChild(questionsSection());
  root.appendChild(h('section', { class: 'card b-bottom' }, h('h2', { text: 'yayınlamadan önce' }), h('div', { class: 'b-issues' }), h('div', { class: 'cta-row' }, previewBtn(), publishBtn())));
  runValidation();
}

function header() {
  const title = h('input', { class: 'b-title-input', value: draft.title, maxlength: LIMITS.title, placeholder: 'testin başlığı (örn: benimle uyumlu musun?)', 'aria-label': 'test başlığı' });
  title.addEventListener('input', () => {
    draft.title = title.value;
    touch();
  });
  return h(
    'div',
    { class: 'b-head' },
    h('a', { class: 'b-back', href: '/panel', title: 'panele dön' }, '←'),
    title,
    h('div', { class: 'b-head-actions' }, statusEl, previewBtn(true), publishBtn(true)),
  );
}

function previewBtn(small) {
  return h('button', { class: `btn btn-ghost ${small ? 'btn-sm' : ''}`, type: 'button', onclick: preview }, 'önizle');
}
function publishBtn(small) {
  const b = h('button', { class: `btn btn-publish ${small ? 'btn-sm' : ''}`, type: 'button', dataset: { keepText: '' } }, meta.published ? 'güncellemeyi yayınla' : 'yayınla');
  b.addEventListener('click', () => busy(b, publish));
  return b;
}

function statusBar() {
  const bar = h('div', { class: 'b-statusbar' });
  bar.id = 'b-statusbar';
  fillStatusBar(bar);
  return bar;
}
function updateStatusBar() {
  const bar = document.getElementById('b-statusbar');
  if (bar) fillStatusBar(bar);
}
function fillStatusBar(bar) {
  clear(bar);
  const link = `${data.publicUrl}/t/${meta.slug}`;
  if (!meta.published) {
    bar.appendChild(h('span', { class: 'chip chip-draft', text: 'taslak' }));
    bar.appendChild(h('span', { class: 'muted small', text: 'yayınlayınca link aktif olur. otomatik kaydediliyor.' }));
    return;
  }
  bar.appendChild(h('span', { class: `chip ${meta.status === 'closed' ? 'chip-closed' : 'chip-open'}`, text: meta.status === 'closed' ? `kapalı · v${meta.versionNum}` : `yayında · v${meta.versionNum}` }));
  bar.appendChild(h('a', { href: `/t/${meta.slug}`, class: 'small', text: link.replace(/^https?:\/\//, '') }));
  bar.appendChild(h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => toast((await copyText(link)) ? 'link kopyalandı' : 'kopyalanamadı', 'ok') }, 'kopyala'));
  bar.appendChild(h('a', { class: 'btn btn-sm btn-ghost', href: `/panel/test/${meta.id}/sonuclar` }, 'sonuçlar'));
  const st = h('button', { class: 'btn btn-sm btn-ghost', type: 'button' }, meta.status === 'closed' ? 'yeniden aç' : 'çözüme kapat');
  st.addEventListener('click', () =>
    busy(st, async () => {
      try {
        const r = await api('POST', `/api/quizzes/${meta.id}/status`, { status: meta.status === 'closed' ? 'open' : 'closed' });
        meta.status = r.status;
        toast(r.status === 'closed' ? 'test yeni çözümlere kapandı' : 'test tekrar açık', 'ok');
        updateStatusBar();
      } catch (err) {
        toast(err.message, 'error');
      }
    }),
  );
  bar.appendChild(st);
  if (meta.dirty) bar.appendChild(h('span', { class: 'warn-text small', text: 'yayınlanmamış değişiklik var: çözenler hâlâ eski sürümü görüyor.' }));
  const del = h('button', { class: 'btn btn-sm btn-ghost danger-text', type: 'button' }, 'sil');
  del.addEventListener('click', removeQuiz);
  bar.appendChild(del);
}

async function removeQuiz() {
  if (!(await confirmBox('testi sil', 'test herkesten kaldırılır. çözenlerin sonuç kartları açılmaya devam eder. emin misin?', 'sil', true))) return;
  try {
    saveSoon.cancel();
    await api('POST', `/api/quizzes/${meta.id}/status`, { status: 'deleted' });
    savedRev = rev;
    location.href = '/panel';
  } catch (err) {
    toast(err.message, 'error');
  }
}

function generalCard() {
  const s = draft.settings;
  const intro = h('textarea', { class: 'input', rows: 3, maxlength: LIMITS.intro, placeholder: 'kısa bir giriş: ne arıyorsun, nasıl birisin, test ne kadar ciddi? (isteğe bağlı)' });
  intro.value = draft.intro || '';
  intro.addEventListener('input', () => {
    draft.intro = intro.value;
    touch();
  });
  const outro = h('textarea', { class: 'input', rows: 2, maxlength: LIMITS.outro, placeholder: 'testi bitiren herkese gösterilir (isteğe bağlı)' });
  outro.value = s.outro || '';
  outro.addEventListener('input', () => {
    s.outro = outro.value;
    touch();
  });
  const secret = h('textarea', { class: 'input', rows: 2, maxlength: LIMITS.secret, placeholder: 'sadece eşiği geçenler görür. mesela: "bana mesaj at, kahve benden"' });
  secret.value = s.secretText || '';
  secret.addEventListener('input', () => {
    s.secretText = secret.value;
    touch();
  });
  const thOut = h('output', { text: `%${s.secretThreshold}` });
  const th = h('input', { type: 'range', min: 50, max: 100, step: 1, value: s.secretThreshold, class: 'range' });
  th.addEventListener('input', () => {
    s.secretThreshold = Number(th.value);
    thOut.textContent = `%${th.value}`;
    touch();
  });
  const deal = h('div', { class: 'seg', role: 'radiogroup' });
  for (const [k, m] of Object.entries(DEAL_MODES)) {
    const b = h('button', { type: 'button', class: `seg-btn ${s.dealbreakerMode === k ? 'on' : ''}`, title: m.hint }, m.label);
    b.addEventListener('click', () => {
      s.dealbreakerMode = k;
      for (const x of deal.children) x.classList.toggle('on', x === b);
      dealHint.textContent = m.hint;
      touch();
    });
    deal.appendChild(b);
  }
  const dealHint = h('small', { class: 'muted', text: DEAL_MODES[s.dealbreakerMode].hint });

  return h(
    'section',
    { class: 'card b-general' },
    field('giriş yazısı', intro),
    h(
      'details',
      { class: 'sub' },
      h('summary', { text: 'ayarlar' }),
      h('div', { class: 'settings' },
        h('div', { class: 'field' }, h('span', { text: '⛔ kırmızı çizgi ne kadar sert?' }), deal, dealHint),
        toggle('cevapları görebileyim', s.ownerSeesAnswers, (v) => { s.ownerSeesAnswers = v; touch(); }, 'çözene başlamadan önce söylenir. kapalıysa sadece toplam uyumu görürsün.'),
        toggle('soruların sırasını karıştır', s.shuffleQuestions, (v) => { s.shuffleQuestions = v; touch(); }, 'herkese farklı sırada gelir'),
        toggle('kırmızı çizgi ipucu', s.showDealbreakerHint, (v) => { s.showDealbreakerHint = v; touch(); }, 'sonuçta "en az bir kırmızı çizgiye bastın" yazar (kaç tane ve hangisi olduğunu söylemez)'),
        toggle('sıralamayı göster', s.showRank, (v) => { s.showRank = v; touch(); }, 'çözen "23 kişi içinde 4." gibi yerini görür'),
        toggle('keşfet\'te göster', s.listed, (v) => { s.listed = v; touch(); }, 'kapalıysa sadece linki olan bulur'),
        field('bitiş notu', outro),
        h('div', { class: 'field' }, h('span', null, '🔒 kilitli mesaj · eşik ', thOut), secret, th),
      ),
    ),
  );
}

// --------------------------------------------------------------------------- questions

function questionsSection() {
  const list = h('ol', { class: 'qcards' });
  draft.questions.forEach((q, i) => list.appendChild(questionCard(q, i)));
  const add = h('div', { class: 'b-add' });
  for (const [t, info] of Object.entries(TYPES)) {
    add.appendChild(h('button', { type: 'button', class: 'add-btn', title: info.hint, onclick: () => addQuestion(blankQuestion(t)) }, h('span', { class: 'add-ico', text: info.icon }), info.label));
  }
  add.appendChild(h('button', { type: 'button', class: 'add-btn add-bank', onclick: openBank }, h('span', { class: 'add-ico', text: '🧺' }), 'hazır sorular'));
  return h(
    'section',
    { class: 'b-questions' },
    h('div', { class: 'b-q-head' }, h('h2', null, 'sorular ', h('span', { class: 'muted', id: 'q-count', text: `(${draft.questions.length}/${LIMITS.questions})` })), h('p', { class: 'muted small', text: '🔒 önemi ve işaretleri sadece sen görürsün. çözen sadece soruyu, notu ve seçenekleri görür.' })),
    list,
    draft.questions.length ? null : h('div', { class: 'empty' }, h('p', { text: 'henüz soru yok. aşağıdan ekle ya da hazır sorulara göz at.' })),
    add,
  );
}

function addQuestion(q) {
  if (draft.questions.length >= LIMITS.questions) return toast(`en fazla ${LIMITS.questions} soru`, 'error');
  draft.questions.push(q);
  expanded.add(q.id);
  rerenderList();
  touch();
  setTimeout(() => openQuestion(q.id, true), 30);
}

function rerenderList() {
  const sec = root.querySelector('.b-questions');
  if (sec) sec.replaceWith(questionsSection());
  runValidation();
}

function openQuestion(id, focus) {
  if (!id) return;
  expanded.add(id);
  const li = root.querySelector(`.qc[data-id="${id}"]`);
  if (!li) return;
  rerenderQuestion(id);
  const el = root.querySelector(`.qc[data-id="${id}"]`);
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (focus) el.querySelector('.qc-prompt-input')?.focus({ preventScroll: true });
}

function rerenderQuestion(id) {
  const li = root.querySelector(`.qc[data-id="${id}"]`);
  const i = draft.questions.findIndex((q) => q.id === id);
  if (!li || i < 0) return;
  const active = document.activeElement;
  const fk = active && li.contains(active) ? active.dataset.fk : null;
  const sel = fk && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  const fresh = questionCard(draft.questions[i], i);
  li.replaceWith(fresh);
  if (fk) {
    const el = fresh.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      if (sel && el.setSelectionRange) {
        try {
          el.setSelectionRange(sel[0], sel[1]);
        } catch {
          // not a text input
        }
      }
    }
  }
  runValidation();
}

function summary(q) {
  const t = TYPES[q.type];
  return [
    h('span', { class: 'qc-type', title: t.label, text: t.icon }),
    h('span', { class: 'qc-prompt', text: q.prompt || '(soru metni yok)' }),
    h('span', { class: 'qc-tags' }, h('span', { class: 'qc-imp', title: IMPORTANCE[q.importance].label, text: q.importance ? '●'.repeat(q.importance) : 'eğlence' }), q.timeLimit ? h('span', { class: 'qc-timer', text: `⏱${q.timeLimit}` }) : null),
  ];
}

function refreshHead(qid) {
  const li = root.querySelector(`.qc[data-id="${qid}"]`);
  const q = draft.questions.find((x) => x.id === qid);
  if (!li || !q) return;
  const head = li.querySelector('.qc-sum');
  clear(head);
  for (const n of summary(q)) head.appendChild(n);
}

function questionCard(q, i) {
  const isOpen = expanded.has(q.id);
  const li = h('li', { class: `qc ${isOpen ? 'is-open' : ''} ${q.importance === 0 ? 'is-fun' : ''}`, dataset: { id: q.id }, id: `q-${q.id}` });
  const headBtn = h('button', { type: 'button', class: 'qc-head', 'aria-expanded': isOpen ? 'true' : 'false' }, h('span', { class: 'qc-n', text: String(i + 1) }), h('span', { class: 'qc-sum' }, summary(q)));
  headBtn.addEventListener('click', () => {
    if (expanded.has(q.id)) expanded.delete(q.id);
    else expanded.add(q.id);
    rerenderQuestion(q.id);
  });
  const tools = h(
    'div',
    { class: 'qc-tools' },
    h('button', { type: 'button', class: 'icon-btn', title: 'yukarı', 'aria-label': 'yukarı taşı', disabled: i === 0, onclick: () => move(i, -1) }, '▲'),
    h('button', { type: 'button', class: 'icon-btn', title: 'aşağı', 'aria-label': 'aşağı taşı', disabled: i === draft.questions.length - 1, onclick: () => move(i, 1) }, '▼'),
    h('button', { type: 'button', class: 'icon-btn', title: 'çoğalt', 'aria-label': 'soruyu çoğalt', onclick: () => duplicate(i) }, '⧉'),
    h('button', { type: 'button', class: 'icon-btn danger-text', title: 'sil', 'aria-label': 'soruyu sil', onclick: () => removeQuestion(i) }, '🗑'),
  );
  li.appendChild(h('div', { class: 'qc-bar' }, headBtn, tools));
  if (isOpen) li.appendChild(editor(q));
  return li;
}

function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= draft.questions.length) return;
  [draft.questions[i], draft.questions[j]] = [draft.questions[j], draft.questions[i]];
  rerenderList();
  touch();
}

function duplicate(i) {
  if (draft.questions.length >= LIMITS.questions) return toast(`en fazla ${LIMITS.questions} soru`, 'error');
  const c = cloneQuestion(draft.questions[i]);
  draft.questions.splice(i + 1, 0, c);
  expanded.add(c.id);
  rerenderList();
  touch();
}

async function removeQuestion(i) {
  const q = draft.questions[i];
  if ((q.prompt || (q.options && q.options.some((o) => o.label))) && !(await confirmBox('soruyu sil', `"${q.prompt || 'bu soru'}" silinsin mi?`, 'sil', true))) return;
  draft.questions.splice(i, 1);
  expanded.delete(q.id);
  rerenderList();
  touch();
}

// --------------------------------------------------------------------------- editor

function editor(q) {
  const prompt = textInput(q.prompt, (v) => { q.prompt = v; touch({ qid: q.id }); }, { class: 'input qc-prompt-input', maxlength: LIMITS.prompt, placeholder: 'soru (örn: boyun kaç?)', 'data-fk': 'prompt' });
  const note = textInput(q.note, (v) => { q.note = v; touch(); }, { maxlength: LIMITS.note, placeholder: 'açıklama / espri (isteğe bağlı, çözen görür)', 'data-fk': 'note' });
  const limits = TIME_LIMITS.includes(q.timeLimit) ? TIME_LIMITS : [...TIME_LIMITS, q.timeLimit].sort((a, b) => a - b);
  const time = select(
    limits.map((t) => [t, t ? `${t} sn` : 'süre yok']),
    q.timeLimit,
    (v) => { q.timeLimit = Number(v); touch({ qid: q.id }); },
    { 'aria-label': 'süre' },
  );
  const typeSel = select(
    Object.entries(TYPES).map(([k, t]) => [k, `${t.icon} ${t.label}`]),
    q.type,
    (v) => changeType(q, v),
    { 'aria-label': 'soru tipi' },
  );
  let body;
  if (q.type === 'single' || q.type === 'multi') body = optionsEditor(q);
  else if (q.type === 'number') body = numberEditor(q);
  else if (q.type === 'rank') body = rankEditor(q);
  else body = textEditor(q);
  return h(
    'div',
    { class: 'qc-body' },
    field('soru', prompt),
    field('not', note),
    h('div', { class: 'row2' }, field('tip', typeSel), field('süre', time, 'zeka/meme sorularında google\'a bakmasın')),
    h('div', { class: 'field' }, h('span', null, 'önem ', h('small', { class: 'muted', text: '🔒 gizli' })), importancePicker(q)),
    body,
    h('ul', { class: 'qc-issues' }),
  );
}

function changeType(q, type) {
  if (type === q.type) return;
  const fresh = blankQuestion(type);
  fresh.id = q.id;
  fresh.prompt = q.prompt;
  fresh.note = q.note;
  fresh.importance = q.importance;
  fresh.timeLimit = q.timeLimit;
  badScale.delete(q.id);
  goodScale.delete(q.id);
  anchorScale.delete(q.id);
  if (q.options && fresh.options && (type === 'single' || type === 'multi' || type === 'rank')) {
    fresh.options = q.options.slice(0, LIMITS.options[type][1]).map((o) => ({ ...o, vibe: type === 'rank' ? 0 : o.vibe }));
    while (fresh.options.length < LIMITS.options[type][0]) fresh.options.push({ id: uid('o'), label: '', emoji: '', vibe: 0 });
  }
  const i = draft.questions.indexOf(q);
  draft.questions[i] = fresh;
  rerenderQuestion(q.id);
  touch({ qid: q.id });
}

function optionRow(q, o, idx, onStructure) {
  const emoji = textInput(o.emoji, (v) => { o.emoji = v; touch(); }, { class: 'input opt-emoji-in', maxlength: LIMITS.emoji, placeholder: '🙂', 'aria-label': 'emoji', 'data-fk': `oe-${o.id}` });
  const label = textInput(o.label, (v) => { o.label = v; touch(); }, { maxlength: LIMITS.option, placeholder: `seçenek ${idx + 1}`, 'aria-label': 'seçenek', 'data-fk': `ol-${o.id}` });
  label.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const list = q.options;
      const max = LIMITS.options[q.type][1];
      if (idx === list.length - 1 && list.length < max) {
        const n = { id: uid('o'), label: '', emoji: '', vibe: 0 };
        list.push(n);
        onStructure(`ol-${n.id}`);
      }
    }
  });
  const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'seçeneği sil', title: 'sil', onclick: () => { q.options.splice(idx, 1); onStructure(); } }, '✕');
  const parts = [emoji, label];
  if (q.type !== 'rank') {
    const vp = vibePicker(o.vibe, (v) => { o.vibe = v; touch(); });
    parts.push(vp);
  }
  if (q.type === 'rank' || q.keepOrder) {
    parts.push(
      h('span', { class: 'opt-move' },
        h('button', { type: 'button', class: 'icon-btn', disabled: idx === 0, 'aria-label': 'yukarı', onclick: () => { [q.options[idx - 1], q.options[idx]] = [q.options[idx], q.options[idx - 1]]; onStructure(); } }, '▲'),
        h('button', { type: 'button', class: 'icon-btn', disabled: idx === q.options.length - 1, 'aria-label': 'aşağı', onclick: () => { [q.options[idx + 1], q.options[idx]] = [q.options[idx], q.options[idx + 1]]; onStructure(); } }, '▼'),
      ),
    );
  }
  parts.push(del);
  return h('li', { class: `optrow ${q.type === 'rank' ? 'optrow-rank' : ''}` }, q.type === 'rank' ? h('span', { class: 'rank-n', text: String(idx + 1) }) : null, parts);
}

function optionsList(q) {
  const ul = h('ul', { class: 'optlist' });
  const onStructure = (focusKey) => {
    if (q.type === 'multi') {
      // keep the pick limits inside the option count so the editor shows what gets published
      const n = q.options.length;
      q.minPicks = Math.min(q.minPicks || 0, n);
      if (q.maxPicks) q.maxPicks = Math.min(q.maxPicks, n);
    }
    rerenderQuestion(q.id);
    touch();
    if (focusKey) setTimeout(() => root.querySelector(`.qc[data-id="${q.id}"] [data-fk="${CSS.escape(focusKey)}"]`)?.focus());
  };
  q.options.forEach((o, i) => ul.appendChild(optionRow(q, o, i, onStructure)));
  const max = LIMITS.options[q.type][1];
  const add = h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: q.options.length >= max }, '+ seçenek');
  add.addEventListener('click', () => {
    const n = { id: uid('o'), label: '', emoji: '', vibe: 0 };
    q.options.push(n);
    onStructure(`ol-${n.id}`);
  });
  const bulk = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, 'toplu ekle');
  bulk.addEventListener('click', () => bulkAdd(q, onStructure));
  return h('div', null, ul, h('div', { class: 'cta-row' }, add, bulk, q.type !== 'rank' ? h('span', { class: 'muted small', text: `${q.options.length}/${max}` }) : null));
}

function bulkAdd(q, onStructure) {
  const ta = h('textarea', { class: 'input', rows: 8, placeholder: 'her satıra bir seçenek\nsezen aksu\nduman\nezhel\n…' });
  const m = modal({
    title: 'toplu seçenek ekle',
    body: [h('p', { class: 'muted small', text: 'her satır bir seçenek olur. başına emoji koyarsan emoji olarak alınır.' }), ta],
    actions: [
      h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'vazgeç'),
      h('button', {
        class: 'btn',
        onclick: () => {
          const max = LIMITS.options[q.type][1];
          // drop empty placeholders first
          q.options = q.options.filter((o) => o.label || o.emoji);
          for (const raw of ta.value.split('\n')) {
            const line = raw.trim();
            if (!line || q.options.length >= max) continue;
            const em = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*(.*)$/u.exec(line);
            q.options.push({ id: uid('o'), emoji: em ? em[1] : '', label: (em ? em[2] : line).slice(0, LIMITS.option), vibe: 0 });
          }
          m.close();
          onStructure();
        },
      }, 'ekle'),
    ],
  });
}

/** Pick-limit field: blank means 0 (none); shows the stored value again after editing. */
function pickInput(value, onInput, stored, attrs) {
  const el = numInput(value, onInput, { allowEmpty: true, ...attrs });
  el.addEventListener('change', () => {
    el.value = String(stored());
  });
  return el;
}

function optionsEditor(q) {
  const parts = [h('div', { class: 'field' }, h('span', null, 'seçenekler ', h('small', { class: 'muted', text: 'her birini gizlice işaretle: ⛔ 🚩 😐 💚 💖 🌟' })), optionsList(q))];
  parts.push(
    toggle('sırayı karıştırma', q.keepOrder, (v) => { q.keepOrder = v; rerenderQuestion(q.id); touch(); }, 'seçenekler bir ölçekse (hiç → her gün) aç. kapalıyken herkese karışık sırada gelir.'),
  );
  if (q.type === 'multi') {
    const n = q.options.length;
    parts.push(
      h(
        'div',
        { class: 'row3' },
        field('en az', pickInput(q.minPicks || '', (v) => { q.minPicks = v === null ? 0 : Math.max(0, Math.min(n, Math.round(v))); touch({ qid: q.id }); }, () => q.minPicks || '', { placeholder: '0', 'data-fk': 'minp' })),
        field('en fazla', pickInput(q.maxPicks || '', (v) => { q.maxPicks = v === null ? 0 : Math.max(0, Math.min(n, Math.round(v))); touch({ qid: q.id }); }, () => q.maxPicks || '', { placeholder: 'sınırsız', 'data-fk': 'maxp' })),
        h('div', { class: 'field' }, h('span', { text: 'hiçbirini seçmezse' }), vibePicker(q.noneVibe, (v) => { q.noneVibe = v; touch(); })),
      ),
    );
    parts.push(h('p', { class: 'muted small', text: 'çoklu seçimde çözenin seçtikleri toplanır: 💖 🌟 +2, 💚 +1, 😐 0, 🚩 -1, ⛔ -3. ⛔ seçmek ayrıca kırmızı çizgi sayılır; iyi seçimlerle kapanmaz.' }));
  }
  parts.push(
    h('div', { class: 'cta-row' },
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { q.options.forEach((o) => (o.vibe = 0)); rerenderQuestion(q.id); touch(); } }, 'hepsini nötr yap'),
    ),
  );
  return h('div', { class: 'qc-type-body' }, parts);
}

function rankEditor(q) {
  return h(
    'div',
    { class: 'qc-type-body' },
    h('div', { class: 'field' }, h('span', null, 'maddeler ', h('small', { class: 'muted', text: 'bu sıra senin ideal sıran (en üst = 1.). çözene karışık gelir.' })), optionsList(q)),
    h('p', { class: 'muted small', text: 'çözenin sırası seninkine ne kadar yakınsa puan o kadar yüksek (tam aynıysa 100).' }),
  );
}

// ------------------------------------------------------------------ number

function timeInput(value, q, onValue, fk) {
  const el = h('input', { class: 'input', type: 'time', step: 60 * Math.max(1, Math.round(q.step)), value: fmtTime(value), 'data-fk': fk });
  el.addEventListener('input', () => {
    if (!el.value) return;
    const [hh, mm] = el.value.split(':').map(Number);
    let v = hh * 60 + mm;
    onValue(v);
  });
  return el;
}

const UPPER = new Set(['max', 'ihi', 'zhi']);
const scaleSnap = (q) => ({ min: q.min, max: q.max, step: q.step, ideal: [...q.ideal], zero: [...q.zero] });

/**
 * Time inputs give 00:00-23:59. Place a time of day on the scale: starting from
 * the edited value's own day offset, a value below the scale start (or, for upper
 * bounds, equal to it) means the next day; spans stay within 24 hours.
 */
function liftTime(v, old, base, upper) {
  let x = v + 1440 * Math.max(0, Math.floor((Number(old) || 0) / 1440));
  while (upper ? x <= base : x < base) x += 1440;
  while (upper ? x - 1440 > base : x - 1440 >= base) x -= 1440;
  return x;
}

/** What is wrong with a number question as typed, or '' when it is fine. */
function scaleProblem(q) {
  const ok = (x) => typeof x === 'number' && Number.isFinite(x);
  if (![q.min, q.max, q.step, ...q.ideal, ...q.zero].every(ok)) return 'sayıları kontrol et';
  if (q.min > q.max) return 'en düşük en yüksekten büyük olamaz';
  if (q.min === q.max) return 'en düşük ile en yüksek aynı olamaz';
  if (q.step <= 0) return 'adım 0’dan büyük olmalı';
  if (q.step > q.max - q.min) return 'adım, en düşük ile en yüksek arasındaki farktan büyük olamaz';
  if ((q.max - q.min) / q.step > LIMITS.steps) return `adım çok küçük: en fazla ${LIMITS.steps} adım olabilir`;
  if (q.ideal[0] > q.ideal[1]) return 'ideal: en az, en çoktan büyük olamaz';
  if (q.ideal[0] < q.min || q.ideal[1] > q.max) return 'ideal aralık ölçeğin dışına taşıyor';
  if (q.zero[0] < q.min || q.zero[1] > q.max) return 'kırmızı çizgiler ölçeğin içinde olmalı';
  if (q.zero[0] > q.ideal[0]) return 'alt kırmızı çizgi idealin üstünde olamaz';
  if (q.zero[1] < q.ideal[1]) return 'üst kırmızı çizgi idealin altında olamaz';
  return '';
}

/**
 * The scale went from prev to q.min..q.max: keep ideal and red lines if they
 * still fit, otherwise move them proportionally (never squash them to a point).
 */
function refitScale(q, prev) {
  const vals = [...q.ideal, ...q.zero];
  if (vals.every((v) => v >= q.min && v <= q.max)) return;
  const span = prev.max - prev.min || 1;
  const f = (v) => q.min + ((v - prev.min) / span) * (q.max - q.min);
  q.ideal = prev.ideal.map(f);
  q.zero = prev.zero.map(f);
}

function numberEditor(q) {
  const isTime = q.display === 'time';
  const curve = h('div', { class: 'curve-wrap' });
  const errEl = h('p', { class: 'b-field-err', role: 'alert', text: badScale.get(q.id) || '' });
  errEl.hidden = !badScale.has(q.id);
  if (!badScale.has(q.id)) goodScale.set(q.id, scaleSnap(q));
  if (!anchorScale.has(q.id) && !badScale.has(q.id)) anchorScale.set(q.id, scaleSnap(q));
  const redraw = () => {
    clear(curve);
    if (!scaleProblem(q)) curve.appendChild(curveSvg(sanitizeQuestion(q)));
  };
  const upd = (fn) => (v) => {
    fn(v);
    redraw();
    touch();
  };
  const showErr = (msg) => {
    errEl.textContent = msg;
    errEl.hidden = !msg;
  };
  // runs on 'change': never swap or clamp what the creator typed; flag it instead
  const commit = (fk) => {
    const isScale = fk === 'min' || fk === 'max' || fk === 'step';
    // scale edits start again from the ideal and red lines the creator set, so
    // a passing value (06:00 -> 07:00 -> 06:00) doesn't wear them down
    const anchor = (isScale && anchorScale.get(q.id)) || goodScale.get(q.id) || scaleSnap(q);
    const relift = (pair) => [liftTime(pair[0] % 1440, 0, q.min, false), liftTime(pair[1] % 1440, 0, q.min, true)];
    if (isTime && fk === 'min') q.max = liftTime(q.max % 1440, 0, q.min, true); // keeps its time of day, after the new start
    const scaleOnly = { ...q, ideal: [q.min, q.min], zero: [q.min, q.max] };
    const scaleErr = scaleProblem(scaleOnly);
    if (!scaleErr && isScale) {
      q.ideal = isTime ? relift(anchor.ideal) : [...anchor.ideal];
      q.zero = isTime ? relift(anchor.zero) : [...anchor.zero];
      refitScale(q, anchor);
    }
    const msg = scaleErr || scaleProblem(q);
    if (msg) {
      badScale.set(q.id, msg);
      showErr(msg);
      redraw();
      touch({ qid: q.id });
      return;
    }
    const wasBad = badScale.delete(q.id);
    const s = sanitizeQuestion(q, new Set(), new Set());
    const changed = ['min', 'max', 'step'].some((k) => s[k] !== q[k]) || s.ideal.some((v, i) => v !== q.ideal[i]) || s.zero.some((v, i) => v !== q.zero[i]);
    Object.assign(q, { min: s.min, max: s.max, step: s.step, ideal: s.ideal, zero: s.zero });
    goodScale.set(q.id, scaleSnap(q));
    if (!isScale) anchorScale.set(q.id, scaleSnap(q));
    if (changed || wasBad || fk === 'min' || fk === 'max') {
      rerenderQuestion(q.id);
      touch({ qid: q.id });
    }
  };
  const numF = (label, get, set, fk, hint) => {
    const input =
      isTime && fk !== 'step'
        ? timeInput(get(), q, (v) => upd(set)(fk === 'min' ? v : liftTime(v, get(), q.min, UPPER.has(fk))), fk)
        : numInput(get(), upd(set), { 'data-fk': fk });
    input.addEventListener('change', () => commit(fk));
    if (badScale.has(q.id)) input.setAttribute('aria-invalid', 'true');
    return field(label, input, hint);
  };

  const scale = h(
    'div',
    { class: 'row4' },
    numF('en düşük', () => q.min, (v) => (q.min = v), 'min'),
    numF('en yüksek', () => q.max, (v) => (q.max = v), 'max'),
    numF(isTime ? 'adım (dk)' : 'adım', () => q.step, (v) => (q.step = v), 'step'),
    isTime ? null : field('birim', textInput(q.unit, (v) => { q.unit = v; redraw(); touch(); }, { maxlength: LIMITS.unit, placeholder: 'cm, kg, yaş…', 'data-fk': 'unit' })),
  );
  const ideal = h('div', { class: 'row2' }, numF('💖 ideal: en az', () => q.ideal[0], (v) => (q.ideal[0] = v), 'ilo'), numF('💖 ideal: en fazla', () => q.ideal[1], (v) => (q.ideal[1] = v), 'ihi'));
  const zero = h(
    'div',
    { class: 'row2' },
    h('div', null, numF('alt kırmızı çizgi', () => q.zero[0], (v) => (q.zero[0] = v), 'zlo', 'burada puan 0'), toggle('altı direkt ⛔', q.hardLo, (v) => { q.hardLo = v; redraw(); touch(); })),
    h('div', null, numF('üst kırmızı çizgi', () => q.zero[1], (v) => (q.zero[1] = v), 'zhi', 'burada puan 0'), toggle('üstü direkt ⛔', q.hardHi, (v) => { q.hardHi = v; redraw(); touch(); })),
  );
  const ui = h(
    'div',
    { class: 'row2' },
    field('çözen nasıl girsin?', select([['slider', 'kaydırıcı'], ['input', 'kutuya yazsın']], q.ui, (v) => { q.ui = v; rerenderQuestion(q.id); touch(); })),
    field('gösterim', select([['number', 'sayı'], ['time', 'saat (ss:dd)']], q.display, (v) => {
      const was = q.display;
      q.display = v;
      badScale.delete(q.id);
      goodScale.delete(q.id);
      anchorScale.delete(q.id);
      if (v === 'time' && q.max <= 1440 && q.max - q.min < 120) Object.assign(q, { min: 1200, max: 1800, step: 15, ideal: [1380, 1500], zero: [1260, 1680], unit: '' });
      if (v === 'number' && was === 'time') Object.assign(q, { min: 0, max: 10, step: 1, ideal: [4, 6], zero: [1, 9] });
      rerenderQuestion(q.id);
      touch();
    })),
  );
  const labels =
    q.ui === 'slider'
      ? h('div', { class: 'row2' },
          field('sol uç yazısı', textInput(q.leftLabel, (v) => { q.leftLabel = v; touch(); }, { maxlength: LIMITS.label, placeholder: 'örn: hiç', 'data-fk': 'll' })),
          field('sağ uç yazısı', textInput(q.rightLabel, (v) => { q.rightLabel = v; touch(); }, { maxlength: LIMITS.label, placeholder: 'örn: her gün', 'data-fk': 'rl' })),
        )
      : null;
  redraw();
  return h('div', { class: 'qc-type-body' }, ui, scale, errEl, labels, h('h4', { class: 'sub-h', text: 'puanlama' }), ideal, zero, curve, h('p', { class: 'muted small', text: 'ideal aralıkta tam puan; kırmızı çizgiye doğru puan yumuşakça düşer. "direkt ⛔" işaretliyse çizginin ötesi kırmızı çizgi sayılır.' }));
}

function curveSvg(q) {
  const W = 600;
  const H = 150;
  const pad = 26;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'curve');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'puan eğrisi');
  const X = (v) => pad + ((v - q.min) / (q.max - q.min || 1)) * (W - 2 * pad);
  const Y = (s) => H - pad - s * (H - 2 * pad);
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text !== undefined) n.textContent = text;
    svg.appendChild(n);
    return n;
  };
  if (q.hardLo && q.zero[0] > q.min) el('rect', { x: X(q.min), y: pad - 8, width: X(q.zero[0]) - X(q.min), height: H - 2 * pad + 8, class: 'c-deal' });
  if (q.hardHi && q.zero[1] < q.max) el('rect', { x: X(q.zero[1]), y: pad - 8, width: X(q.max) - X(q.zero[1]), height: H - 2 * pad + 8, class: 'c-deal' });
  el('rect', { x: X(q.ideal[0]), y: pad - 8, width: Math.max(2, X(q.ideal[1]) - X(q.ideal[0])), height: H - 2 * pad + 8, class: 'c-ideal' });
  el('line', { x1: pad, y1: Y(0), x2: W - pad, y2: Y(0), class: 'c-axis' });
  const pts = [];
  const N = 160;
  for (let k = 0; k <= N; k++) {
    const v = q.min + ((q.max - q.min) * k) / N;
    pts.push(`${X(v).toFixed(1)},${Y(numberScore(q, v).score).toFixed(1)}`);
  }
  el('polyline', { points: pts.join(' '), class: 'c-line' });
  for (const v of [q.zero[0], q.zero[1]]) el('line', { x1: X(v), y1: pad - 8, x2: X(v), y2: H - pad, class: 'c-zero' });
  const lab = (v, anchor) => el('text', { x: X(v), y: H - 6, 'text-anchor': anchor, class: 'c-lab' }, fmtNumber(q, v));
  lab(q.min, 'start');
  lab(q.max, 'end');
  if (X(q.ideal[0]) - X(q.min) > 40) lab(q.ideal[0], 'middle');
  if (X(q.max) - X(q.ideal[1]) > 40 && X(q.ideal[1]) - X(q.ideal[0]) > 40) lab(q.ideal[1], 'middle');
  el('text', { x: (X(q.ideal[0]) + X(q.ideal[1])) / 2, y: 16, 'text-anchor': 'middle', class: 'c-tag' }, '💖 ideal');
  if (q.hardLo && q.zero[0] > q.min) el('text', { x: (X(q.min) + X(q.zero[0])) / 2, y: 16, 'text-anchor': 'middle', class: 'c-tag' }, '⛔');
  if (q.hardHi && q.zero[1] < q.max) el('text', { x: (X(q.zero[1]) + X(q.max)) / 2, y: 16, 'text-anchor': 'middle', class: 'c-tag' }, '⛔');
  return svg;
}

// ------------------------------------------------------------------ text

const TEXT_PRESETS = [
  { label: 'bilsin', right: 2, wrong: -1, hint: 'bilen tam puan, bilemeyen red flag' },
  { label: 'tuzak: bilmesin', right: -1, wrong: 1, hint: 'nerd sevmiyorsan: bilen kaybeder' },
  { label: 'bilirse altın', right: 3, wrong: 0, hint: 'az bilinen meme: bilen bonus kapar' },
  { label: 'bilmezse ⛔', right: 2, wrong: -2, hint: 'bunu bilmeyenle olmaz' },
];

function textEditor(q) {
  const answersUl = h('ul', { class: 'anslist' });
  const drawAnswers = () => {
    clear(answersUl);
    q.answers.forEach((a, i) => {
      const inp = textInput(a, (v) => { q.answers[i] = v; touch(); runTest(); }, { maxlength: LIMITS.answer, placeholder: 'kabul edilen cevap', 'data-fk': `ans-${i}` });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (q.answers.length < LIMITS.answers) {
            q.answers.push('');
            drawAnswers();
            answersUl.querySelector(`[data-fk="ans-${q.answers.length - 1}"]`)?.focus();
          }
        }
      });
      answersUl.appendChild(h('li', { class: 'ansrow' }, inp, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'cevabı sil', onclick: () => { q.answers.splice(i, 1); drawAnswers(); touch(); runTest(); } }, '✕')));
    });
  };
  if (!q.answers.length) q.answers.push('');
  drawAnswers();
  const addAns = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '+ cevap');
  addAns.addEventListener('click', () => {
    if (q.answers.length >= LIMITS.answers) return;
    q.answers.push('');
    drawAnswers();
    answersUl.lastChild?.querySelector('input')?.focus();
  });

  const modeHint = h('small', { class: 'muted', text: MATCH_MODES[q.match].hint });
  const tolWrap = h('div');
  const drawTol = () => {
    clear(tolWrap);
    if (q.match === 'fuzzy') {
      const out = h('output', { text: `%${Math.round((q.tolerance || 0.8) * 100)}` });
      const r = h('input', { type: 'range', min: 0.6, max: 1, step: 0.05, value: q.tolerance || 0.8, class: 'range' });
      r.addEventListener('input', () => { q.tolerance = Number(r.value); out.textContent = `%${Math.round(q.tolerance * 100)}`; touch(); runTest(); });
      tolWrap.appendChild(h('div', { class: 'field' }, h('span', null, 'benzerlik eşiği ', out), r, h('small', { class: 'muted', text: 'düşük = daha affedici' })));
    } else if (q.match === 'number') {
      tolWrap.appendChild(field('tolerans (±)', numInput(q.tolerance || 0, (v) => { q.tolerance = Math.max(0, v); touch(); runTest(); }, { 'data-fk': 'tol' }), 'örn: 0 = tam o sayı; 2 = iki eksiği de fazlası da olur'));
    }
  };
  drawTol();
  const mode = select(Object.entries(MATCH_MODES).map(([k, m]) => [k, m.label]), q.match, (v) => {
    q.match = v;
    q.tolerance = v === 'fuzzy' ? 0.8 : 0;
    modeHint.textContent = MATCH_MODES[v].hint;
    drawTol();
    touch();
    runTest();
  });

  const vr = h('div');
  const drawVibes = () => {
    clear(vr);
    vr.appendChild(h('div', { class: 'row2' },
      h('div', { class: 'field' }, h('span', { text: 'bilirse' }), vibePicker(q.vibeRight, (v) => { q.vibeRight = v; touch(); })),
      h('div', { class: 'field' }, h('span', { text: 'bilemezse / süre biterse' }), vibePicker(q.vibeWrong, (v) => { q.vibeWrong = v; touch(); })),
    ));
  };
  drawVibes();
  const presets = h('div', { class: 'cta-row' }, TEXT_PRESETS.map((p) => h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: p.hint, onclick: () => { q.vibeRight = p.right; q.vibeWrong = p.wrong; drawVibes(); touch(); } }, p.label)));

  const tester = h('input', { class: 'input', placeholder: 'bir cevap dene…', 'data-fk': 'tester' });
  const testOut = h('span', { class: 'test-out' });
  const runTest = () => {
    if (!tester.value.trim()) {
      testOut.textContent = '';
      testOut.className = 'test-out';
      return;
    }
    const ok = matchText(sanitizeQuestion(q), tester.value);
    testOut.textContent = ok ? '✓ kabul edilir' : '✗ kabul edilmez';
    testOut.className = `test-out ${ok ? 'ok' : 'no'}`;
  };
  tester.addEventListener('input', runTest);

  return h(
    'div',
    { class: 'qc-type-body' },
    h('div', { class: 'field' }, h('span', null, 'kabul edilen cevaplar ', h('small', { class: 'muted', text: '(farklı yazılışlarını da ekle)' })), answersUl, addAns),
    h('div', { class: 'row2' }, field('eşleşme', mode, null), field('ipucu yazısı', textInput(q.placeholder, (v) => { q.placeholder = v; touch(); }, { maxlength: LIMITS.placeholder, placeholder: 'örn: kuruş cinsinden', 'data-fk': 'ph' }))),
    modeHint,
    tolWrap,
    h('h4', { class: 'sub-h', text: 'puanlama' }),
    presets,
    vr,
    h('div', { class: 'field tester' }, h('span', { text: 'eşleşmeyi dene' }), h('div', { class: 'tester-row' }, tester, testOut)),
  );
}

// --------------------------------------------------------------------------- bank

function openBank() {
  let cat = 'all';
  let term = '';
  const list = h('ul', { class: 'bank' });
  const draw = () => {
    clear(list);
    const t = term.toLocaleLowerCase('tr');
    const items = BANK.filter((b) => (cat === 'all' || b.category === cat) && (!t || b.q.prompt.toLocaleLowerCase('tr').includes(t) || (b.tags || []).some((x) => x.includes(t))));
    if (!items.length) list.appendChild(h('li', { class: 'muted', text: 'bulunamadı' }));
    for (const b of items) {
      const added = draft.questions.some((q) => q.prompt === b.q.prompt);
      const btn = h('button', { type: 'button', class: 'btn btn-sm', disabled: added }, added ? 'eklendi' : 'ekle');
      btn.addEventListener('click', () => {
        if (draft.questions.length >= LIMITS.questions) return toast(`en fazla ${LIMITS.questions} soru`, 'error');
        const used = new Set(draft.questions.map((q) => q.id));
        const usedOpt = new Set(draft.questions.flatMap((q) => (q.options || []).map((o) => o.id)));
        const q = fromTemplate(b, used, usedOpt);
        draft.questions.push(q);
        btn.textContent = 'eklendi';
        btn.disabled = true;
        rerenderList();
        touch();
        toast('eklendi: işaretlerini kendine göre ayarla', 'ok', 2000);
      });
      const t2 = TYPES[b.q.type];
      list.appendChild(
        h('li', { class: 'bank-item' },
          h('div', { class: 'bank-main' },
            h('p', { class: 'bank-q', text: b.q.prompt }),
            h('p', { class: 'bank-meta small muted' }, `${t2.icon} ${t2.label}`, b.q.timeLimit ? ` · ⏱${b.q.timeLimit}` : '', (b.tags || []).length ? ` · ${b.tags.join(', ')}` : '', b.q.options ? ` · ${b.q.options.slice(0, 4).map((o) => o.label).join(', ')}${b.q.options.length > 4 ? '…' : ''}` : ''),
          ),
          btn,
        ),
      );
    }
  };
  const tabs = h('div', { class: 'bank-tabs' });
  const mk = (key, label) => {
    const b = h('button', { type: 'button', class: `chip-btn ${cat === key ? 'on' : ''}` }, label);
    b.addEventListener('click', () => {
      cat = key;
      for (const x of tabs.children) x.classList.toggle('on', x === b);
      draw();
    });
    tabs.appendChild(b);
  };
  mk('all', `hepsi (${BANK.length})`);
  for (const [k, c] of Object.entries(CATEGORIES)) {
    const n = BANK.filter((b) => b.category === k).length;
    if (n) mk(k, `${c.emoji} ${c.label}`);
  }
  const search = h('input', { class: 'input', type: 'search', placeholder: 'ara: menemen, boy, duktur…' });
  search.addEventListener('input', () => {
    term = search.value.trim();
    draw();
  });
  draw();
  modal({ title: 'hazır sorular', body: [search, tabs, list], wide: true });
}

// --------------------------------------------------------------------------- preview

function preview() {
  const quiz = sanitizeQuiz(draft);
  if (!quiz.questions.length) return toast('önce soru ekle', 'error');
  const stage = h('div', { class: 'player preview-player' });
  let player;
  const m = modal({
    title: 'önizleme · kaydedilmez',
    wide: true,
    body: [h('p', { class: 'muted small', text: 'kendi testini çözen biri gibi dene. sonunda puan dökümünü göreceksin; bu deneme hiçbir yere kaydedilmez.' }), stage],
    onClose: () => player && player.destroy(),
  });
  player = mountPlayer(stage, localAdapter(quiz), {
    thinkingMs: 900,
    onDone: (s) => {
      clear(stage);
      const b = band(s.result.percent);
      stage.appendChild(
        h('div', { class: 'pcard preview-result' },
          h('p', { class: 'big-pct', text: `%${s.result.percent}` }),
          h('p', { class: 'band', text: `${b.emoji} ${b.label}` }),
          h('p', { class: 'muted small', text: `ham ${Math.round(s.result.raw * 100)} · ⛔ ${s.result.deal} · 🌟 ${s.result.gold}` }),
          h('ol', { class: 'pv-list' }, quiz.questions.map((q) => {
            const it = s.result.items.find((x) => x.id === q.id);
            return h('li', null, h('span', { text: q.prompt || '(soru)' }), h('span', { class: 'muted small', text: ` → ${Math.round(it.score * 100)} puan${it.w ? '' : ' (eğlence)'}${it.deal ? ' ⛔' : ''}${it.gold ? ' 🌟' : ''}${it.timeout ? ' ⏱' : ''}` }));
          })),
          h('div', { class: 'cta-row' }, h('button', { class: 'btn', onclick: () => { m.close(); preview(); } }, 'tekrar dene'), h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'kapat')),
        ),
      );
    },
  });
}

// --------------------------------------------------------------------------- publish

async function publish() {
  saveSoon.cancel();
  if (!(await saveNow())) return toast('kaydedilemedi, tekrar dene', 'error');
  const r0 = rev;
  const quiz = sanitizeQuiz(draft);
  const v = checkQuiz(quiz);
  if (!v.ok) {
    runValidation();
    const box = h('div');
    lastIssues = v;
    renderIssues(box);
    const m = modal({ title: 'yayınlamadan önce düzelt', body: box, actions: [h('button', { class: 'btn', onclick: () => m.close() }, 'tamam')] });
    box.addEventListener('click', (e) => e.target.closest('a') && m.close());
    return;
  }
  if (!(await lintConfirm(quiz))) return;
  try {
    const r = await api('POST', `/api/quizzes/${meta.id}/publish`, { draft: quiz });
    const first = !meta.published;
    meta.published = true;
    meta.status = r.status;
    meta.versionNum = r.num;
    meta.dirty = rev !== r0;
    serverRev = draftRev(JSON.stringify(quiz)); // publishing stored this draft
    savedRev = Math.max(savedRev, r0);
    if (savedRev === rev) setSave('saved');
    updateStatusBar();
    for (const b of root.querySelectorAll('.btn-publish')) b.textContent = 'güncellemeyi yayınla';
    shareModal(r.url, first, r.warnings || []);
  } catch (err) {
    if (err.data && err.data.errors) {
      lastIssues = { errors: err.data.errors, warnings: err.data.warnings || [] };
      runValidation();
    }
    toast(err.message, 'error', 5000);
  }
}

const SHARE_KINDS = {
  entry: { label: 'entry' },
  spoiler: { label: 'spoiler' },
  mesaj: { label: 'mesaj' },
};

/** Ekşi-friendly share texts. The nick is written plain: ekşi does not link "@nick". */
function shareText(kind, { url, title, nick, line }) {
  const personal = String(line || '').trim();
  const name = String(title || '').trim() || 'uyum testi';
  if (kind === 'spoiler') {
    return [personal || `${name}, çözen var mı?`, '--- `spoiler` ---', url, 'sonuç kartının ekran görüntüsünü atın, kartın üstündeki kodla doğrulanıyor. photoshop yapan yakalanır.', '--- `spoiler` ---', '(bkz: uyumluk)']
      .filter(Boolean)
      .join('\n');
  }
  if (kind === 'mesaj') {
    return [`selam, ben ${nick || 'bir ekşi\'ci'}. "${name}" diye bir uyum testi hazırladım, çözer misin?`, 'tek hak var, doğru/yanlış göstermiyor, sadece toplam uyumu görüyorsun.', url].join('\n');
  }
  return [personal || name, url, '(bkz: uyumluk)'].join('\n');
}

function shareModal(url, first, warnings) {
  const nick = data.ownerNick || '';
  let kind = 'entry';
  const lineInput = h('textarea', { class: 'input share-line', rows: 2, maxlength: 300, 'aria-label': 'kendi cümlen' });
  lineInput.value = `${draft.title}: tek hak var, doğru/yanlış söylemiyor, sadece uyumu gösteriyor. sonucunuzu ekran görüntüsüyle atın.`;
  const pre = h('pre', { class: 'entry-pre share-pre' });
  const tabs = h('div', { class: 'share-tabs', role: 'tablist' });
  const lineField = h('label', { class: 'field share-line-field' }, h('span', { class: 'field-label', text: 'kendi cümlen (değiştirebilirsin)' }), lineInput);
  const update = () => {
    pre.textContent = shareText(kind, { url, title: draft.title, nick, line: lineInput.value });
    lineField.hidden = kind === 'mesaj';
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.kind === kind));
  };
  for (const [k, v] of Object.entries(SHARE_KINDS)) {
    tabs.appendChild(h('button', { class: 'btn btn-sm btn-ghost share-tab', type: 'button', role: 'tab', dataset: { kind: k }, onclick: () => { kind = k; update(); } }, v.label));
  }
  lineInput.addEventListener('input', update);
  update();
  modal({
    title: first ? '🎉 yayında!' : 'güncellendi',
    body: [
      h('p', { text: first ? 'linkini ekşi\'de bir entry\'ye ya da mesaja yapıştır.' : 'yeni çözenler yeni sürümü görecek. eski sonuçlar değişmez.' }),
      h('div', { class: 'linkbox' }, h('input', { class: 'input', readonly: true, value: url, onclick: (e) => e.target.select() }), h('button', { class: 'btn btn-sm', onclick: async () => toast((await copyText(url)) ? 'link kopyalandı' : 'kopyalanamadı', 'ok') }, 'kopyala')),
      h(
        'details',
        { class: 'sub share-texts', open: true },
        h('summary', { text: 'hazır paylaşım metni' }),
        tabs,
        lineField,
        pre,
        h('p', { class: 'small muted', text: 'link kısaltıcı kullanma, ne ekşi sever ne de çözenler. (bkz: tinyurl korkusu)' }),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: async () => toast((await copyText(pre.textContent)) ? 'metin kopyalandı' : 'kopyalanamadı', 'ok') }, 'metni kopyala'),
      ),
      warnings.length ? h('div', { class: 'note' }, h('p', { class: 'small', text: 'not: bunlar engel değil ama bir bak:' }), h('ul', { class: 'issues' }, warnings.map((w) => h('li', { class: w.level === 'info' ? 'info' : 'warn', text: `${w.qi >= 0 ? `soru ${w.qi + 1}: ` : ''}${w.msg}` })))) : null,
    ],
    actions: [h('a', { class: 'btn btn-ghost', href: `/t/${meta.slug}` }, 'test sayfasını aç')],
  });
}

// ---------------------------------------------------------------------------

if (!draft.questions.length) {
  // nothing to expand
} else if (draft.questions.length <= 3) {
  for (const q of draft.questions) expanded.add(q.id);
}
setSave('saved');
render();
