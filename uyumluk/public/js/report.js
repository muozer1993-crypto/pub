// Report (şikayet) modal: opened by the global handler in common.js.
import { h, api, modal, toast, busy } from './lib.js';

export const REASONS = [
  ['ifsa', 'kişisel bilgi ifşası'],
  ['hakaret', 'hakaret/taciz'],
  ['mustehcen', 'müstehcen'],
  ['resit', 'reşit olmayan'],
  ['taklit', 'sahte nick/taklit'],
  ['spam', 'spam'],
  ['diger', 'diğer'],
];
const NOTE_MAX = 300;
const TITLES = { quiz: 'testi şikayet et', result: 'sonuç kartını şikayet et', user: 'kullanıcıyı şikayet et' };

export function openReport(kind, target, sourceBtn) {
  const name = `reason-${Math.random().toString(36).slice(2, 8)}`;
  const radios = REASONS.map(([value, label], i) =>
    h('label', { class: 'report-reason' }, h('input', { type: 'radio', name, value, checked: i === 0 }), h('span', { text: label })),
  );
  const note = h('textarea', { class: 'report-note', maxlength: String(NOTE_MAX), rows: '3', placeholder: 'istersen kısa bir not (en fazla 300 karakter)' });
  const counter = h('span', { class: 'muted small report-counter', text: `0/${NOTE_MAX}` });
  note.addEventListener('input', () => {
    counter.textContent = `${[...note.value].length}/${NOTE_MAX}`;
  });
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const send = h('button', { class: 'btn btn-danger' }, 'gönder');
  const m = modal({
    title: TITLES[kind] || 'şikayet et',
    body: h(
      'div',
      { class: 'report-form' },
      h('p', { class: 'muted small', text: 'şikayetini sadece adminler görür. şikayet edilen kişiye kimin şikayet ettiği söylenmez.' }),
      h('fieldset', { class: 'report-reasons' }, h('legend', { text: 'sebep' }), radios),
      note,
      counter,
      err,
    ),
    actions: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'vazgeç'), send],
  });
  send.addEventListener('click', () =>
    busy(send, async () => {
      const picked = m.el.querySelector(`input[name="${name}"]:checked`);
      const text = note.value.trim();
      if ([...text].length > NOTE_MAX) {
        err.textContent = `not en fazla ${NOTE_MAX} karakter olabilir`;
        err.hidden = false;
        return;
      }
      try {
        await api('POST', '/api/reports', { kind, target, reason: picked ? picked.value : 'diger', note: text });
        m.close();
        toast('şikayetin alındı, adminler bakacak. (bkz: sözlük polisi)', 'ok', 4500);
        if (sourceBtn) {
          sourceBtn.disabled = true;
          sourceBtn.textContent = 'şikayet edildi';
        }
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
      }
    }),
  );
  return m;
}
