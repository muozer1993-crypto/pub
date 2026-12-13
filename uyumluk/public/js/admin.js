import { api, $$, h, modal, toast, confirmBox } from './lib.js';

const act = (sel, fn) => {
  for (const btn of $$(sel)) {
    btn.addEventListener('click', async () => {
      try {
        await fn(btn);
        location.reload();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
};

// the admin types the author nick exactly as the evidence page shows it; the account is keyed by that
function askAuthorNick(shown) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { type: 'text', value: shown || '', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'kanıttaki yazar nick\'i' });
    const finish = (value) => {
      done = true;
      m.close();
      resolve(value);
    };
    const form = h(
      'form',
      { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) finish(input.value.trim()); } },
      h('p', { text: 'kanıt sayfasındaki entry\'nin ya da profilin yazarı kim? ekşi\'de nasıl yazıyorsa öyle yaz. hesap bu nick\'le açılır.' }),
      input,
    );
    const m = modal({
      title: 'doğrulamayı onayla',
      body: form,
      actions: [
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => finish(null) }, 'vazgeç'),
        h('button', { type: 'button', class: 'btn', onclick: () => { if (input.value.trim()) finish(input.value.trim()); } }, 'onayla'),
      ],
      onClose: () => { if (!done) resolve(null); },
    });
  });
}

act('[data-approve]', async (b) => {
  const nick = await askAuthorNick(b.dataset.nick);
  if (!nick) throw new Error('vazgeçildi');
  return api('POST', `/api/admin/verifications/${encodeURIComponent(b.dataset.approve)}/approve`, { nick });
});
act('[data-reject]', (b) => api('POST', `/api/admin/verifications/${encodeURIComponent(b.dataset.reject)}/reject`, { note: 'kod bulunamadı' }));
act('[data-ban]', (b) => api('POST', `/api/admin/users/${b.dataset.ban}/ban`, { banned: b.dataset.banned !== '1' }));
act('[data-kill]', async (b) => {
  if (!(await confirmBox('testi kaldır', 'bu test herkesten gizlenecek. emin misin?', 'kaldır', true))) throw new Error('vazgeçildi');
  return api('POST', `/api/admin/quizzes/${b.dataset.kill}/remove`, {});
});

// reports (şikayet): kaldır / reddet every open report about one target
const WHAT = { quiz: 'test silinecek', result: 'sonuç kartı iptal edilecek', user: 'kullanıcı engellenecek' };
act('[data-resolve]', async (b) => {
  const drop = b.dataset.resolve === 'remove';
  if (drop && !(await confirmBox('kaldır', `${WHAT[b.dataset.kind] || 'kaldırılacak'}. emin misin?`, 'kaldır', true))) throw new Error('vazgeçildi');
  return api('POST', '/api/admin/reports/resolve', { kind: b.dataset.kind, target: b.dataset.target, action: drop ? 'remove' : 'dismiss' });
});
