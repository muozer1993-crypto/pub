import { api, $$, busy, toast } from './lib.js';

for (const btn of $$('[data-new]')) {
  btn.addEventListener('click', () =>
    busy(btn, async () => {
      try {
        const r = await api('POST', '/api/quizzes', { starter: btn.dataset.new === 'starter' });
        location.href = r.url;
      } catch (err) {
        toast(err.message, 'error');
      }
    }),
  );
}
