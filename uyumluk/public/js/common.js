// Loaded on every page: copy buttons, report (şikayet) buttons and tiny enhancements.
import { copyText, toast } from './lib.js';

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  e.preventDefault();
  const ok = await copyText(btn.dataset.copy);
  toast(ok ? 'kopyalandı' : 'kopyalanamadı, elle seç', ok ? 'ok' : 'error');
});

// any element with data-report-kind + data-report-target opens the report modal
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-report-kind][data-report-target]');
  if (!btn) return;
  e.preventDefault();
  let mod;
  try {
    mod = await import('./report.js');
  } catch {
    toast('şikayet penceresi açılamadı, sayfayı yenileyip tekrar dene', 'error');
    return;
  }
  mod.openReport(btn.dataset.reportKind, btn.dataset.reportTarget, btn);
});
