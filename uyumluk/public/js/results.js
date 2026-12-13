// Owner's results table: hide / show an attempt.
import { api, $$, toast } from './lib.js';

for (const btn of $$('[data-hide]')) {
  btn.addEventListener('click', async () => {
    const hidden = btn.dataset.hidden !== '1';
    try {
      await api('POST', `/api/attempts/${btn.dataset.hide}/hide`, { hidden });
      btn.dataset.hidden = hidden ? '1' : '0';
      btn.textContent = hidden ? 'göster' : 'gizle';
      btn.closest('tr')?.classList.toggle('row-hidden', hidden);
      toast(hidden ? 'gizlendi: ortalamaya ve sıralamaya girmez' : 'tekrar görünür', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
