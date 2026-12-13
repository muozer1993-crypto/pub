// Loaded on every page: copy buttons and tiny enhancements.
import { copyText, toast } from './lib.js';

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  e.preventDefault();
  const ok = await copyText(btn.dataset.copy);
  toast(ok ? 'kopyalandı' : 'kopyalanamadı, elle seç', ok ? 'ok' : 'error');
});
