// Page shell and small shared view helpers.

import { html, raw, esc, jsonScript } from './html.js';
import { band } from '../../shared/vibes.js';
import { nickSlug } from '../eksi.js';

let ASSET_V = 'dev';
export function setAssetVersion(v) {
  ASSET_V = v;
}
export const asset = (p) => `/static/${p}?v=${ASSET_V}`;

export function layout(ctx, opts) {
  const { cfg } = ctx;
  const user = ctx.user;
  const title = opts.title ? `${opts.title} · ${cfg.appName}` : `${cfg.appName} · ekşi'ciler için uyum testi`;
  const desc = opts.description || 'kendi uyum testini hazırla, ekşi\'de linkini paylaş. çözen herkes tek hakla çözer, doğru/yanlış görmez, sadece uyumu görür.';
  const ogTitle = opts.ogTitle || opts.title || cfg.appName;
  return html`<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta name="csrf" content="${ctx.csrf || ''}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f6f4f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141218" media="(prefers-color-scheme: dark)">
${opts.noindex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${cfg.appName}">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${cfg.publicUrl}/static/img/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/static/img/favicon.svg" type="image/svg+xml">
<link rel="manifest" href="/static/manifest.webmanifest">
<link rel="stylesheet" href="${asset('css/app.css')}">
</head>
<body class="${opts.bodyClass || ''}">
<a class="skip" href="#main">içeriğe geç</a>
<header class="top">
  <div class="top-in">
    <a class="logo" href="/" aria-label="${cfg.appName} ana sayfa">${logoMark()}<span>${cfg.appName}</span></a>
    <nav class="nav" aria-label="ana menü">
      <a href="/kesfet" class="${ctx.path === '/kesfet' ? 'on' : ''}"${current(ctx.path === '/kesfet')}>keşfet</a>
      <a href="/nasil" class="${ctx.path === '/nasil' ? 'on' : ''}"${current(ctx.path === '/nasil')}>nasıl?</a>
      ${user && ctx.isAdmin ? html`<a href="/admin">admin</a>` : ''}
      ${
        user
          ? html`<a href="/panel" class="nav-me ${ctx.path.startsWith('/panel') ? 'on' : ''}" title="panelim" aria-label="panelim: @${user.nick}"${current(ctx.path === '/panel')}>@${user.nick}</a>`
          : html`<a href="/giris" class="${ctx.path === '/giris' ? 'on' : ''}"${current(ctx.path === '/giris')}>giriş</a><a href="/kayit" class="btn btn-sm"${current(ctx.path === '/kayit')}>kayıt ol</a>`
      }
    </nav>
  </div>
</header>
${cfg.verify === 'dev' ? html`<div class="devbar">geliştirme modu: ekşi doğrulaması atlanıyor, her nick kabul edilir. canlıya almadan önce <code>EKSI_VERIFY=auto</code> yap.</div>` : ''}
<main id="main" class="wrap ${opts.wide ? 'wrap-wide' : ''}">
${opts.body}
</main>
<footer class="foot">
  <div class="foot-in">
    <p><strong>${cfg.appName}</strong> ekşi sözlük'ün resmi bir parçası değildir; ekşi sözlük ile hiçbir bağı, ortaklığı ya da onayı yoktur. ekşi'ciler için yapılmış bağımsız bir oyuncaktır. 18 yaş ve üstü içindir.</p>
    <p class="foot-links"><a href="/nasil">nasıl çalışır</a> · <a href="/nasil#hile">hile koruması</a> · <a href="/nasil#gizlilik">gizlilik</a> · <a href="/nasil#kurallar">kurallar</a> · <a href="/nasil#resmi">resmi değildir</a></p>
    <p class="small muted">ekşi şifreni asla sormayız. soran olursa o biz değiliz. (bkz: oltalama)</p>
  </div>
</footer>
<div id="toasts" class="toasts" aria-live="polite"></div>
${opts.data !== undefined ? jsonScript('page-data', opts.data) : ''}
<script type="module" src="${asset('js/common.js')}"></script>
${opts.script ? html`<script type="module" src="${asset(`js/${opts.script}.js`)}"></script>` : ''}
</body>
</html>`;
}

/** aria-current for the nav link of the page being shown. */
const current = (on) => (on ? raw(' aria-current="page"') : '');

export function logoMark() {
  return raw(
    '<svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4d6d"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs><path d="M16 28.5S3.5 21 3.5 11.8A6.8 6.8 0 0 1 16 8a6.8 6.8 0 0 1 12.5 3.8C28.5 21 16 28.5 16 28.5z" fill="url(#lg)"/><text x="16" y="19.5" text-anchor="middle" font-size="10" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">%</text></svg>',
  );
}

export function eksiProfileUrl(cfg, nick) {
  return `${cfg.eksiBaseUrls[0]}/biri/${encodeURIComponent(nickSlug(nick))}`;
}

export function nickTag(cfg, nick, { link = true } = {}) {
  if (!nick) return html`<span class="nick nick-gone">silinmiş kullanıcı</span>`;
  return link ? html`<a class="nick" href="/u/${encodeURIComponent(nick)}">@${nick}</a>` : html`<span class="nick">@${nick}</span>`;
}

export function eksiLink(cfg, nick, text = 'ekşi profili ↗') {
  if (!nick) return '';
  return html`<a class="ext" href="${eksiProfileUrl(cfg, nick)}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
}

/** Percent ring as inline SVG (no inline styles: CSP). */
export function ring(percent, { size = 160, stroke = 14, cls = '' } = {}) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = ((p / 100) * c).toFixed(2);
  const gid = `rg${Math.random().toString(36).slice(2, 8)}`;
  return raw(`<svg class="ring ${esc(cls)}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="yüzde ${p} uyum">
<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4d6d"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>
<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" class="ring-bg" stroke-width="${stroke}"/>
<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="url(#${gid})" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${dash} ${c.toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" class="ring-num">%${p}</text>
</svg>`);
}

export function bandTag(percent) {
  const b = band(percent);
  return html`<span class="band">${b.emoji} ${b.label}</span>`;
}

export const bkz = (text, href) =>
  href ? html`<span class="bkz">(bkz: <a href="${href}">${text}</a>)</span>` : html`<span class="bkz">(bkz: ${text})</span>`;

export function pctBar(percent) {
  const p = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  return raw(`<svg class="pbar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="3" class="pbar-bg"/><rect width="${p}" height="6" rx="3" class="pbar-fg"/></svg>`);
}
