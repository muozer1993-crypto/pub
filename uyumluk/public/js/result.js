// Result page: PNG export of the result card (drawn on a canvas) and share text.
import { pageData, toast, copyText, $ } from './lib.js';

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
  const extras = [];
  if (d.rank) extras.push(`${d.rank.total} kişi içinde ${d.rank.rank}.`);
  if (d.mutual !== null && d.mutual !== undefined) extras.push(`💘 karşılıklı %${d.mutual}`);
  if (d.deal) extras.push(`⛔ ${d.deal} kırmızı çizgi`);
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

const entry = $('#copy-entry');
if (entry) {
  entry.addEventListener('click', async () => {
    const who = d.viewer === 'owner' ? `@${d.solver} testimi çözdü` : `@${d.owner || 'biri'} testinden`;
    const text = `${who}: %${d.percent} ${d.emoji} ${d.label} (bkz: ${d.bkz})\ndoğrula: ${d.url}\n\nsen de çöz: ${d.quizUrl}`;
    toast((await copyText(text)) ? 'entry metni kopyalandı' : 'kopyalanamadı', 'ok');
  });
}
