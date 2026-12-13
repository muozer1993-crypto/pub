// Result page: PNG export of the result card (drawn on a canvas) and share text.
import { pageData, toast, copyText, $, h, api, modal, busy, confirmBox } from './lib.js';

const d = pageData();
const W = 1080;
const H = 1350;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxW, size, weight = 700) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px ${FONT}`;
    if (ctx.measureText(text).width <= maxW) break;
    s -= 2;
  } while (s > 18);
  return s;
}

function wrap(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s+\S*$/, '')}…`;
  }
  return lines;
}

export function drawCard(canvas) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#ff4d6d');
  bg.addColorStop(1, '#8b5cf6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // soft decorative circles
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(980, 120, 220, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(90, 1250, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  const x = 70;
  const y = 70;
  const w = W - 140;
  const h = H - 140;
  ctx.save();
  ctx.shadowColor = 'rgba(40, 10, 60, .35)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  roundRect(ctx, x, y, w, h, 56);
  ctx.fillStyle = '#fffdfa';
  ctx.fill();
  ctx.restore();

  const cx = W / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ff4d6d';
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(d.app, x + 60, y + 95);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8a8494';
  ctx.font = `500 30px ${FONT}`;
  ctx.fillText(d.date || '', x + w - 60, y + 92);

  // pair
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1d1b22';
  const pair = `@${d.solver || 'silinmiş'}  ×  @${d.owner || 'silinmiş'}`;
  fitText(ctx, pair, w - 120, 54, 800);
  ctx.fillText(pair, cx, y + 205);

  // ring
  const ry = y + 470;
  const r = 205;
  ctx.lineWidth = 42;
  ctx.strokeStyle = '#f1ebf4';
  ctx.beginPath();
  ctx.arc(cx, ry, r, 0, Math.PI * 2);
  ctx.stroke();
  const rg = ctx.createLinearGradient(cx - r, ry - r, cx + r, ry + r);
  rg.addColorStop(0, '#ff4d6d');
  rg.addColorStop(1, '#8b5cf6');
  ctx.strokeStyle = rg;
  ctx.lineCap = 'round';
  const p = Math.max(0, Math.min(100, d.percent));
  if (p > 0) {
    ctx.beginPath();
    ctx.arc(cx, ry, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p) / 100);
    ctx.stroke();
  }
  ctx.fillStyle = '#1d1b22';
  ctx.font = `900 150px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(`%${p}`, cx, ry + 8);
  ctx.textBaseline = 'alphabetic';

  // label
  ctx.font = `800 70px ${FONT}`;
  fitText(ctx, `${d.emoji} ${d.label}`, w - 120, 70, 800);
  ctx.fillText(`${d.emoji} ${d.label}`, cx, y + 805);
  ctx.fillStyle = '#6b6672';
  ctx.font = `500 38px ${FONT}`;
  ctx.fillText(`(bkz: ${d.bkz})`, cx, y + 865);
  ctx.font = `italic 500 34px ${FONT}`;
  ctx.fillText(d.line || '', cx, y + 920);

  // meta
  ctx.fillStyle = '#1d1b22';
  ctx.font = `600 34px ${FONT}`;
  const meta = [`“${d.title || 'uyum testi'}”`];
  let yy = y + 1000;
  for (const ln of wrap(ctx, meta[0], w - 140, 2)) {
    ctx.fillText(ln, cx, yy);
    yy += 46;
  }
  // only what the public card shows: the frozen rank (top half only) and the try marker.
  // the red-line hint and mutual compatibility are private and never drawn here.
  const extras = [];
  if (d.tryNum > 1) extras.push(`${d.tryNum}. deneme`);
  if (d.rank) extras.push(`çözdüğü an: ${d.rank.total} kişi içinde ${d.rank.pos}.`);
  if (extras.length) {
    ctx.fillStyle = '#6b6672';
    ctx.font = `500 32px ${FONT}`;
    ctx.fillText(extras.join('  ·  '), cx, yy + 6);
  }

  // footer
  ctx.fillStyle = '#f4eef7';
  roundRect(ctx, x + 60, y + h - 130, w - 120, 78, 39);
  ctx.fill();
  ctx.fillStyle = '#5b5566';
  ctx.font = `600 30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  ctx.fillText(`doğrula: ${d.host}/s/${d.code}`, cx, y + h - 80);
  return canvas;
}

function toBlob(canvas) {
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}

const dl = $('#dl-png');
if (dl) {
  dl.addEventListener('click', async () => {
    const canvas = drawCard(document.createElement('canvas'));
    const blob = await toBlob(canvas);
    if (!blob) return toast('resim oluşturulamadı', 'error');
    const file = new File([blob], `uyumluk-${d.code}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ files: [file], title: `%${d.percent} uyum`, text: d.url });
        return;
      } catch {
        // fall back to download
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('indirildi', 'ok');
  });
}

// ---------------------------------------------------------------------------
// share texts: three ekşi-friendly variants. plain nicks (ekşi doesn't link "@nick").

function bandWords(p) {
  if (p >= 90) return { entry: 'bu kadarını ben de beklemiyordum', spoiler: 'ekran görüntüsü aldım, çerçeveletiyorum', mesaj: 'bu kadar tutması normal değil', back: 'bir de sen benimkini çöz, bakalım tersten de tutuyor mu' };
  if (p >= 70) return { entry: 'fena değilmişiz', spoiler: 'umduğumdan iyi çıktı', mesaj: 'umut verici', back: 'bir de sen benim testimi çöz, merak ettim' };
  if (p >= 50) return { entry: 'yazı tura kıvamında bir sonuç', spoiler: 'ne iyi ne kötü, tam ortası', mesaj: 'tam yarı yarıya', back: 'belki tersten daha iyi çıkar, benim testimi de çöz' };
  if (p >= 30) return { entry: 'olmayınca olmuyormuş', spoiler: 'hiç sormayın', mesaj: 'pek tutmadı', back: 'rövanş hakkı senin, benim testimi de çöz' };
  return { entry: 'aynı başlıkta durmamamız gerekiyormuş', spoiler: 'beklenen son', mesaj: 'felaket çıktı', back: 'bari sen de benimkini çöz de ödeşelim' };
}

function shareText(kind, line) {
  const w = bandWords(d.percent);
  const other = d.viewer === 'owner' ? d.solver || 'biri' : d.owner || 'biri';
  const score = `%${d.percent} ${d.emoji} ${d.label} (bkz: ${d.bkz})`;
  if (d.viewer !== 'solver' && d.viewer !== 'owner') {
    // a bystander: no "I" in the text, just the pair
    const pair = `${d.solver || 'biri'} × ${d.owner || 'biri'}`;
    if (kind === 'spoiler') return `${pair}\n--- \`spoiler\` ---\n${score}\n${line || w.spoiler}\n--- \`spoiler\` ---\n${d.url}`;
    return `${line || 'şuna bakın'}\n${pair}: ${score}\n${d.url}`;
  }
  if (kind === 'spoiler') {
    const head = d.viewer === 'owner' ? `${other} testimi çözdü.` : `${other} testini çözdüm.`;
    return `${head}\n--- \`spoiler\` ---\n${score}\n${line || w.spoiler}\n--- \`spoiler\` ---\n${d.url}`;
  }
  if (kind === 'mesaj') {
    if (d.viewer === 'owner') return `selam ${other}, testimi çözmüşsün: ${score}. ${w.mesaj}. senin de testin varsa linkini at, ben de çözeyim.\n${d.url}`;
    const back = d.backUrl ? `${w.back}: ${d.backUrl}` : 'ben de kendi testimi hazırlıyorum, hazır olunca linkini atarım';
    return `selam ${other}, testini çözdüm: ${score}. ${w.mesaj}. ${back} (bkz: karşılıklı uyum)\nsonucum: ${d.url}`;
  }
  const who = d.viewer === 'owner' ? `${other} testimi çözdü` : `${other} testinden`;
  return `${line || w.entry}\n${who}: ${score}\n${d.url}`;
}

const entry = $('#copy-entry');
if (entry) {
  entry.addEventListener('click', () => {
    let kind = 'entry';
    const line = h('input', { class: 'input', type: 'text', maxlength: '200', 'aria-label': 'kendi cümlen', placeholder: 'kendi cümlen (boş bırakırsan ben yazarım)' });
    const out = h('textarea', { class: 'input share-out', rows: '6', 'aria-label': 'paylaşım metni' });
    const refresh = () => {
      out.value = shareText(kind, line.value.trim());
    };
    const tabs = h(
      'div',
      { class: 'share-tabs', role: 'tablist' },
      [
        ['entry', 'entry'],
        ['spoiler', 'spoiler'],
        ...(d.viewer === 'solver' || d.viewer === 'owner' ? [['mesaj', 'mesaj']] : []),
      ].map(([k, label]) =>
        h(
          'button',
          {
            class: `btn btn-sm btn-ghost share-tab${k === kind ? ' is-on' : ''}`,
            type: 'button',
            role: 'tab',
            'aria-selected': k === kind ? 'true' : 'false',
            'data-kind': k,
            onclick: () => {
              kind = k;
              for (const b of tabs.querySelectorAll('button')) {
                b.classList.toggle('is-on', b.dataset.kind === kind);
                b.setAttribute('aria-selected', b.dataset.kind === kind ? 'true' : 'false');
              }
              refresh();
            },
          },
          label,
        ),
      ),
    );
    line.addEventListener('input', refresh);
    refresh();
    const m = modal({
      title: 'paylaşım metni',
      body: h('div', { class: 'share-box' }, tabs, h('label', { class: 'small muted' }, 'kendi cümlen'), line, out, h('p', { class: 'small muted' }, 'metni düzenleyebilirsin. ekşi "@nick" bağlamıyor, o yüzden düz nick yazdım. (bkz: ekşi sözlük)')),
      actions: [
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => m.close() }, 'vazgeç'),
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            onclick: async () => {
              const ok = await copyText(out.value);
              toast(ok ? 'metin kopyalandı' : 'kopyalanamadı', ok ? 'ok' : 'error');
              if (ok) m.close();
            },
          },
          'kopyala',
        ),
      ],
    });
  });
}

// ---------------------------------------------------------------------------
// card revoke / new link (solver only; keyed by attempt id, so it works without a code)

const revokeBtn = $('#card-revoke');
const newBtn = $('#card-new');
if (revokeBtn && d.attemptId) {
  revokeBtn.addEventListener('click', async () => {
    const ok = await confirmBox('kartı kaldır', 'bu link artık açılmayacak. ekran görüntüsünü gören biri doğrulamak isterse "böyle bir sonuç yok" görür. emin misin?', 'kaldır', true);
    if (!ok) return;
    await busy(revokeBtn, async () => {
      try {
        await api('POST', `/api/attempts/${d.attemptId}/card`, { action: 'revoke' });
        const rc = $('#rcard');
        if (rc) rc.classList.add('rcard-revoked');
        revokeBtn.disabled = true;
        toast('kart kaldırıldı. istersen yeni link alabilirsin.', 'ok');
        setTimeout(() => location.assign(`/sonucum/${d.attemptId}`), 700);
      } catch (e) {
        toast(e.message || 'olmadı', 'error');
      }
    });
  });
}
if (newBtn && d.attemptId) {
  newBtn.addEventListener('click', async () => {
    await busy(newBtn, async () => {
      try {
        const r = await api('POST', `/api/attempts/${d.attemptId}/card`, { action: 'new' });
        toast('yeni link hazır, eski link artık açılmıyor', 'ok');
        if (r && r.url) location.href = r.url;
      } catch (e) {
        toast(e.message || 'olmadı', 'error');
      }
    });
  });
}
