import { api, $, busy, formError, toast, modal, h } from './lib.js';

const logout = $('#logout');
if (logout) {
  logout.addEventListener('click', async () => {
    try {
      await api('POST', '/api/auth/logout', {});
    } finally {
      location.href = '/';
    }
  });
}

const pw = $('#pw-form');
if (pw) {
  pw.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(pw);
    formError(pw, '');
    busy(pw.querySelector('button'), async () => {
      try {
        await api('POST', '/api/auth/password', { old: fd.get('old'), new: fd.get('new') });
        pw.reset();
        toast('şifren değişti', 'ok');
      } catch (err) {
        formError(pw, err.message);
      }
    });
  });
}

const del = $('#delete-account');
if (del) {
  del.addEventListener('click', () => {
    const input = h('input', { class: 'input', placeholder: 'nickin', autocomplete: 'off' });
    const err = h('p', { class: 'form-error', hidden: true });
    const m = modal({
      title: 'hesabını sil',
      body: [h('p', { text: 'bu geri alınamaz. onaylamak için nickini yaz:' }), input, err],
      actions: [
        h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'vazgeç'),
        h('button', {
          class: 'btn btn-danger',
          onclick: async () => {
            try {
              await api('POST', '/api/auth/delete', { confirm: input.value });
              location.href = '/';
            } catch (e) {
              err.textContent = e.message;
              err.hidden = false;
            }
          },
        }, 'sil'),
      ],
    });
  });
}
