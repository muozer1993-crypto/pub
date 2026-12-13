import { api, $$, toast, confirmBox } from './lib.js';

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

act('[data-approve]', (b) => api('POST', `/api/admin/verifications/${encodeURIComponent(b.dataset.approve)}/approve`, {}));
act('[data-reject]', (b) => api('POST', `/api/admin/verifications/${encodeURIComponent(b.dataset.reject)}/reject`, { note: 'kod bulunamadı' }));
act('[data-ban]', (b) => api('POST', `/api/admin/users/${b.dataset.ban}/ban`, { banned: b.dataset.banned !== '1' }));
act('[data-kill]', async (b) => {
  if (!(await confirmBox('testi kaldır', 'bu test herkesten gizlenecek. emin misin?', 'kaldır', true))) throw new Error('vazgeçildi');
  return api('POST', `/api/admin/quizzes/${b.dataset.kill}/remove`, {});
});
