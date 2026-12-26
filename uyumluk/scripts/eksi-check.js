#!/usr/bin/env node
// Ekşi reachability check: npm run eksi-check -- <entry no ya da linki> [nick] [--kod uyumluk-xxxxxx]
//
// Run this on the machine the site will live on, before going live. It does
// what one verification does and nothing more: one GET for the entry page and,
// if a nick is given, one GET for the profile page, with the server's own
// client (same User-Agent, hosts and timeout: EKSI_BASE_URLS, EKSI_USER_AGENT,
// EKSI_TIMEOUT_MS). It reads public pages only, never logs in, and needs no
// database. It tells apart the three things that can go wrong:
//
//   engel   ekşi (Cloudflare) answered with a bot wall from this machine
//   yapı    the page came but is not shaped the way server/eksi.js expects
//   ağ      the request never got an answer
//
// Exit codes: 0 every page was read and parsed, 1 something failed, 2 bad usage.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../server/config.js';
import { fetchEksi, findEntry, profileInfo, profileUrl, parseEntryRef, containsCode, sameNick } from '../server/eksi.js';

const USAGE = `kullanım: npm run eksi-check -- <entry no ya da linki> [nick] [--kod uyumluk-xxxxxx]

örnek:   npm run eksi-check -- 1 ssg
         npm run eksi-check -- https://eksisozluk.com/entry/1 --kod uyumluk-k7qm2x

herkese açık bir entry sayfasını (ve nick verildiyse o nick'in profil sayfasını)
sunucunun kullandığı istemciyle birer kez okur; giriş yapmaz, veritabanına dokunmaz.`;

const short = (s, n = 80) => {
  const t = String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

function fetchProblem(r) {
  if (r.kind === 'blocked') {
    return {
      status: 'engel',
      detail: `ekşi bu makineden gelen isteği engelledi (HTTP ${r.status ?? '?'}${r.hard ? ', bot duvarı' : ''}). otomatik doğrulama buradan çalışmaz; EKSI_VERIFY=manual ile admin onayına geçilebilir.`,
    };
  }
  if (r.kind === 'missing') return { status: 'yok', detail: `sayfa yok (HTTP ${r.status}). başka bir entry ya da nick dene.` };
  if (r.reason === 'network' || r.reason === 'timeout') return { status: 'ağ', detail: 'istek cevap almadı (ağ ya da zaman aşımı). bu makineden ekşi\'ye çıkış var mı?' };
  return { status: 'hata', detail: `beklenmeyen cevap (${r.reason || 'bilinmiyor'}${r.status ? `, HTTP ${r.status}` : ''}).` };
}

/**
 * -> { ok, lines: [{ page, url, status, detail }] }
 * status: 'tamam' | 'engel' | 'yapı' | 'yok' | 'ağ' | 'hata'
 */
export async function runCheck(cfg, { entry, nick = '', code = '' } = {}) {
  const base = cfg.eksiBaseUrls[0];
  const lines = [];
  const id = parseEntryRef(entry, cfg.eksiBaseUrls);
  if (!id) return { ok: false, usage: true, lines };

  const entryUrl = `${base}/entry/${id}`;
  const r = await fetchEksi(cfg, entryUrl);
  if (r.kind !== 'ok') {
    lines.push({ page: 'entry', url: entryUrl, ...fetchProblem(r) });
  } else {
    const e = findEntry(r.html, id);
    if (!e || e.ambiguous || !e.author || e.content === null) {
      const why = !e ? 'entry satırı (li data-id, data-author) bulunamadı' : e.ambiguous ? 'aynı numarayla birden fazla entry satırı var' : 'entry metni (div.content) bulunamadı';
      lines.push({ page: 'entry', url: entryUrl, status: 'yapı', detail: `sayfa geldi ama ${why}. ekşi sayfa yapısını değiştirmiş olabilir; server/eksi.js güncellenmeli.` });
    } else {
      let detail = `yazar: ${e.author}; metin: "${short(e.content)}"`;
      let status = 'tamam';
      if (nick && !sameNick(e.author, nick)) detail += ` (not: bu entry ${nick} nick'ine ait değil)`;
      if (code) {
        const has = containsCode(e.content, code);
        detail += has ? '; kod metinde bulundu' : '; kod metinde YOK';
        if (!has) status = 'kod yok';
      }
      lines.push({ page: 'entry', url: entryUrl, status, detail });
    }
  }

  if (nick) {
    if (cfg.eksiMinGapMs > 0) await new Promise((res) => setTimeout(res, cfg.eksiMinGapMs));
    const url = profileUrl(base, nick);
    const p = await fetchEksi(cfg, url);
    if (p.kind !== 'ok') {
      lines.push({ page: 'profil', url, ...fetchProblem(p) });
    } else {
      const info = profileInfo(p.html);
      if (!info) {
        lines.push({ page: 'profil', url, status: 'yapı', detail: 'sayfa geldi ama profil başlığı (h1#user-profile-title) bulunamadı. ekşi sayfa yapısını değiştirmiş olabilir; server/eksi.js güncellenmeli.' });
      } else {
        let detail = `nick: ${info.nick}; biyografi bölgesi: "${short(info.region)}"`;
        let status = sameNick(info.nick, nick) ? 'tamam' : 'yapı';
        if (status === 'yapı') detail += ` (beklenen nick: ${nick})`;
        if (code && status === 'tamam') detail += containsCode(info.region, code) ? '; kod biyografide bulundu' : '; kod biyografide yok';
        lines.push({ page: 'profil', url, status, detail });
      }
    }
  }
  return { ok: lines.length > 0 && lines.every((l) => l.status === 'tamam'), lines };
}

export function parseArgs(argv) {
  const out = { entry: '', nick: '', code: '' };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--kod') out.code = String(argv[++i] || '');
    else if (argv[i].startsWith('--kod=')) out.code = argv[i].slice(6);
    else rest.push(argv[i]);
  }
  out.entry = rest[0] || '';
  out.nick = rest.slice(1).join(' ');
  return out;
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.entry || args.entry === 'help' || args.entry === '--help') {
    console.log(USAGE);
    process.exit(args.entry ? 0 : 2);
  }
  // no database, no secret.key: this only reads two public pages
  const cfg = loadConfig({ ...process.env, SECRET: process.env.SECRET || 'eksi-check', EKSI_VERIFY: 'auto' }, { log: () => {} });
  console.log(`istemci: ${cfg.eksiUserAgent}`);
  runCheck(cfg, args).then(
    (res) => {
      if (res.usage) {
        console.error('hata: entry numarası ya da ekşi entry linki bekleniyordu.\n');
        console.error(USAGE);
        process.exit(2);
      }
      for (const l of res.lines) console.log(`[${l.status}] ${l.page}: ${l.url}\n        ${l.detail}`);
      console.log(res.ok ? '\nsonuç: bu makineden ekşi okunabiliyor ve sayfa yapısı beklendiği gibi.' : '\nsonuç: otomatik doğrulama bu makineden bu haliyle çalışmaz (yukarıdaki satırlara bak).');
      process.exit(res.ok ? 0 : 1);
    },
    (e) => {
      console.error(`hata: ${e && e.message ? e.message : e}`);
      process.exit(1);
    },
  );
}
