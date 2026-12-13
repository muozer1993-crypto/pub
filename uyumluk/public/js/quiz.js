// Quiz landing page: start (or resume) the single attempt.
import { api, busy, toast } from './lib.js';

const start = document.getElementById('start');
if (start) {
  start.addEventListener('click', () =>
    busy(start, async () => {
      try {
        const r = await api('POST', '/api/attempts', { slug: start.dataset.slug });
        location.href = r.url;
      } catch (err) {
        toast(err.message, 'error', 5000);
      }
    }),
  );
}
