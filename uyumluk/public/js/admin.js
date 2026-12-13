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

// reports (şikayet): kaldır / reddet every open report about one target
const WHAT = { quiz: 'test silinecek', result: 'sonuç kartı iptal edilecek', user: 'kullanıcı engellenecek' };
act('[data-resolve]', async (b) => {
  const drop = b.dataset.resolve === 'remove';
  if (drop && !(await confirmBox('kaldır', `${WHAT[b.dataset.kind] || 'kaldırılacak'}. emin misin?`, 'kaldır', true))) throw new Error('vazgeçildi');
  return api('POST', '/api/admin/reports/resolve', { kind: b.dataset.kind, target: b.dataset.target, action: drop ? 'remove' : 'dismiss' });
});
