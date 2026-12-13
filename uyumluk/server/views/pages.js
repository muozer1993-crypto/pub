// Server-rendered pages. All user content goes through html`` (escaped).

import { html, raw, paragraphs, fmtDate, fmtDateTime, timeAgo } from './html.js';
import { layout, nickTag, eksiLink, ring, bandTag, bkz, pctBar, eksiProfileUrl } from './layout.js';
import { band, VIBES, IMPORTANCE, DEAL_MODES, TYPES, GOLD_BONUS, GOLD_CAP } from '../../shared/vibes.js';
import { summarizeAnswer, fmtNumber } from '../../shared/schema.js';

const pct = (p) => (p === null || p === undefined ? '–' : `%${p}`);

// ---------------------------------------------------------------------------

export function homePage(ctx, { stats }) {
  const u = ctx.user;
  const demo = band(87);
  const body = html`
<section class="hero">
  <div class="hero-text">
    <p class="kicker">ekşiciler için uyum testi</p>
    <h1>kafa dengini bul.<br><span class="grad">menemen kavgasını sonra yaparsınız.</span></h1>
    <p class="lead">sorularını sen yazarsın: boydan menemene, red flag şarkıcılardan "duktur yok mu duktur"a kadar. her cevaba <strong>gizlice</strong> bir puan iliştirirsin. çözen tek hakla çözer, puan dökümü görmez, sadece toplam uyumunu görür ve ekran görüntüsünü atar.</p>
    <div class="cta-row">
      ${
        u
          ? html`<a class="btn btn-lg" href="/panel/yeni">testimi yazayım</a><a class="btn btn-ghost btn-lg" href="/kesfet">birinin testini çözeyim</a>`
          : html`<a class="btn btn-lg" href="/kayit?next=${encodeURIComponent('/panel/yeni')}">testimi yazayım</a><a class="btn btn-ghost btn-lg" href="/kesfet">birinin testini çözeyim</a>`
      }
    </div>
    <p class="small muted">ekşi nick'inle doğrulanırsın. kim çözdü belli, kaç aldı belli. kopya çekmeye çalışan… o da belli.</p>
    ${stats && stats.solves > 0 ? html`<p class="muted small">şu ana kadar ${stats.quizzes} test, ${stats.solves} çözüm. sözlük yavaştır ama yürür.</p>` : ''}
  </div>
  <div class="hero-card" aria-hidden="true">
    <div class="rcard rcard-demo">
      <div class="rcard-top"><span class="rcard-brand">${ctx.cfg.appName}</span><span>uyum sonucu</span></div>
      <div class="rcard-pair"><span>@hede hödö</span><span class="x">×</span><span>@kel mahmut</span></div>
      ${ring(87, { size: 150 })}
      <div class="rcard-label">${demo.emoji} ${demo.label}</div>
      ${bkz(demo.bkz)}
      <div class="rcard-meta">23 kişi içinde 2.</div>
    </div>
  </div>
</section>

<section class="steps">
  <div class="step"><span class="step-n">1</span><h3>soruları yaz</h3><p>hazır sorulardan seç ya da kendin yaz: tek/çoklu seçim, boy-kilo gibi sayılar, sıralama, yazılı cevaplı meme ve zeka soruları. (bkz: hazır soru bankası)</p></div>
  <div class="step"><span class="step-n">2</span><h3>gizlice puanla</h3><p>her soruya bir önem ver, her cevaba ⛔ kırmızı çizgi, 🚩 red flag, 😐 nötr, 💚 green flag, 💖 tam aradığım ya da 🌟 altın cevap iliştir. senden başka kimse görmez, annen bile.</p></div>
  <div class="step"><span class="step-n">3</span><h3>linki göm</h3><p>linki bir entry'ye, bir mesaja, bir biyografiye göm. çözenler ekşi nick'iyle girer, kim çözdü belli olur.</p></div>
  <div class="step"><span class="step-n">4</span><h3>uyumu gör</h3><p>çözen sadece toplam uyumunu görür, sen panelinde herkesinkini. ikiniz de birbirinizin testini çözerseniz karşılıklı uyum çıkar.</p></div>
</section>

<section class="features">
  <div class="feat"><h3>🔒 kopya yok</h3><p>tek hak. sorular tek tek gelir, cevap kilitlenir, geri dönüş yok. süre sunucuda tutulur. puanlama tarayıcıya hiç uğramaz, geliştirici araçlarını açan eli boş döner.</p></div>
  <div class="feat"><h3>📏 ideal + kırmızı çizgi</h3><p>"boyu 175-185 olsun, 165'in altı olmasın" de. aradaki değerler yakınlığa göre puan alır, ya hep ya hiç değil.</p></div>
  <div class="feat"><h3>🧠 trick ve tuzak sorular</h3><p>zeka sorusu, obscure meme, genel kültür... nerd sevmiyorsan genel kültür sorusunu tuzak yap: bilen kaybetsin. (bkz: bilgi yüktür)</p></div>
  <div class="feat"><h3>🧾 photoshop yemez</h3><p>her sonucun bir doğrulama linki var. biri "%99 çıktık" diye düzenlenmiş ekran görüntüsü atarsa link yalanlar.</p></div>
  <div class="feat"><h3>💘 karşılıklı uyum</h3><p>iki taraf da birbirinin testini çözünce iki yönlü uyum hesaplanır. yüksek çıkarsa eşleşme rozeti, gerisi size kalmış.</p></div>
  <div class="feat"><h3>🔐 kilitli mesaj</h3><p>"%80 üstü çıkanlar görsün" diye gizli bir not bırak. kim bilir, belki favori şarkın, belki bir menemen tarifi.</p></div>
</section>

<section class="center">
  ${bkz('nasıl çalışır', '/nasil')} ${bkz('hile koruması', '/nasil#hile')} ${bkz('keşfet', '/kesfet')}
</section>`;
  return layout(ctx, { body, bodyClass: 'home' });
}

// ---------------------------------------------------------------------------

export function loginPage(ctx, { next }) {
  const body = html`
<section class="narrow card">
  <h1>giriş</h1>
  <p class="muted">ekşi nick'in ve burada belirlediğin şifreyle. ekşi şifren değil; onu bize hiç söyleme, sormuyoruz da.</p>
  <form id="login-form" class="form" autocomplete="on" novalidate>
    <input type="hidden" name="next" value="${next || ''}">
    <label class="field"><span>ekşi nick'in</span><input name="nick" autocomplete="username" required maxlength="60" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
    <label class="field"><span>şifre (bu sitenin)</span><input name="password" type="password" autocomplete="current-password" required></label>
    <p class="form-error" role="alert" hidden></p>
    <button class="btn btn-block" type="submit">giriş yap</button>
  </form>
  <p class="small center">hesabın yok mu? (bkz: <a href="/kayit">kayıt ol</a>) · şifreni mi unuttun? olur öyle, (bkz: <a href="/kayit?sifre=1">tekrar doğrula</a>)</p>
</section>`;
  return layout(ctx, { title: 'giriş', body, script: 'login', noindex: true });
}

export function registerPage(ctx, { verification, reset, next }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="narrow">
  <div class="card">
    <h1>${reset ? 'şifremi unuttum' : "ekşi nick'inle kayıt ol"}</h1>
    <p class="muted">${
      reset
        ? "nick'in sahibi olduğunu bir kez daha kanıtla, yeni şifreni belirle. unutmak insana mahsus."
        : "ekşi'nin üçüncü taraflara açık bir \"ekşi ile giriş\" sistemi yok (bu site resmi değildir, ekşi ile bir bağı yoktur). o yüzden nick'in senin olduğunu eski usul kanıtlıyoruz: sana bir kod veriyoruz, sen onu ekşi'de kendi entry'lerinden birine ya da biyografine yazıyorsun, biz o herkese açık sayfaya bakıp görüyoruz. ekşi şifreni asla sormayız; soran olursa o biz değiliz."
    }</p>
    <div id="register-app" class="reg"></div>
  </div>
  <details class="card faq">
    <summary>kodu nereye yazacağım?</summary>
    <ol>
      <li><strong>entry (önerilen):</strong> kendi entry'lerinden birini düzenle, sonuna "edit: uyumluk-xxxxxx" diye kodu ekle (testini paylaşacağın entry de olur). entry'nin tarihine tıklayıp çıkan linki buraya yapıştır. çaylak entry'leri de direkt linkle görünür, yani çaylaklar da yapabilir. sadece kodu içeren yeni bir entry girme, moderasyona takılır. (bkz: boş entry)</li>
      <li><strong>biyografi:</strong> ekşi'de profiline git, "biyografi düzenle" ile kodu ekle ve kaydet.</li>
      <li><strong>ikisi de olmadıysa:</strong> ekşi bazen kapıdaki bot duvarıyla bizi de durdurur. o zaman "admin onayına gönder" seçeneği çıkar; bir admin kodu senin entry'nde ya da biyografinde gözüyle görüp onaylar.</li>
    </ol>
    <p class="small muted">kod sadece bu tarayıcıda geçerli ve 1 saat içinde kullanılmalı. doğrulama bitince kodu silebilirsin. kimse senin kodunla senin yerine giriş yapamaz; ama biri sana "şu kodu entry'ne yaz" derse yazma, o kod onun hesabını senin nick'inle açar. (bkz: sosyal mühendislik)</p>
  </details>
</section>`;
  return layout(ctx, {
    title: reset ? 'şifremi unuttum' : 'kayıt ol',
    body,
    script: 'register',
    noindex: true,
    data: { verification, reset: !!reset, next: next || '', mode: cfg.verify, manualFallback: cfg.manualFallback, eksiBase: cfg.eksiBaseUrls[0] },
  });
}

// ---------------------------------------------------------------------------

function statusChip(q) {
  if (!q.version_id) return html`<span class="chip chip-draft">taslak</span>`;
  if (q.status === 'closed') return html`<span class="chip chip-closed">kapalı</span>`;
  return html`<span class="chip chip-open">yayında</span>`;
}

// attempts.listForSolver returns at most this many rows
const SOLVED_SHOWN = 100;

export function panelPage(ctx, { quizzes, solved, recent, mutuals }) {
  const cfg = ctx.cfg;
  const u = ctx.user;
  const body = html`
<section class="panel-head">
  <div>
    <h1>@${u.nick}</h1>
    <p class="muted">${u.verified_at ? html`<span class="ok">✓ doğrulanmış ekşi nick'i</span>` : 'doğrulanmamış'} · ${eksiLink(cfg, u.nick)}</p>
  </div>
  <a class="btn" href="/panel/yeni">+ yeni test</a>
</section>

<section class="card">
  <h2>testlerim</h2>
  ${
    quizzes.length
      ? html`<ul class="qlist">${quizzes.map(
          (q) => html`<li class="qrow">
        <div class="qrow-main">
          <a class="qrow-title" href="/panel/test/${q.id}">${q.title || '(başlıksız test)'}</a>
          <div class="qrow-meta">${statusChip(q)} ${q.version_id ? html`<span>${q.solves} çözüm</span>${q.avg !== null ? html` · <span>ort. ${pct(q.avg)}</span>` : ''}` : html`<span>henüz yayınlanmadı</span>`}${q.version_id && q.draft_dirty ? html` · <span class="warn-text">yayınlanmamış değişiklik var</span>` : ''}</div>
        </div>
        <div class="qrow-actions">
          ${q.version_id ? html`<button class="btn btn-sm btn-ghost" data-copy="${cfg.publicUrl}/t/${q.slug}">linki kopyala</button><a class="btn btn-sm btn-ghost" href="/panel/test/${q.id}/sonuclar">sonuçlar</a>` : ''}
          <a class="btn btn-sm" href="/panel/test/${q.id}">düzenle</a>
        </div>
      </li>`,
        )}</ul>`
      : html`<div class="empty"><p>daha testin yok. kendini anlatamıyorsan sorularla anlat. (bkz: <a href="/panel/yeni">ilk testini hazırla</a>)</p></div>`
  }
</section>

${
  mutuals.length
    ? html`<section class="card">
  <h2>💘 karşılıklı uyumlar</h2>
  <p class="muted small">ikiniz de birbirinizin testini çözdünüz. karşılıklı uyum iki yönün geometrik ortalaması; sadece ikiniz görürsünüz, başlığa taşımak size kalmış.</p>
  <ul class="mlist">${mutuals.map(
    (m) => html`<li class="mrow ${m.mutual >= 70 ? 'mrow-hot' : ''}">${nickTag(cfg, m.nick)} <span class="mrow-num">${pct(m.mutual)}</span> <span class="muted small">(sen→o ${pct(m.out)}, o→sen ${pct(m.in)})</span>${m.mutual >= 70 ? html` <span class="chip chip-match">eşleşme</span>` : ''}</li>`,
  )}</ul>
</section>`
    : ''
}

<section class="card">
  <h2>beni son çözenler</h2>
  ${
    recent.length
      ? html`<ul class="alist">${recent.map(
          (r) => html`<li class="arow"><a href="/panel/sonuc/${r.id}">${nickTag(cfg, r.solver_nick, { link: false })}</a><span class="arow-num">${pct(r.percent)}</span>${bandTag(r.percent)}<span class="muted small">${r.title} · ${timeAgo(r.finished_at, cfg.now())}</span></li>`,
        )}</ul>`
      : html`<div class="empty"><p>henüz kimse çözmedi. linki bir entry'ye göm, sabret. sözlük yavaştır ama affetmez.</p></div>`
  }
</section>

<section class="card">
  <h2>çözdüklerim</h2>
  ${
    solved.length
      ? html`<ul class="alist">${solved.map(
          (s) => html`<li class="arow">${
            s.status === 'active'
              ? html`<a href="/t/${s.slug}">${s.title || 'test'}</a><span class="chip">yarım kaldı</span><a class="btn btn-sm" href="/t/${s.slug}/coz">devam et</a>`
              : html`<a href="${s.code ? `/s/${s.code}` : `/sonucum/${s.id}`}">${s.title || '(silinmiş test)'}</a><span class="arow-num">${pct(s.percent)}</span>${bandTag(s.percent)}<span class="muted small">${nickTag(cfg, s.owner_nick, { link: false })} · ${timeAgo(s.finished_at, cfg.now())}</span>`
          }</li>`,
        )}</ul>`
      : html`<div class="empty"><p>daha kimsenin testini çözmedin. hiç mi merak etmedin? (bkz: <a href="/kesfet">keşfet</a>)</p></div>`
  }
  ${solved.length >= SOLVED_SHOWN ? html`<p class="muted small solved-cut">burada son ${SOLVED_SHOWN} çözümün görünüyor, daha eskiler listede yok. linkleri hâlâ çalışıyor.</p>` : ''}
</section>

<section class="card" id="hesap">
  <h2>hesap</h2>
  <details class="sub">
    <summary>şifre değiştir</summary>
    <form id="pw-form" class="form">
      <label class="field"><span>mevcut şifre</span><input type="password" name="old" autocomplete="current-password" required></label>
      <label class="field"><span>yeni şifre (en az 8 karakter)</span><input type="password" name="new" autocomplete="new-password" minlength="8" required></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-sm" type="submit">değiştir</button>
    </form>
  </details>
  <details class="sub">
    <summary>hesabımı sil</summary>
    <p class="small">testlerin, cevapların ve sonuçların silinir, geri getirilemez. tek bir iz kalır: nick'inin geri döndürülemez bir özeti (hmac). o da aynı nick'le gelip çözdüğün testleri bir daha çözemeyesin diye. (bkz: <a href="/nasil#gizlilik">gizlilik</a>)</p>
    <button class="btn btn-sm btn-danger" id="delete-account">hesabımı kalıcı olarak sil</button>
  </details>
  <p><button class="btn btn-sm btn-ghost" id="logout">çıkış yap</button></p>
</section>`;
  return layout(ctx, { title: 'panelim', body, script: 'panel', noindex: true });
}

// ---------------------------------------------------------------------------

export function builderPage(ctx, { quiz, draft, versionNum }) {
  const body = html`<div id="builder-app" class="builder"><p class="muted">yükleniyor…</p></div>`;
  return layout(ctx, {
    title: draft.title || 'yeni test',
    body,
    script: 'builder',
    noindex: true,
    wide: true,
    bodyClass: 'is-builder',
    data: {
      quiz: { id: quiz.id, slug: quiz.slug, status: quiz.status, published: !!quiz.version_id, versionNum: versionNum || 0, dirty: !!quiz.draft_dirty },
      draft,
      publicUrl: ctx.cfg.publicUrl,
      ownerNick: ctx.user.nick,
    },
  });
}

// ---------------------------------------------------------------------------

export function quizPage(ctx, { quiz, data, attempt, solves, isOwner }) {
  const cfg = ctx.cfg;
  const u = ctx.user;
  const s = data.settings;
  const timed = data.questions.filter((q) => q.timeLimit > 0).length;
  const est = Math.max(1, Math.round(data.questions.reduce((t, q) => t + (q.timeLimit || 12), 0) / 60));
  let cta;
  if (isOwner) {
    cta = html`<div class="note">bu senin testin. kendi testini çözemezsin ama düzenleme ekranında <a href="/panel/test/${quiz.id}">önizleyebilirsin</a>.</div>
      <div class="cta-row"><button class="btn" data-copy="${cfg.publicUrl}/t/${quiz.slug}">linki kopyala</button><a class="btn btn-ghost" href="/panel/test/${quiz.id}/sonuclar">sonuçlar</a></div>`;
  } else if (attempt && attempt.status === 'done' && attempt.code) {
    cta = html`<div class="note">bu testi çözdün. tek hak vardı, kullandın 🙂</div><a class="btn btn-lg" href="/s/${attempt.code}">sonucumu gör</a>`;
  } else if (attempt && attempt.status === 'done' && attempt.percent !== null && attempt.percent !== undefined) {
    cta = html`<div class="note">bu testi çözdün. tek hak vardı, kullandın. sonuç kartın şu an kapalı.</div><a class="btn btn-lg" href="/sonucum/${attempt.id}">sonucuma git</a>`;
  } else if (attempt && attempt.status === 'done') {
    cta = html`<div class="note">bu testi bu nick'le daha önce çözmüşsün (sonuç kartı artık yok: hesap silinmiş ya da kart kaldırılmış). tek hak kuralı yüzünden tekrar çözülemiyor.</div>`;
  } else if (attempt) {
    const retry = cfg.moderation ? cfg.moderation.retryOf(attempt.id) : null;
    cta = retry
      ? html`<div class="note">${quiz.owner_nick ? `@${quiz.owner_nick}` : 'test sahibi'} sana bir hak daha verdi. baştan çözüyorsun, eski sonucun arşive kalktı.</div><a class="btn btn-lg" href="/t/${quiz.slug}/coz">${retry.fresh ? 'baştan başla' : 'kaldığın yerden devam et'}</a>`
      : html`<a class="btn btn-lg" href="/t/${quiz.slug}/coz">kaldığın yerden devam et</a>`;
  } else if (u && cfg.moderation && cfg.moderation.isBlocked(quiz.owner_id, u.id)) {
    cta = html`<div class="note">test sahibi seni bu testten uzak tutmak istemiş. sözlük geniş.</div>`;
  } else if (quiz.status !== 'open') {
    cta = html`<div class="note">bu test şu an yeni çözüm kabul etmiyor.</div>`;
  } else if (!u) {
    cta = html`<a class="btn btn-lg" href="/giris?next=${encodeURIComponent(`/t/${quiz.slug}`)}">ekşi nick'inle giriş yap ve başla</a><p class="small muted">hesabın yok mu? <a href="/kayit?next=${encodeURIComponent(`/t/${quiz.slug}`)}">1 dakikada kayıt ol</a></p>`;
  } else {
    cta = html`<button class="btn btn-lg" id="start" data-slug="${quiz.slug}">başla</button>`;
  }
  const body = html`
<article class="quiz-hero card">
  <p class="kicker">uyum testi · ${nickTag(cfg, quiz.owner_nick)} ${quiz.owner_verified ? html`<span class="ok" title="doğrulanmış ekşi nick'i">✓</span>` : ''} · ${eksiLink(cfg, quiz.owner_nick)}</p>
  <h1>${data.title}</h1>
  ${data.intro ? html`<div class="intro">${paragraphs(data.intro)}</div>` : ''}
  <ul class="facts">
    <li><strong>${data.questions.length}</strong> soru</li>
    <li>~<strong>${est}</strong> dk</li>
    ${timed ? html`<li><strong>${timed}</strong> süreli soru ⏱</li>` : ''}
    <li><strong>${solves}</strong> kişi çözdü</li>
  </ul>
  <div class="rules">
    <h2>kurallar</h2>
    <ul>
      <li><strong>tek hak.</strong> bir kere çözersin, tekrar yok.</li>
      <li><strong>geri dönüş yok.</strong> "kilitle"ye basınca cevabın kilitlenir.</li>
      <li><strong>doğru/yanlış söylenmez.</strong> sonunda sadece toplam uyumunu görürsün.</li>
      ${timed ? html`<li><strong>süreli sorularda</strong> süre sunucuda tutulur; sayfayı yenilemek süreyi durdurmaz. sekme değiştirmek de kayda geçer 👀</li>` : ''}
      ${s.ownerSeesAnswers ? html`<li><strong>${quiz.owner_nick ? `@${quiz.owner_nick}` : 'test sahibi'} cevaplarını görebilir.</strong> boyunu, kilonu yazdıysan o da görür.</li>` : html`<li>test sahibi tek tek cevaplarını görmez; toplam uyumunu ve kaç ⛔ / 🌟 aldığını görür.</li>`}
      <li>sonucun bir doğrulama linkiyle gelir; ekran görüntüsü alıp gönderebilirsin.</li>
    </ul>
  </div>
  <div class="cta">${cta}</div>
  ${u && !isOwner ? html`<p class="report-row"><button class="link-btn report-link" data-report-kind="quiz" data-report-target="${quiz.slug}">🚩 şikayet et</button></p>` : ''}
</article>`;
  return layout(ctx, { title: data.title, ogTitle: `${data.title} · uyum testi`, description: `@${quiz.owner_nick} ile ne kadar uyumlusun? ${data.questions.length} soruluk uyum testi.`, body, script: 'quiz' });
}

export function playPage(ctx, { quiz, data, attemptId }) {
  const body = html`
<section class="play">
  <header class="play-head">
    <a class="play-back" href="/t/${quiz.slug}" title="test sayfası">←</a>
    <div class="play-title"><strong>${data.title}</strong><span class="muted small">@${quiz.owner_nick}</span></div>
  </header>
  <div id="player" class="player" aria-live="polite"><p class="muted">yükleniyor…</p></div>
</section>`;
  return layout(ctx, {
    title: data.title,
    body,
    script: 'play',
    noindex: true,
    bodyClass: 'is-play',
    data: { attemptId, slug: quiz.slug, title: data.title, owner: quiz.owner_nick },
  });
}

// ---------------------------------------------------------------------------

export function resultPage(ctx, { a, rank, viewer, settings, mutual, v, backUrl = null }) {
  const cfg = ctx.cfg;
  const b = band(a.percent);
  const verifyUrl = `${cfg.publicUrl}/s/${a.code}`;
  const shortHost = cfg.publicUrl.replace(/^https?:\/\//, '');
  const shown = shownRank(rank, settings);
  const tryNum = a.try_num > 1 ? a.try_num : 0;
  const secretOpen = viewer === 'solver' && settings.secretText && a.percent >= settings.secretThreshold;
  const secretLocked = viewer === 'solver' && settings.secretText && a.percent < settings.secretThreshold;
  const dealHint = viewer === 'solver' && settings.showDealbreakerHint && a.deal > 0;
  const both = mutual && (viewer === 'solver' || viewer === 'owner') ? mutualView(viewer, a.percent, mutual) : null;
  const mine = viewer === 'solver' ? ownAnswers(a, v) : [];
  const body = html`
<section class="result">
  <div class="rcard" id="rcard">
    <div class="rcard-top"><span class="rcard-brand">${cfg.appName}</span><span>${fmtDate(a.finished_at)}</span></div>
    <div class="rcard-pair">${nickTag(cfg, a.solver_nick, { link: false })}<span class="x">×</span>${nickTag(cfg, a.owner_nick, { link: false })}</div>
    ${ring(a.percent, { size: 190, stroke: 16 })}
    <div class="rcard-label">${b.emoji} ${b.label}</div>
    ${bkz(b.bkz)}
    <p class="rcard-line">${b.line}</p>
    <div class="rcard-meta">“${a.quiz_title || 'silinmiş test'}”${tryNum ? html` · <span class="rcard-try">${tryNum}. deneme</span>` : ''}</div>
    ${shown ? html`<div class="rcard-rank">çözdüğü an: ${shown.total} kişi içinde ${shown.pos}.</div>` : ''}
    <div class="rcard-foot">doğrula: ${shortHost}/s/${a.code}</div>
  </div>

  <div class="result-side">
    ${both ? html`<div class="card result-mutual">💘 karşılıklı uyum ${pct(both.percent)} · sen ona ${pct(both.mine)}, o sana ${pct(both.theirs)}</div>` : ''}
    ${dealHint ? html`<div class="card result-deal">⛔ en az bir kırmızı çizgiye bastın. hangisi? söylemem. ${bkz('gizem')}</div>` : ''}
    <p class="verified">✓ bu sonuç ${cfg.appName} kayıtlarıyla eşleşiyor. ekran görüntüsünde bu kod yoksa ya da link başka bir şey gösteriyorsa sahtedir.</p>
    <div class="cta-row">
      <button class="btn" id="dl-png">resim olarak indir</button>
      <button class="btn btn-ghost" data-copy="${verifyUrl}">linki kopyala</button>
      <button class="btn btn-ghost" id="copy-entry">entry metnini kopyala</button>
    </div>
    ${viewer === 'solver' && settings.outro ? html`<div class="card outro"><h3>@${a.owner_nick} not bırakmış</h3>${paragraphs(settings.outro)}</div>` : ''}
    ${secretOpen ? html`<div class="card secret"><h3>🔓 kilitli mesaj açıldı</h3>${paragraphs(settings.secretText)}</div>` : ''}
    ${secretLocked ? html`<div class="card secret secret-locked"><h3>🔒 kilitli mesaj</h3><p>bu testte %${settings.secretThreshold} ve üstü çıkanlara özel bir mesaj var. bu sefer olmadı.</p></div>` : ''}
    ${
      mine.length
        ? html`<details class="card my-answers"><summary>verdiğin cevaplar</summary><ol class="my-answers-list">${mine.map(
            (m) => html`<li><div class="my-q">${m.prompt}</div><div class="my-a">${m.answer}</div></li>`,
          )}</ol><p class="small muted">hangisinin kaç puan getirdiğini söylemiyorum. ${bkz('sır küpü')}</p></details>`
        : ''
    }
    ${viewer === 'owner' ? html`<p><a class="btn btn-ghost" href="/panel/sonuc/${a.id}">cevaplarını ve puan dökümünü gör</a></p>` : ''}
    ${viewer === 'solver' && !mutual && a.owner_nick ? html`<div class="card"><p>@${a.owner_nick} de senin testini çözsün mü? ${bkz('karşılıklı uyum')}</p><a class="btn btn-sm" href="/panel">kendi testini hazırla / linkini paylaş</a></div>` : ''}
    ${
      viewer === 'solver'
        ? html`<div class="card card-actions"><h3>kartın</h3><p class="small muted">kaldırırsan bu link açılmaz olur. istersen sonra yeni bir link alırsın, eski link yine açılmaz.</p><div class="cta-row"><button class="btn btn-sm btn-ghost" id="card-new">yeni kart linki</button><button class="btn btn-sm btn-danger" id="card-revoke">kartı kaldır</button></div></div>`
        : ''
    }
    ${ctx.user && viewer !== 'solver' ? html`<p class="report-row"><button class="btn btn-sm btn-ghost" data-report-kind="result" data-report-target="${a.code}">şikayet et</button></p>` : ''}
    ${viewer === 'guest' ? html`<p class="small muted">sen de ${cfg.appName}'ta test hazırla: ${bkz('kayıt ol', '/kayit')}</p>` : ''}
  </div>
</section>`;
  return layout(ctx, {
    title: `%${a.percent} uyum`,
    ogTitle: `@${a.solver_nick || 'biri'} × @${a.owner_nick || 'biri'}: %${a.percent} uyum`,
    description: `${b.emoji} ${b.label} · ${a.quiz_title || ''}`,
    body,
    script: 'result',
    noindex: true,
    data: {
      percent: a.percent,
      label: b.label,
      emoji: b.emoji,
      bkz: b.bkz,
      line: b.line,
      solver: a.solver_nick,
      owner: a.owner_nick,
      title: a.quiz_title,
      date: fmtDate(a.finished_at),
      rank: shown,
      tryNum,
      code: a.code,
      url: verifyUrl,
      quizUrl: `${cfg.publicUrl}/t/${a.slug}`,
      host: shortHost,
      app: cfg.appName,
      viewer,
      attemptId: viewer === 'solver' ? a.id : null,
      backUrl: viewer === 'solver' ? backUrl : null,
    },
  });
}

// ---------------------------------------------------------------------------

export function quizResultsPage(ctx, { quiz, rows, stats, perQuestion, active }) {
  const cfg = ctx.cfg;
  const mod = cfg.moderation;
  const blocks = mod && ctx.user ? mod.listBlocks(ctx.user.id) : [];
  const tries = mod ? mod.tryNums(quiz.id) : new Map();
  const blockedKeys = mod && ctx.user ? mod.blockedUserIds(ctx.user.id) : new Set();
  const body = html`
<section class="panel-head">
  <div><p class="kicker"><a href="/panel">← panel</a></p><h1>${quiz.title || '(başlıksız)'}</h1><p class="muted">${statusChip(quiz)} · <a href="/t/${quiz.slug}">${cfg.publicUrl.replace(/^https?:\/\//, '')}/t/${quiz.slug}</a></p></div>
  <div class="cta-row"><button class="btn btn-ghost" data-copy="${cfg.publicUrl}/t/${quiz.slug}">linki kopyala</button><a class="btn" href="/panel/test/${quiz.id}">düzenle</a></div>
</section>
<section class="stats">
  <div class="stat"><span class="stat-n">${stats.count}</span><span>çözüm</span></div>
  <div class="stat"><span class="stat-n">${pct(stats.avg)}</span><span>ortalama</span></div>
  <div class="stat"><span class="stat-n">${pct(stats.median)}</span><span>medyan</span></div>
  <div class="stat"><span class="stat-n">${pct(stats.max)}</span><span>en yüksek</span></div>
  ${active ? html`<div class="stat"><span class="stat-n">${active}</span><span>şu an çözüyor</span></div>` : ''}
</section>
${stats.count ? html`<section class="card"><h2>dağılım</h2>${histogram(stats.hist)}</section>` : ''}
<section class="card">
  <h2>çözenler</h2>
  ${
    rows.length
      ? html`<table class="table"><thead><tr><th>#</th><th>nick</th><th>uyum</th><th class="hide-sm">karşılıklı</th><th class="hide-sm">tarih</th><th></th></tr></thead><tbody>
    ${rows.map(
      (r, i) => html`<tr class="${r.hidden ? 'row-hidden' : ''}">
      <td>${i + 1}</td>
      <td>${nickTag(cfg, r.solver_nick)} ${r.blur_total ? html`<span class="chip chip-blur" title="süreli sorularda sekmeden çıkma sayısı. kanıt değildir: bildirim, arama da sayılır">👀 ${r.blur_total}</span>` : ''} ${r.deal ? html`<span class="chip" title="kırmızı çizgi">⛔ ${r.deal}</span>` : ''} ${r.gold ? html`<span class="chip" title="altın cevap">🌟 ${r.gold}</span>` : ''}</td>
      <td><strong>${pct(r.percent)}</strong> <span class="hide-sm">${bandTag(r.percent)}</span></td>
      <td class="hide-sm">${r.mutual ? html`${pct(r.mutual.percent)}${r.mutual.percent >= 70 ? ' 💘' : ''}` : html`<span class="muted">–</span>`}</td>
      <td class="hide-sm muted small">${fmtDateTime(r.finished_at)}${r.version_num > 1 ? html` · v${r.version_num}` : ''}</td>
      <td class="nowrap"><a class="btn btn-sm btn-ghost" href="/panel/sonuc/${r.id}">detay</a> <button class="btn btn-sm btn-ghost" data-hide="${r.id}" data-hidden="${r.hidden ? 1 : 0}">${r.hidden ? 'göster' : 'gizle'}</button>${
        (tries.get(r.id) || 1) < 3 && !r.scrubbed && !blockedKeys.has(r.solver_id)
          ? html` <button class="btn btn-sm btn-ghost" data-retry="${r.id}" data-nick="${r.solver_nick || ''}" title="çözümü arşivlenir, baştan çözer">bir hak daha ver</button>`
          : ''
      }${blockedKeys.has(r.solver_id) ? html` <span class="chip">engelli</span>` : html` <button class="btn btn-sm btn-ghost" data-block="${r.id}" data-nick="${r.solver_nick || ''}">engelle</button>`}</td>
    </tr>`,
    )}</tbody></table>`
      : html`<div class="empty"><p>henüz çözen yok.</p></div>`
  }
</section>
${blocksSection(blocks)}
${
  perQuestion
    ? html`<section class="card">
  <h2>soru soru (son sürüm, v${perQuestion.versionNum})</h2>
  <p class="muted small">ortalama puan ve en çok puan kaybettiren sorular. kırmızı çizgi sayısı o soruda kaç kişinin ⛔'ya bastığını gösterir.</p>
  <ul class="pq">${perQuestion.items.map(
    (it) => html`<li><div class="pq-q"><span class="type-ico" title="${TYPES[it.type].label}">${TYPES[it.type].icon}</span> ${it.prompt}</div><div class="pq-bar">${pctBar(it.avg)}<span>${pct(it.avg)}</span>${it.deal ? html`<span class="chip">⛔ ${it.deal}</span>` : ''}${it.timeouts ? html`<span class="chip">⏱ ${it.timeouts}</span>` : ''}</div></li>`,
  )}</ul>
</section>`
    : ''
}`;
  return layout(ctx, { title: `sonuçlar: ${quiz.title}`, body, script: 'results', noindex: true, wide: true });
}

function histogram(hist) {
  const max = Math.max(1, ...hist);
  return raw(
    `<div class="hist">${hist
      .map((n, i) => {
        const h = Math.round((n / max) * 100);
        return `<div class="hist-col" title="%${i * 10}-${i === 9 ? 100 : i * 10 + 9}: ${n} kişi"><svg viewBox="0 0 10 100" preserveAspectRatio="none" class="hist-svg"><rect x="0" y="${100 - h}" width="10" height="${h}" class="hist-bar"/></svg><span>${i * 10}</span></div>`;
      })
      .join('')}</div>`,
  );
}

export function attemptPage(ctx, { a, v, settings, mutual }) {
  const cfg = ctx.cfg;
  const items = JSON.parse(a.breakdown || '[]');
  const answers = JSON.parse(a.answers || '{}');
  const byId = new Map(v.data.questions.map((q) => [q.id, q]));
  const showAnswers = settings.ownerSeesAnswers && !a.scrubbed;
  const dur = a.finished_at && a.started_at ? Math.max(1, Math.round((a.finished_at - a.started_at) / 60000)) : null;
  const vibeOf = (vv) => VIBES.find((x) => x.v === vv) || VIBES[2];
  const sorted = items.slice().sort((x, y) => y.l - x.l);
  const body = html`
<section class="panel-head">
  <div><p class="kicker"><a href="/panel/test/${a.quiz_id}/sonuclar">← sonuçlar</a></p>
  <h1>${nickTag(cfg, a.solver_nick)} <span class="muted">→</span> ${pct(a.percent)}</h1>
  <p class="muted">${bandTag(a.percent)} · ${fmtDateTime(a.finished_at)}${dur ? ` · ${dur} dk sürdü` : ''} · v${a.version_num}${a.try_num > 1 ? ` · ${a.try_num}. deneme` : ''}${a.rank_pos && a.rank_total ? ` · çözdüğü an: ${a.rank_total} kişi içinde ${a.rank_pos}.` : ''} ${a.solver_nick ? html`· ${eksiLink(cfg, a.solver_nick)}` : ''}</p></div>
  <div class="cta-row">${a.code ? html`<a class="btn btn-ghost" href="/s/${a.code}">sonuç kartı</a>` : ''}</div>
</section>
<section class="stats">
  <div class="stat"><span class="stat-n">${Math.round((a.raw || 0) * 100)}</span><span>ham puan</span></div>
  <div class="stat"><span class="stat-n">${a.deal || 0}</span><span>⛔ kırmızı çizgi</span></div>
  <div class="stat"><span class="stat-n">${a.gold || 0}</span><span>🌟 altın cevap</span></div>
  <div class="stat"><span class="stat-n">${a.blur_total || 0}</span><span>👀 sekme değişimi</span></div>
  ${mutual ? html`<div class="stat"><span class="stat-n">${pct(mutual.percent)}</span><span>💘 karşılıklı · sen ona ${pct(mutual.back)}, o sana ${pct(a.percent)}</span></div>` : ''}
</section>
${
  !showAnswers
    ? html`<section class="card"><p>${a.scrubbed ? 'bu kişi hesabını sildi, cevapları da silindi.' : 'bu sürümde "cevapları görebileyim" kapalıydı, çözene de böyle söylendi. o yüzden sadece toplamı görüyorsun.'}</p></section>`
    : html`<section class="card">
  <h2>puanı en çok düşürenler</h2>
  <ol class="lost">${sorted
    .filter((it) => it.l > 0.5)
    .slice(0, 3)
    .map((it) => html`<li>${byId.get(it.id)?.prompt || '?'} <span class="muted">−${String(it.l).replace('.', ',')} puan</span></li>`)}</ol>
</section>
<section class="card">
  <h2>cevaplar</h2>
  <ul class="answers">${v.data.questions.map((q, i) => {
    const it = items.find((x) => x.id === q.id) || { s: 0, w: 0, l: 0 };
    const rec = answers[q.id];
    let vibe = null;
    if (q.type === 'single' && rec && !rec.to) vibe = vibeOf(q.options.find((o) => o.id === rec.v)?.vibe ?? 0);
    if (q.type === 'text') vibe = vibeOf(it.c ? q.vibeRight : q.vibeWrong);
    return html`<li class="ans">
      <div class="ans-q"><span class="ans-n">${i + 1}</span> ${q.prompt} ${it.w === 0 ? html`<span class="chip">eğlence</span>` : ''}</div>
      <div class="ans-a">${summarizeAnswer(q, rec)} ${q.type === 'text' && rec && !rec.to ? html`<span class="chip ${it.c ? 'chip-ok' : ''}">${it.c ? 'bildi' : 'bilemedi'}</span>` : ''} ${vibe ? html`<span title="${vibe.label}">${vibe.emoji}</span>` : ''} ${it.d ? html`<span class="chip chip-deal">⛔ kırmızı çizgi</span>` : ''} ${it.g ? html`<span class="chip">🌟 altın</span>` : ''} ${rec && rec.b ? html`<span class="chip chip-warn" title="bu soruda sekme değiştirdi">👀 ${rec.b}</span>` : ''}</div>
      ${q.type === 'number' ? html`<div class="ans-hint muted small">idealin: ${fmtNumber(q, q.ideal[0])}–${fmtNumber(q, q.ideal[1])}, kırmızı çizgiler: ${fmtNumber(q, q.zero[0])} / ${fmtNumber(q, q.zero[1])}</div>` : ''}
      <div class="ans-score">${pctBar(it.s * 100)}<span class="small">${Math.round(it.s * 100)} puan${it.w ? html` · ağırlık ${it.w}${it.l ? html` · −${String(it.l).replace('.', ',')}` : ''}` : ''}${rec && Number.isFinite(rec.ms) ? html` · ${Math.round(rec.ms / 1000)} sn` : ''}</span></div>
    </li>`;
  })}</ul>
</section>`
}`;
  return layout(ctx, { title: `@${a.solver_nick || 'silinmiş'} sonucu`, body, noindex: true, wide: true });
}

// ---------------------------------------------------------------------------

export const EXPLORE_PER_PAGE = 30;

const explorePageUrl = (n) => (n <= 1 ? '/kesfet' : `/kesfet?sayfa=${n}`);

export function explorePage(ctx, { items, pageNo = 1, hasMore = false }) {
  const cfg = ctx.cfg;
  const pager =
    pageNo > 1 || hasMore
      ? html`<nav class="pager" aria-label="keşfet sayfaları">${pageNo > 1 ? html`<a class="btn btn-ghost pager-prev" rel="prev" href="${explorePageUrl(pageNo - 1)}">← daha yeni testler</a>` : ''}${pageNo > 1 ? html`<span class="muted small pager-at">sayfa ${pageNo}</span>` : ''}${hasMore ? html`<a class="btn btn-ghost pager-next" rel="next" href="${explorePageUrl(pageNo + 1)}">daha eski testler →</a>` : ''}</nav>`
      : '';
  const body = html`
<section class="panel-head"><div><h1>keşfet</h1><p class="muted">sahibinin "keşfet'te göster" dediği testler. çoğu test sadece ekşi'deki linkle paylaşılır, burası vitrin.</p></div></section>
${
  items.length
    ? html`<ul class="cards">${items.map(
        (q) => html`<li class="card qcard"><a class="qcard-title" href="/t/${q.slug}">${q.title}</a><p class="muted small">${nickTag(cfg, q.ownerNick)} · ${q.questions} soru · ${q.solves} çözüm · ${timeAgo(q.updatedAt, cfg.now())}</p>${q.intro ? html`<p class="qcard-intro">${q.intro.slice(0, 160)}${q.intro.length > 160 ? '…' : ''}</p>` : ''}</li>`,
      )}</ul>`
    : pageNo > 1
      ? html`<div class="card empty"><p>bu kadar eskiye gidemedik, burada test kalmamış. (bkz: <a href="/kesfet">keşfet'in başı</a>)</p></div>`
      : html`<div class="card empty"><p>keşfet bomboş. ya herkes utangaç ya da sen çok erken geldin. (bkz: <a href="/panel/yeni">ilk olmak</a>)</p></div>`
}
${pager}`;
  return layout(ctx, { title: pageNo > 1 ? `keşfet · sayfa ${pageNo}` : 'keşfet', body, noindex: pageNo > 1 && !items.length });
}

export function profilePage(ctx, { nick, quizzes, verified }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="panel-head"><div><h1>@${nick} ${verified ? html`<span class="ok" title="doğrulanmış ekşi nick'i">✓</span>` : ''}</h1><p class="muted">${eksiLink(cfg, nick)}</p></div>
  ${ctx.user && ctx.user.nick !== nick ? html`<div class="cta-row"><button class="link-btn report-link" data-report-kind="user" data-report-target="${nick}">🚩 şikayet et</button></div>` : ''}</section>
<section class="card">
  <h2>herkese açık testleri</h2>
  ${
    quizzes.length
      ? html`<ul class="alist">${quizzes.map((q) => html`<li class="arow"><a href="/t/${q.slug}">${q.title}</a><span class="muted small">${q.solves} çözüm</span></li>`)}</ul>`
      : html`<div class="empty"><p>keşfet'te gösterdiği bir test yok. linkini ekşi'de paylaşmış olabilir.</p></div>`
  }
</section>`;
  return layout(ctx, { title: `@${nick}`, body });
}

// ---------------------------------------------------------------------------

export function howPage(ctx) {
  const cfg = ctx.cfg;
  const dec = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
  const vibeRows = VIBES.map((v) => html`<tr><td>${v.emoji}</td><td>${v.label}</td><td>${dec(v.score)}</td><td class="small muted">${v.hint}</td></tr>`);
  const impRows = IMPORTANCE.map((i) => html`<tr><td>${i.label}</td><td>${i.weight}</td></tr>`);
  const deals = Object.values(DEAL_MODES).map((d, i) => html`${i ? ', ' : ''}<strong>${d.label}</strong> ×${dec(d.mult)}`);
  const gold = Math.round(GOLD_BONUS * 100);
  const goldCap = Math.round(GOLD_CAP * 100);
  const body = html`
<article class="doc card">
  <h1>nasıl çalışır?</h1>
  <p>${cfg.appName}, ekşi'de "testimi çözün" diye link atmanın kopyasız hali. test sahibi soruları ve gizli puanlamayı hazırlar, çözen tek hakla çözer ve sadece toplam uyumunu görür. hangi cevabın ne getirdiğini çözen hiçbir zaman görmez. (bkz: gizem)</p>
  <p class="small muted">içindekiler: ${bkz('test sahibi', '#sahip')} ${bkz('puanlama', '#puan')} ${bkz('hile koruması', '#hile')} ${bkz('ekşi doğrulaması', '#dogrulama')} ${bkz('gizlilik', '#gizlilik')} ${bkz('kurallar', '#kurallar')} ${bkz('resmi değildir', '#resmi')}</p>

  <h2 id="sahip">test sahibi ne yapar?</h2>
  <ul>
    <li>soru ekler: ${Object.values(TYPES).map((t, i) => html`${i ? ', ' : ''}<strong>${t.label}</strong>`)}. isterse hazır soru bankasından seçer.</li>
    <li>her soruya gizli bir <strong>önem</strong> verir: "sadece eğlence"den "hayati"ye kadar.</li>
    <li>her cevaba gizlice bir işaret iliştirir: ⛔ kırmızı çizgi, 🚩 red flag, 😐 nötr, 💚 green flag, 💖 tam aradığım, 🌟 altın cevap.</li>
    <li>sayı sorularında (boy, kilo, yaş, uyku saati...) bir <strong>ideal aralık</strong> ve <strong>kırmızı çizgiler</strong> belirler; isterse çizginin ötesi direkt ⛔ olur.</li>
    <li>yazılı cevaplı sorularda kabul edilen cevapları ve "bilirse / bilmezse" ne olacağını seçer. nerd sevmiyorsan genel kültür sorusunu tuzak yap: bilen 🚩 alsın. (bkz: bilgi yüktür)</li>
    <li>isterse soruya süre koyar, zeka ve meme sorularında google'a bakılmasın diye.</li>
  </ul>

  <h2 id="puan">puan nasıl hesaplanır?</h2>
  <p>kısaca: her soru 0 ile 1 arasında bir puan alır, sonra soruların önemine göre ağırlıklı ortalaması alınır, en sonda altın cevaplar ve kırmızı çizgiler devreye girer. çıkan sayı yüzdeye çevrilir. hepsi sunucuda, test bitince hesaplanır.</p>
  <div class="two">
    <table class="table"><thead><tr><th></th><th>işaret</th><th>puan</th><th></th></tr></thead><tbody>${vibeRows}</tbody></table>
    <table class="table"><thead><tr><th>önem</th><th>ağırlık</th></tr></thead><tbody>${impRows}</tbody></table>
  </div>
  <h3>soru başına puan (0–1)</h3>
  <ul>
    <li><strong>tek seçim:</strong> seçtiğin cevabın gizli işaretinin puanı.</li>
    <li><strong>çoklu seçim:</strong> test sahibinin sevdiği seçeneklerin ne kadarını senin de seçtiğine bakılır; sevmediği (🚩, ⛔) seçenekleri işaretlemek puandan düşer. yani "hepsini seçeyim de biri tutar" taktiği işlemez, az seçip kaçmak da kurtarmaz.</li>
    <li><strong>sayı:</strong> ideal aralıktaysan tam puan. aralıktan uzaklaştıkça puan yumuşakça azalır ve kırmızı çizgide sıfıra iner; ya hep ya hiç değil.</li>
    <li><strong>sıralama:</strong> senin sıran test sahibinin ideal sırasına ne kadar uzaksa o kadar az puan.</li>
    <li><strong>yazılı:</strong> türkçe karakter, büyük/küçük harf, noktalama ve ufak yazım hataları affedilir; "lülülü" ile "lülülülülülü" aynı sayılır. sayı modunda "dokuz", "kırk yedi", "ikinci" gibi yazılar da anlaşılır.</li>
    <li><strong>en iyi cevap tam puandır:</strong> bir soruda alınabilecek en yüksek puan 1 sayılır. test sahibi bir soruda en fazla 💚 verdiyse, 💚 seçen tam puanı alır; kimse "💖 yokmuş" diye cezalanmaz.</li>
    <li><strong>herkesin aynı puanı alacağı sorular sayılmaz:</strong> bütün cevapları aynı işaretli bir soru kimseyi ayırt etmez, o yüzden ortalamaya girmez. (bkz: sadece eğlence)</li>
  </ul>
  <h3>toplam</h3>
  <ul>
    <li><strong>önem ağırlıkları:</strong> ${IMPORTANCE.map((i) => i.weight).join(' / ')}. yani "hayati" bir soru, "az önemli" bir sorunun ${IMPORTANCE[IMPORTANCE.length - 1].weight} katı ağırlık taşır; "sadece eğlence" soruları puana hiç etki etmez.</li>
    <li><strong>önce altın cevaplar:</strong> her 🌟 ağırlıklı ortalamaya +${gold} puan ekler (toplamda en fazla +${goldCap}).</li>
    <li><strong>sonra kırmızı çizgiler:</strong> her ⛔ toplamı çarpar: ${deals}. hangisi olacağını test sahibi seçer. iki ⛔ iki kere çarpar. (bkz: kırmızı çizgi)</li>
    <li><strong>süre biterse:</strong> cevap vermediğin süreli soru, o sorudaki en kötü cevap sayılır. süreyi bilerek doldurup kırmızı çizgiden kaçmak yok.</li>
    <li><strong>süreli sorular "hazırım" bekler:</strong> süreli bir soru açılmadan önce "hazırım" düğmesi çıkar; sayaç sen ona bastığında başlar. çayı demlemeden basma.</li>
  </ul>

  <h2 id="hile">hile koruması</h2>
  <ul>
    <li><strong>tek hak:</strong> her ekşi nick'i bir testi bir kere çözer. hesabını silip aynı nick'le yeniden açsan da aynı testi tekrar çözemezsin.</li>
    <li><strong>kim çözdü belli:</strong> çözmek için ekşi nick'inin sana ait olduğunu kanıtlarsın. kim çözdü belli, kaç aldı belli.</li>
    <li><strong>puanlama sende değil:</strong> işaretler, önemler, kabul edilen cevaplar ve ideal aralıklar tarayıcıya hiç gönderilmez; kilitli mesaj da ancak test bitip eşik geçilince gelir. geliştirici araçlarını açan sadece soruyu görür.</li>
    <li><strong>soru soru:</strong> sorular tek tek gelir, cevap verince kilitlenir. geri dönüş yok, ileri atlama yok, iki kere cevaplamak yok.</li>
    <li><strong>süre sunucuda:</strong> sayaç sunucuda tutulur; sayfayı yenilemek, sekmeyi kapatmak süreyi durdurmaz. süre bittikten sonra gelen cevap kabul edilmez, o soru en kötü cevap sayılır.</li>
    <li><strong>karışık sıra:</strong> seçeneklerin sırası her çözende farklı karışır, sıralama soruları da hiçbir zaman ideal sırayla başlamaz. "b şıkkı" taktiği işlemez.</li>
    <li><strong>döküm yok:</strong> sonunda sadece toplam uyum görünür; soru soru dökümünü sadece test sahibi görür, o da "cevapları görebileyim" açıksa.</li>
    <li><strong>sekme takibi:</strong> süreli sorularda sekme değiştirirsen test sahibi 👀 sayısını görür.</li>
    <li><strong>photoshop yemez:</strong> her sonuç kartında bir doğrulama kodu var; kod <code>/s/kod</code> adresinde açılır. düzenlenmiş ekran görüntüsünü link yalanlar.</li>
    <li><strong>sürümler:</strong> test sahibi soruları sonradan değiştirse de eski sonuçlar eski sürümle kalır.</li>
  </ul>

  <h2 id="dogrulama">ekşi doğrulaması</h2>
  <p>ekşi sözlük'ün üçüncü taraflara açık bir "ekşi ile giriş" sistemi yok. o yüzden nick'in senin olduğunu eski usul kanıtlıyoruz:</p>
  <ol>
    <li><strong>önce entry yolu (önerilen):</strong> sana tek kullanımlık bir kod veriyoruz (<code>uyumluk-xxxxxx</code>). kodu kendi entry'lerinden birine "edit:" diye ekliyorsun, entry linkini yapıştırıyorsun. biz o entry'nin herkese açık sayfasına bakıyoruz: yazarı sen misin, kod entry'nin içinde mi.</li>
    <li><strong>olmazsa biyografi:</strong> aynı kodu ekşi profilindeki biyografine yazıyorsun, biz herkese açık profil sayfana bakıyoruz.</li>
    <li><strong>ekşi kapıyı kapatırsa admin:</strong> ekşi bazen sunuculardan gelen istekleri bot duvarına takar. o zaman "admin onayına gönder" seçeneği çıkar; bir admin kodu senin entry'nde ya da biyografinde gözüyle görüp onaylar.</li>
  </ol>
  <p><strong>ekşi şifreni asla sormayız.</strong> burada kullandığın şifre bu siteye özel, ayrı bir şifre. biri senden ekşi şifreni isterse ya da "şu kodu entry'ne yaz" diye başka bir kod verirse, o biz değiliz. doğrulama bitince kodu entry'nden silebilirsin.</p>

  <h2 id="gizlilik">gizlilik</h2>
  <ul>
    <li><strong>sakladıklarımız:</strong> ekşi nick'in, şifrenin scrypt ile tuzlanmış özeti (şifrenin kendisi değil), testlerin, cevapların ve sonuçların. e-posta, telefon, gerçek isim istemiyoruz.</li>
    <li><strong>kim neyi görür:</strong>
      <ul>
        <li>çözen: sadece kendi toplam uyumunu (ve varsa açılan kilitli mesajı).</li>
        <li>test sahibi: testini kimin çözdüğünü, herkesin toplam uyumunu, ⛔ / 🌟 / 👀 sayılarını ve soru başına ortalamaları. test ayarı açıksa verilen cevapları ve soru soru dökümünü de görür; bu çözmeden önce sana söylenir.</li>
        <li>karşılıklı uyum: sadece iki taraf görür.</li>
        <li>herkes: keşfet'e konmuş testleri, linki kendisiyle paylaşılan testleri ve sonuç kartlarını.</li>
      </ul>
    </li>
    <li><strong>sonuç kartları arama motorlarına kapalı:</strong> kart sayfaları <code>noindex</code>; linkleri tahmin edilemez, sadece paylaştığın kişiler görür.</li>
    <li><strong>çerezler:</strong> sadece oturum, güvenlik ve doğrulama için gereken çerezler var. reklam yok, takip yok, satacak verimiz de yok.</li>
    <li><strong>hesap silme:</strong> hesabını <a href="/panel#hesap">hesap sayfasından</a> (panelim → hesap) silebilirsin. testlerin, cevapların ve sonuçların silinir. geriye sadece nick'inin geri döndürülemez bir hmac özeti kalır; o da aynı nick'le gelip daha önce çözdüğün testleri yeniden çözemeyesin diye.</li>
  </ul>

  <h2 id="kurallar">kurallar</h2>
  <ul>
    <li>18 yaş ve üstü içindir.</li>
    <li>testlerde kişisel bilgi ya da iletişim bilgisi yok: gerçek isim, telefon, adres, iş yeri, okul, sosyal medya hesabı sorma ve yazma. kilitli mesaj da dahil, kimseyi ifşa etme.</li>
    <li>taciz, nefret söylemi, tehdit, müstehcenlik yok. birini hedef alan test yazma.</li>
    <li>başkası gibi davranma: başkasının nick'ini almaya ya da onun adına test yazmaya çalışma. (bkz: kimlik hırsızlığı)</li>
    <li>kurala uymayan bir test ya da sonuç görürsen <strong>şikayet</strong> düğmesini kullan.</li>
    <li>adminler kurallara uymayan testleri, sonuçları ve hesapları haber vermeden kaldırabilir.</li>
  </ul>

  <h2 id="resmi">resmi değildir</h2>
  <p>${cfg.appName} ekşi sözlük'ün resmi bir parçası değildir; ekşi sözlük ile hiçbir bağı, ortaklığı ya da onayı yoktur. ekşi'ciler için yapılmış bağımsız bir oyuncaktır. ekşi'den sadece herkese açık entry ve profil sayfalarını, sadece doğrulama için okuruz. bir sorun olursa ekşi'ye değil bize kızın. (bkz: alakası yok)</p>
</article>`;
  return layout(ctx, { title: 'nasıl çalışır', body });
}

// ---------------------------------------------------------------------------

// why a queued verification could not be checked automatically (verifications.note)
const QUEUE_REASONS = {
  unreachable: 'ekşi\'ye ulaşılamadı',
  layout: 'sayfa beklenmedik geldi',
  busy: 'yoğunluk',
  no_code: 'biyografide kod görülmedi',
};
const queueReasonLabel = (r) => (r ? QUEUE_REASONS[r] || r : 'elle onay modu');

export function adminPage(ctx, { queued, users, quizzes, stats }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="panel-head"><div><h1>admin</h1><p class="muted">doğrulama modu: <strong>${cfg.verify}</strong> · ${stats.users} kullanıcı · ${stats.quizzes} test · ${stats.solves} çözüm</p></div></section>
${reportsSection(cfg.moderation ? cfg.moderation.openGroups(30) : [], true)}
<section class="card">
  <h2>onay bekleyen doğrulamalar</h2>
  ${
    queued.length
      ? html`<table class="table"><thead><tr><th>nick</th><th>amaç</th><th>son kontrol</th><th>kod</th><th>yöntem</th><th>kanıt</th><th></th></tr></thead><tbody>${queued.map(
          (v) => html`<tr><td>@${v.nick}</td><td>${v.purpose === 'reset' ? 'şifre sıfırlama' : 'kayıt'}</td><td class="muted small">${queueReasonLabel(v.lastReason)}</td><td><code>${v.code}</code></td><td>${v.method}</td>
          <td><a class="ext" href="${v.method === 'entry' ? safeEvidence(cfg, v.evidence) : eksiProfileUrl(cfg, v.nick)}" target="_blank" rel="noopener noreferrer nofollow">kontrol et ↗</a></td>
          <td class="nowrap"><button class="btn btn-sm" data-approve="${v.id}" data-nick="${v.nick}" title="kanıttaki yazar @${v.nick} ise onayla">onayla</button> <button class="btn btn-sm btn-ghost" data-reject="${v.id}">reddet</button></td></tr>`,
        )}</tbody></table>`
      : html`<div class="empty"><p>bekleyen yok.</p></div>`
  }
</section>
<section class="card">
  <h2>son kullanıcılar</h2>
  <table class="table"><thead><tr><th>nick</th><th>yöntem</th><th>kayıt</th><th></th></tr></thead><tbody>${users.map(
    (u) => html`<tr class="${u.banned ? 'row-hidden' : ''}"><td>${u.nick ? html`<a href="/u/${encodeURIComponent(u.nick)}">@${u.nick}</a>` : html`<span class="muted">silinmiş</span>`}</td><td>${u.verify_method || '-'}</td><td class="small muted">${fmtDateTime(u.created_at)}</td>
    <td>${u.nick ? html`<button class="btn btn-sm btn-ghost" data-ban="${u.id}" data-banned="${u.banned ? 1 : 0}">${u.banned ? 'engeli kaldır' : 'engelle'}</button>` : ''}</td></tr>`,
  )}</tbody></table>
</section>
<section class="card">
  <h2>son testler</h2>
  <table class="table"><thead><tr><th>test</th><th>sahibi</th><th>durum</th><th></th></tr></thead><tbody>${quizzes.map(
    (q) => html`<tr><td>${q.version_id ? html`<a href="/t/${q.slug}">${q.title || '(başlıksız)'}</a>` : q.title || '(taslak)'}</td><td>@${q.owner_nick || '?'}</td><td>${q.status}</td>
    <td>${q.status !== 'deleted' ? html`<button class="btn btn-sm btn-ghost" data-kill="${q.id}">kaldır</button>` : ''}</td></tr>`,
  )}</tbody></table>
</section>`;
  return layout(ctx, { title: 'admin', body, script: 'admin', noindex: true, wide: true });
}

function safeEvidence(cfg, ev) {
  const m = /\/entry\/(\d{1,12})/.exec(String(ev || '')) || /^#?(\d{1,12})$/.exec(String(ev || '').trim());
  return m ? `${cfg.eksiBaseUrls[0]}/entry/${m[1]}` : cfg.eksiBaseUrls[0];
}

// ---------------------------------------------------------------------------

export function errorPage(ctx, status, message) {
  const ERROR_COPY = {
    400: { title: 'bir şeyler eksik ya da ters', line: 'formu bir daha kontrol et, olmadıysa sayfayı yenile.' },
    401: { title: 'önce giriş yap', line: 'kim olduğunu bilmeden kapıyı açamıyoruz. (bkz: ekşi nick)' },
    403: { title: 'buraya giremezsin', line: 'kapı kilitli, anahtar da sende değil. alınma, kural bu.' },
    404: { title: 'böyle bir şey yok', line: 'ya silindi ya hiç var olmadı. link bir yerde yamulmuş da olabilir.' },
    410: { title: 'artık yok', line: 'vardı, gitti. (bkz: her şey geçicidir)' },
    413: { title: 'bu biraz fazla', line: 'gönderdiğin şey sunucuya sığmadı. kısalt, öyle gel.' },
    429: { title: 'yavaş ol hocam', line: 'sunucu da insan. biraz soluklan, sonra devam.' },
    500: { title: 'bir şeyler patladı', line: 'sözlük gibi biz de ara ara çöküyoruz, birazdan tekrar dene.' },
    503: { title: 'biraz mola', line: 'sunucu nefesleniyor. birazdan tekrar dene.' },
  };
  const e = ERROR_COPY[status] || (status >= 500 ? ERROR_COPY[500] : { title: 'hata', line: '' });
  const isQuiz = status === 404 && /^\/t\//.test(ctx.path || '');
  const title = isQuiz ? 'böyle bir test yok' : e.title;
  // 5xx messages are generic anyway, the witty line says it better; 4xx keep the specific reason
  const msg = status >= 500 || isQuiz ? '' : message || '';
  const line = isQuiz ? 'ya silindi ya hiç var olmadı. (bkz: link yanlış kopyalanmış)' : e.line;
  const body = html`
<section class="narrow card center errorbox">
  <p class="err-code">${status}</p>
  <h1>${title}</h1>
  ${msg && msg !== line ? html`<p>${msg}</p>` : ''}
  ${line ? html`<p class="muted">${line}</p>` : ''}
  <p>${bkz('ana sayfa', '/')} ${status === 404 ? bkz('keşfet', '/kesfet') : ''}</p>
</section>`;
  return layout(ctx, { title, body, noindex: true });
}

// ---------------------------------------------------------------------------
// feature slots: each workstream adds new page functions directly below its own marker

// @@slot:result
/** The solver's own page for a result whose public card was taken down. */
export function revokedCardPage(ctx, { a, quiz, removedByAdmin = false }) {
  const body = html`
<section class="card revoked-card">
  <h1>kartın kaldırıldı</h1>
  ${
    removedByAdmin
      ? html`<p>“${(quiz && quiz.title) || 'silinmiş test'}” sonucunun kartı şikayet üzerine yönetici tarafından kaldırıldı. sonuç kayıtlı ama yeni kart linki verilemiyor.</p>
  <div class="cta-row"><a class="btn btn-ghost" href="/panel">panele dön</a></div>`
      : html`<p>“${(quiz && quiz.title) || 'silinmiş test'}” sonucunun herkese açık linki artık açılmıyor. sonuç silinmedi, sadece kart ortada yok. ${bkz('görünmezlik pelerini')}</p>
  <div class="cta-row"><button class="btn" id="card-new">yeni kart linki</button><a class="btn btn-ghost" href="/panel">panele dön</a></div>`
  }
</section>`;
  return layout(ctx, { title: 'kart kaldırıldı', body, script: 'result', noindex: true, data: { attemptId: a.id } });
}

/** Frozen rank (from finish) if it may be shown: enough solvers and in the top half only. */
function shownRank(rank, settings) {
  if (!settings || !settings.showRank || !rank) return null;
  const pos = Number(rank.rank);
  const total = Number(rank.total);
  if (!pos || !total || total < 5 || pos > Math.ceil(total / 2)) return null;
  return { pos, total };
}

/** Mutual compatibility from the viewer's side: "sen ona" is how well the viewer fits the other one. */
function mutualView(viewer, percent, mutual) {
  return viewer === 'solver'
    ? { percent: mutual.percent, mine: percent, theirs: mutual.back }
    : { percent: mutual.percent, mine: mutual.back, theirs: percent };
}

/** The solver's own answers in the order they saw them. Prompt and answer only: no vibes, no scores. */
function ownAnswers(a, v) {
  if (!v || !v.data || !Array.isArray(v.data.questions)) return [];
  let answers;
  let order;
  try {
    answers = JSON.parse(a.answers || '{}') || {};
    order = JSON.parse(a.qorder || '[]') || [];
  } catch {
    return [];
  }
  const byId = new Map(v.data.questions.map((q) => [q.id, q]));
  const ids = order.length ? order : v.data.questions.map((q) => q.id);
  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((q) => ({ prompt: q.prompt, answer: summarizeAnswer(q, answers[q.id]) }));
}


// @@slot:moderation
const REPORT_KIND_LABEL = { quiz: 'test', result: 'sonuç kartı', user: 'kullanıcı' };
const REPORT_QUIZ_STATUS = { open: 'yayında', closed: 'kapalı', deleted: 'silinmiş', draft: 'taslak' };

function reportsSection(groups, short = false) {
  return html`<section class="card reports">
  <h2>açık şikayetler ${groups.length ? html`<span class="chip chip-warn">${groups.length}</span>` : ''}</h2>
  ${
    groups.length
      ? html`<ul class="report-list">${groups.map(
          (g) => html`<li class="report-item">
      <div class="report-head">
        <span class="chip">${REPORT_KIND_LABEL[g.kind] || g.kind}</span>
        ${g.info ? html`<a href="${g.info.href}">${g.info.title}</a>` : html`<span class="muted">${g.target} (artık yok)</span>`}
        ${g.info && g.info.owner ? html`<span class="muted small">@${g.info.owner}</span>` : ''}
        ${g.info && g.info.status ? html`<span class="muted small">${REPORT_QUIZ_STATUS[g.info.status] || g.info.status}${g.info.listed ? ' · keşfette' : ''}</span>` : ''}
        ${g.info && g.info.banned ? html`<span class="chip">engelli</span>` : ''}
        <strong class="report-count">${g.count} şikayet</strong>
      </div>
      <p class="small">${Object.entries(g.reasons).map(([k, n], i) => html`${i ? ' · ' : ''}${k}${n > 1 ? ` ×${n}` : ''}`)}</p>
      ${g.notes.length ? html`<ul class="report-notes">${g.notes.slice(0, short ? 3 : 50).map((n) => html`<li><span class="muted small">@${n.nick || '?'}:</span> ${n.note}</li>`)}</ul>` : ''}
      <div class="cta-row"><button class="btn btn-sm btn-danger" data-resolve="remove" data-kind="${g.kind}" data-target="${g.target}">kaldır</button> <button class="btn btn-sm btn-ghost" data-resolve="dismiss" data-kind="${g.kind}" data-target="${g.target}">reddet</button></div>
    </li>`,
        )}</ul>${short ? html`<p class="small"><a href="/admin/sikayetler">hepsi →</a></p>` : ''}`
      : html`<div class="empty"><p>açık şikayet yok. sözlük bugün sakin.</p></div>`
  }
</section>`;
}

export function reportsPage(ctx, { groups }) {
  const body = html`
<section class="panel-head"><div><p class="kicker"><a href="/admin">← admin</a></p><h1>şikayetler</h1><p class="muted">aynı şeye gelen şikayetler tek satırda. "kaldır" testi siler, sonuç kartını iptal eder ya da kullanıcıyı engeller.</p></div></section>
${reportsSection(groups)}`;
  return layout(ctx, { title: 'şikayetler', body, script: 'admin', noindex: true, wide: true });
}

function blocksSection(blocks) {
  return html`<section class="card blocks">
  <h2>engellediklerin</h2>
  <p class="muted small">bu nickler hiçbir testini çözemez, eski sonuçları gizlenir.</p>
  ${
    blocks.length
      ? html`<ul class="alist">${blocks.map(
          (b) => html`<li class="arow"><span>${b.nick ? `@${b.nick}` : html`<span class="muted">silinmiş hesap</span>`}</span><span class="muted small">${fmtDateTime(b.at)}</span><button class="btn btn-sm btn-ghost" data-unblock="${b.id}">kaldır</button></li>`,
        )}</ul>`
      : html`<div class="empty"><p>kimseyi engellemedin. (bkz: hoşgörü)</p></div>`
  }
</section>`;
}


// @@slot:player


// @@slot:copy
