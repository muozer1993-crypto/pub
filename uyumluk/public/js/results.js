// Owner's results table: hide / show an attempt, block a nick, grant another try.
import { api, $$, toast, confirmBox } from './lib.js';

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

const act = (sel, fn) => {
  for (const btn of $$(sel)) {
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const msg = await fn(btn);
        if (msg === false) return;
        if (msg) toast(msg, 'ok');
        setTimeout(() => location.reload(), msg ? 700 : 0);
      } catch (err) {
        toast(err.message, 'error', 5000);
      } finally {
        btn.disabled = false;
      }
    });
  }
};

const who = (b) => (b.dataset.nick ? `@${b.dataset.nick}` : 'bu kişi');

act('[data-block]', async (b) => {
  const ok = await confirmBox('engelle', `${who(b)} hiçbir testini çözemeyecek, eski sonuçları da gizlenecek. sonra "engellediklerin" listesinden kaldırabilirsin.`, 'engelle', true);
  if (!ok) return false;
  await api('POST', '/api/blocks', { attemptId: Number(b.dataset.block) });
  return 'engellendi';
});

act('[data-unblock]', async (b) => {
  await api('POST', '/api/blocks/remove', { id: Number(b.dataset.unblock) });
  return 'engel kaldırıldı';
});

act('[data-retry]', async (b) => {
  const ok = await confirmBox(
    'bir hak daha',
    `${who(b)} testi baştan çözebilecek. şimdiki sonucu arşivlenir, sonuç kartının kodu geçersiz olur. bir kişiye en fazla 2 kez verilebilir.`,
    'bir hak daha ver',
  );
  if (!ok) return false;
  await api('POST', `/api/attempts/${b.dataset.retry}/retry`, {});
  return 'hak verildi. test sayfasından devam edebilir';
});
