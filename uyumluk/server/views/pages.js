// Server-rendered pages. All user content goes through html`` (escaped).

import { html, raw, paragraphs, fmtDate, fmtDateTime, timeAgo } from './html.js';
import { layout, nickTag, eksiLink, ring, bandTag, bkz, pctBar, eksiProfileUrl } from './layout.js';
import { band, VIBES, IMPORTANCE, DEAL_MODES, TYPES, GOLD_BONUS, GOLD_CAP } from '../../shared/vibes.js';
import { summarizeAnswer, fmtNumber } from '../../shared/schema.js';

const pct = (p) => (p === null || p === undefined ? '–' : `%${p}`);

// ---------------------------------------------------------------------------

export function homePage(ctx, { stats }) {
  const u = ctx.user;
  const body = html`
<section class="hero">
  <div class="hero-text">
    <p class="kicker">ekşi'ciler için uyum testi</p>
    <h1>testini yaz, linki entry'ye at,<br><span class="grad">kim ne kadar uyumlu gör.</span></h1>
    <p class="lead">boyundan menemen tercihine, red flag şarkıcılardan "duktur yok mu duktur"a kadar sorularını sen yazarsın. her cevaba <strong>gizlice</strong> puan verirsin. çözen tek hakla çözer, doğru/yanlış görmez, sadece uyumunu görür ve ekran görüntüsünü atar.</p>
    <div class="cta-row">
      ${u ? html`<a class="btn btn-lg" href="/panel/yeni">yeni test hazırla</a><a class="btn btn-ghost btn-lg" href="/panel">panelim</a>` : html`<a class="btn btn-lg" href="/kayit">ekşi nickinle başla</a><a class="btn btn-ghost btn-lg" href="/nasil">nasıl çalışıyor?</a>`}
    </div>
    ${stats && stats.solves > 0 ? html`<p class="muted small">şu ana kadar ${stats.quizzes} test, ${stats.solves} çözüm.</p>` : ''}
  </div>
  <div class="hero-card" aria-hidden="true">
    <div class="rcard rcard-demo">
      <div class="rcard-top"><span class="rcard-brand">${ctx.cfg.appName}</span><span>uyum sonucu</span></div>
      <div class="rcard-pair"><span>@hede hödö</span><span class="x">×</span><span>@kel mahmut</span></div>
      ${ring(87, { size: 150 })}
      <div class="rcard-label">😍 baya iyi</div>
      ${bkz('ilk buluşma')}
      <div class="rcard-meta">23 kişi içinde 2.</div>
    </div>
  </div>
</section>

<section class="steps">
  <div class="step"><span class="step-n">1</span><h3>soruları yaz</h3><p>hazır sorulardan seç ya da kendin yaz: tek/çoklu seçim, boy-kilo gibi sayılar, sıralama, yazılı cevaplı meme ve zeka soruları.</p></div>
  <div class="step"><span class="step-n">2</span><h3>gizlice puanla</h3><p>her soruya önem ver, her cevabı ⛔ kırmızı çizgi, 🚩 red flag, 😐 nötr, 💚 green flag, 💖 tam aradığım ya da 🌟 altın cevap diye işaretle. kimse görmez.</p></div>
  <div class="step"><span class="step-n">3</span><h3>linki paylaş</h3><p>linki entry'ne ya da mesaja yapıştır. çözenler ekşi nickiyle girer, kim çözdü belli olur.</p></div>
  <div class="step"><span class="step-n">4</span><h3>uyumu gör</h3><p>çözen sadece toplam uyumunu görür, sen panelinde herkesin sonucunu. ikiniz de birbirinizinkini çözerseniz karşılıklı uyum çıkar.</p></div>
</section>

<section class="features">
  <div class="feat"><h3>🔒 hile yok</h3><p>tek hak. sorular tek tek gelir, cevap kilitlenir, geri dönüş yok. süreli sorularda süre sunucuda tutulur. doğru cevaplar ve puanlar tarayıcıya hiç gelmez.</p></div>
  <div class="feat"><h3>📏 ideal + kırmızı çizgi</h3><p>"boyu 175-185 olsun, 165'in altı olmasın" de. aradaki değerler yakınlığa göre puan alır, 0 ya da 1 değil.</p></div>
  <div class="feat"><h3>🧠 trick ve tuzak sorular</h3><p>zeka sorusu, obscure meme, genel kültür... nerd sevmiyorsan genel kültür sorusunu tuzak yap: bilen kaybetsin.</p></div>
  <div class="feat"><h3>🧾 sahte ekran görüntüsü yok</h3><p>her sonucun bir doğrulama linki var. biri "%99 çıktı" diye photoshop atarsa link yalanlar.</p></div>
  <div class="feat"><h3>💘 karşılıklı uyum</h3><p>iki taraf da birbirinin testini çözünce iki yönlü uyum hesaplanır. yüksek çıkarsa eşleşme rozeti.</p></div>
  <div class="feat"><h3>🔐 kilitli mesaj</h3><p>"%80 üstü çıkanlar görsün" diye gizli bir not bırak. kim bilir, belki bir instagram kullanıcı adı.</p></div>
</section>

<section class="center">
  ${bkz('nasıl çalışır', '/nasil')} ${bkz('keşfet', '/kesfet')}
</section>`;
  return layout(ctx, { body, bodyClass: 'home' });
}

// ---------------------------------------------------------------------------

export function loginPage(ctx, { next }) {
  const body = html`
<section class="narrow card">
  <h1>giriş</h1>
  <p class="muted">ekşi nickin ve burada belirlediğin şifrenle.</p>
  <form id="login-form" class="form" autocomplete="on" novalidate>
    <input type="hidden" name="next" value="${next || ''}">
    <label class="field"><span>ekşi nickin</span><input name="nick" autocomplete="username" required maxlength="60" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
    <label class="field"><span>şifre</span><input name="password" type="password" autocomplete="current-password" required></label>
    <p class="form-error" role="alert" hidden></p>
    <button class="btn btn-block" type="submit">giriş yap</button>
  </form>
  <p class="small center">hesabın yok mu? <a href="/kayit">kayıt ol</a> · şifreni mi unuttun? <a href="/kayit?sifre=1">tekrar doğrula</a></p>
</section>`;
  return layout(ctx, { title: 'giriş', body, script: 'login', noindex: true });
}

export function registerPage(ctx, { verification, reset, next }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="narrow">
  <div class="card">
    <h1>${reset ? 'şifremi unuttum' : 'ekşi nickinle kayıt ol'}</h1>
    <p class="muted">${reset ? 'nickinin sahibi olduğunu tekrar kanıtla, yeni şifreni belirle.' : 'ekşi\'nin üçüncü taraflara açık bir "ekşi ile giriş" sistemi yok (bu site resmi değildir). o yüzden nickin senin olduğunu eski usul kanıtlıyoruz: sana bir kod veriyoruz, sen onu ekşi\'de bir entry\'ne ya da biyografine yazıyorsun, biz o herkese açık sayfaya bakıp görüyoruz. ekşi şifreni asla sormayız.'}</p>
    <div id="register-app" class="reg"></div>
  </div>
  <details class="card faq">
    <summary>kodu nereye yazacağım?</summary>
    <ol>
      <li><strong>entry (önerilen):</strong> kendi entry'lerinden birini düzenle, sonuna "edit: uyumluk-xxxxxx" diye kodu ekle (testini paylaşacağın entry de olur). entry'nin tarihine tıklayıp çıkan linki buraya yapıştır. çaylak entry'leri de direkt linkle görünür, yani çaylaklar da yapabilir. sadece kodu içeren yeni entry açma, moderasyona takılır.</li>
      <li><strong>biyografi:</strong> ekşi'de profiline git, "biyografi düzenle" ile kodu ekle ve kaydet.</li>
    </ol>
    <p class="small muted">kod sadece bu tarayıcıda geçerli ve 1 saat içinde kullanılmalı. doğrulama bitince kodu silebilirsin. kimse senin kodunla senin yerine giriş yapamaz; ama biri sana "şu kodu entry'ne yaz" derse yazma, o kod onun hesabını senin nickinle açar.</p>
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

export function panelPage(ctx, { quizzes, solved, recent, mutuals }) {
  const cfg = ctx.cfg;
  const u = ctx.user;
  const body = html`
<section class="panel-head">
  <div>
    <h1>@${u.nick}</h1>
    <p class="muted">${u.verified_at ? html`<span class="ok">✓ doğrulanmış ekşi nicki</span>` : 'doğrulanmamış'} · ${eksiLink(cfg, u.nick)}</p>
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
      : html`<div class="empty"><p>henüz testin yok. (bkz: <a href="/panel/yeni">ilk testini hazırla</a>)</p></div>`
  }
</section>

${
  mutuals.length
    ? html`<section class="card">
  <h2>💘 karşılıklı uyumlar</h2>
  <p class="muted small">ikiniz de birbirinizin testini çözdünüz. karşılıklı uyum iki yönün geometrik ortalaması.</p>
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
      : html`<div class="empty"><p>henüz kimse çözmedi. linkini bir entry'ye at, gerisi gelir.</p></div>`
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
              : html`<a href="${s.code ? `/s/${s.code}` : `/t/${s.slug}`}">${s.title || '(silinmiş test)'}</a><span class="arow-num">${pct(s.percent)}</span>${bandTag(s.percent)}<span class="muted small">${nickTag(cfg, s.owner_nick, { link: false })} · ${timeAgo(s.finished_at, cfg.now())}</span>`
          }</li>`,
        )}</ul>`
      : html`<div class="empty"><p>henüz kimsenin testini çözmedin. (bkz: <a href="/kesfet">keşfet</a>)</p></div>`
  }
</section>

<section class="card">
  <h2>hesap</h2>
  <details class="sub">
    <summary>şifre değiştir</summary>
    <form id="pw-form" class="form">
      <label class="field"><span>mevcut şifre</span><input type="password" name="old" autocomplete="current-password" required></label>
      <label class="field"><span>yeni şifre</span><input type="password" name="new" autocomplete="new-password" minlength="8" required></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="btn btn-sm" type="submit">değiştir</button>
    </form>
  </details>
  <details class="sub">
    <summary>hesabımı sil</summary>
    <p class="small">testlerin, cevapların ve nickin silinir. çözdüğün testleri silip tekrar çözemezsin: hile olmasın diye nickinin şifrelenmiş bir izi tutulur.</p>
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
  } else if (attempt && attempt.status === 'done') {
    cta = html`<div class="note">bu testi bu nickle daha önce çözmüşsün (sonuç kartı artık yok: hesap silinmiş ya da kart kaldırılmış). tek hak kuralı yüzünden tekrar çözülemiyor.</div>`;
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
    cta = html`<a class="btn btn-lg" href="/giris?next=${encodeURIComponent(`/t/${quiz.slug}`)}">ekşi nickinle giriş yap ve başla</a><p class="small muted">hesabın yok mu? <a href="/kayit?next=${encodeURIComponent(`/t/${quiz.slug}`)}">1 dakikada kayıt ol</a></p>`;
  } else {
    cta = html`<button class="btn btn-lg" id="start" data-slug="${quiz.slug}">başla</button>`;
  }
  const body = html`
<article class="quiz-hero card">
  <p class="kicker">uyum testi · ${nickTag(cfg, quiz.owner_nick)} ${quiz.owner_verified ? html`<span class="ok" title="doğrulanmış ekşi nicki">✓</span>` : ''} · ${eksiLink(cfg, quiz.owner_nick)}</p>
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
      <li><strong>geri dönüş yok.</strong> her cevap "kilitle" deyince kilitlenir.</li>
      <li><strong>doğru/yanlış söylenmez.</strong> sonunda sadece toplam uyumunu görürsün.</li>
      ${timed ? html`<li><strong>süreli sorular</strong> sunucuda ölçülür; sayfayı yenilemek süreyi durdurmaz. süreli sorularda sekme değiştirmek kayda geçer 👀</li>` : ''}
      ${s.ownerSeesAnswers ? html`<li><strong>${quiz.owner_nick ? `@${quiz.owner_nick}` : 'test sahibi'} cevaplarını görebilir.</strong> boyunu, kilonu yazdıysan o da görür.</li>` : html`<li>test sahibi sadece toplam uyumunu görür, tek tek cevaplarını görmez.</li>`}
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

export function resultPage(ctx, { a, rank, viewer, settings, mutual }) {
  const cfg = ctx.cfg;
  const b = band(a.percent);
  const verifyUrl = `${cfg.publicUrl}/s/${a.code}`;
  const shortHost = cfg.publicUrl.replace(/^https?:\/\//, '');
  const showRank = settings.showRank && rank && rank.total > 1;
  const secretOpen = viewer === 'solver' && settings.secretText && a.percent >= settings.secretThreshold;
  const secretLocked = viewer === 'solver' && settings.secretText && a.percent < settings.secretThreshold;
  const body = html`
<section class="result">
  <div class="rcard" id="rcard">
    <div class="rcard-top"><span class="rcard-brand">${cfg.appName}</span><span>${fmtDate(a.finished_at)}</span></div>
    <div class="rcard-pair">${nickTag(cfg, a.solver_nick, { link: false })}<span class="x">×</span>${nickTag(cfg, a.owner_nick, { link: false })}</div>
    ${ring(a.percent, { size: 190, stroke: 16 })}
    <div class="rcard-label">${b.emoji} ${b.label}</div>
    ${bkz(b.bkz)}
    <p class="rcard-line">${b.line}</p>
    <div class="rcard-meta">“${a.quiz_title || 'silinmiş test'}”${showRank ? html` · ${rank.total} kişi içinde ${rank.rank}.` : ''}</div>
    ${settings.showDealbreakerHint && a.deal > 0 ? html`<div class="rcard-deal">⛔ ${a.deal} kırmızı çizgiye takıldın</div>` : ''}
    ${mutual ? html`<div class="rcard-mutual">💘 karşılıklı uyum ${pct(mutual.percent)}</div>` : ''}
    <div class="rcard-foot">doğrula: ${shortHost}/s/${a.code}</div>
  </div>

  <div class="result-side">
    <p class="verified">✓ bu sonuç ${cfg.appName} kayıtlarıyla eşleşiyor. ekran görüntüsünde bu kod yoksa ya da link başka bir şey gösteriyorsa sahtedir.</p>
    <div class="cta-row">
      <button class="btn" id="dl-png">resim olarak indir</button>
      <button class="btn btn-ghost" data-copy="${verifyUrl}">linki kopyala</button>
      <button class="btn btn-ghost" id="copy-entry">entry metni kopyala</button>
    </div>
    ${viewer === 'solver' && settings.outro ? html`<div class="card outro"><h3>@${a.owner_nick}'dan not</h3>${paragraphs(settings.outro)}</div>` : ''}
    ${secretOpen ? html`<div class="card secret"><h3>🔓 kilitli mesaj açıldı</h3>${paragraphs(settings.secretText)}</div>` : ''}
    ${secretLocked ? html`<div class="card secret secret-locked"><h3>🔒 kilitli mesaj</h3><p>bu testte %${settings.secretThreshold} ve üstü çıkanlara özel bir mesaj var. bu sefer olmadı.</p></div>` : ''}
    ${viewer === 'owner' ? html`<p><a class="btn btn-ghost" href="/panel/sonuc/${a.id}">cevaplarını ve puan dökümünü gör</a></p>` : ''}
    ${viewer === 'solver' && !mutual && a.owner_nick ? html`<div class="card"><p>@${a.owner_nick} de senin testini çözsün mü? ${bkz('karşılıklı uyum')}</p><a class="btn btn-sm" href="/panel">kendi testini hazırla / linkini paylaş</a></div>` : ''}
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
      rank: showRank ? rank : null,
      mutual: mutual ? mutual.percent : null,
      deal: settings.showDealbreakerHint ? a.deal : 0,
      code: a.code,
      url: verifyUrl,
      quizUrl: `${cfg.publicUrl}/t/${a.slug}`,
      host: shortHost,
      app: cfg.appName,
      viewer,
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
  <p class="muted">${bandTag(a.percent)} · ${fmtDateTime(a.finished_at)}${dur ? ` · ${dur} dk sürdü` : ''} · v${a.version_num} ${a.solver_nick ? html`· ${eksiLink(cfg, a.solver_nick)}` : ''}</p></div>
  <div class="cta-row">${a.code ? html`<a class="btn btn-ghost" href="/s/${a.code}">sonuç kartı</a>` : ''}</div>
</section>
<section class="stats">
  <div class="stat"><span class="stat-n">${Math.round((a.raw || 0) * 100)}</span><span>ham puan</span></div>
  <div class="stat"><span class="stat-n">${a.deal || 0}</span><span>⛔ kırmızı çizgi</span></div>
  <div class="stat"><span class="stat-n">${a.gold || 0}</span><span>🌟 altın cevap</span></div>
  <div class="stat"><span class="stat-n">${a.blur_total || 0}</span><span>👀 sekme değişimi</span></div>
  ${mutual ? html`<div class="stat"><span class="stat-n">${pct(mutual.percent)}</span><span>💘 karşılıklı</span></div>` : ''}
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

export function explorePage(ctx, { items }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="panel-head"><div><h1>keşfet</h1><p class="muted">sahibinin "keşfet'te göster" dediği testler. çoğu test sadece ekşi'deki linkle paylaşılır.</p></div></section>
${
  items.length
    ? html`<ul class="cards">${items.map(
        (q) => html`<li class="card qcard"><a class="qcard-title" href="/t/${q.slug}">${q.title}</a><p class="muted small">${nickTag(cfg, q.ownerNick)} · ${q.questions} soru · ${q.solves} çözüm · ${timeAgo(q.updatedAt, cfg.now())}</p>${q.intro ? html`<p class="qcard-intro">${q.intro.slice(0, 160)}${q.intro.length > 160 ? '…' : ''}</p>` : ''}</li>`,
      )}</ul>`
    : html`<div class="card empty"><p>burası henüz boş. ilk sen ol: (bkz: <a href="/panel/yeni">test hazırla</a>)</p></div>`
}`;
  return layout(ctx, { title: 'keşfet', body });
}

export function profilePage(ctx, { nick, quizzes, verified }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="panel-head"><div><h1>@${nick} ${verified ? html`<span class="ok" title="doğrulanmış ekşi nicki">✓</span>` : ''}</h1><p class="muted">${eksiLink(cfg, nick)}</p></div>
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
  const vibeRows = VIBES.map((v) => html`<tr><td>${v.emoji}</td><td>${v.label}</td><td>${Math.round(v.score * 100)}</td><td class="small muted">${v.hint}</td></tr>`);
  const impRows = IMPORTANCE.map((i) => html`<tr><td>${i.label}</td><td>${i.weight}</td></tr>`);
  const body = html`
<article class="doc card">
  <h1>nasıl çalışır?</h1>
  <p>${cfg.appName}, ekşi'de "testimi çözün" diye link atmanın hilesiz hali. test sahibi soruları ve gizli puanlamayı hazırlar, çözen tek hakla çözer ve sadece toplam uyumunu görür.</p>

  <h2 id="sahip">test sahibi ne yapar?</h2>
  <ul>
    <li>soru ekler: ${Object.values(TYPES).map((t, i) => html`${i ? ', ' : ''}<strong>${t.label}</strong>`)}.</li>
    <li>her soruya gizli bir <strong>önem</strong> verir (sadece eğlence → hayati).</li>
    <li>her cevabı gizlice işaretler: ⛔ kırmızı çizgi, 🚩 red flag, 😐 nötr, 💚 green flag, 💖 tam aradığım, 🌟 altın cevap.</li>
    <li>sayı sorularında (boy, kilo, yaş, saat...) <strong>ideal aralık</strong> ve <strong>kırmızı çizgiler</strong> belirler. ideal aralıkta tam puan, kırmızı çizgiye doğru puan yumuşakça düşer. istersen çizginin ötesi direkt ⛔ olur.</li>
    <li>yazılı cevaplı sorularda kabul edilen cevapları ve "bilirse/bilmezse" ne olacağını seçer. nerd sevmiyorsan genel kültür sorusunu tuzak yap: bilen 🚩 alsın.</li>
    <li>istersen süre koyar (zeka ve meme sorularında google'a bakmasın diye).</li>
  </ul>

  <h2 id="puan">puan nasıl hesaplanır?</h2>
  <p>her soru 0–100 arası puan alır, sonra önem ağırlıklarıyla ortalaması alınır.</p>
  <div class="two">
    <table class="table"><thead><tr><th></th><th>işaret</th><th>puan</th><th></th></tr></thead><tbody>${vibeRows}</tbody></table>
    <table class="table"><thead><tr><th>önem</th><th>ağırlık</th></tr></thead><tbody>${impRows}</tbody></table>
  </div>
  <ul>
    <li><strong>çoklu seçim:</strong> seçtiklerinin ortalaması; red flag'ler ortalamada 2 kat, kırmızı çizgiler 3 kat sayılır. hiçbirini seçmezse sahibinin belirlediği "hiçbiri" puanı.</li>
    <li><strong>sayı:</strong> ideal aralıkta 100, kırmızı çizgiye doğru kosinüs eğrisiyle 0'a iner.</li>
    <li><strong>sıralama:</strong> sahibinin ideal sırasına uzaklık (spearman footrule).</li>
    <li><strong>yazılı:</strong> türkçe karakter, büyük/küçük harf, noktalama ve ufak yazım hataları affedilir; "lülülü" ile "lülülülülülü" aynı sayılır. sayı modunda "dokuz", "kırk yedi", "ikinci" gibi yazılar da anlaşılır.</li>
    <li><strong>kırmızı çizgi:</strong> her ⛔ toplamı çarpar: ${Object.values(DEAL_MODES).map((d, i) => html`${i ? ', ' : ''}${d.label} ×${d.mult}`)}.</li>
    <li><strong>altın cevap:</strong> her 🌟 toplama +${Math.round(GOLD_BONUS * 100)} ekler (en fazla +${Math.round(GOLD_CAP * 100)}).</li>
    <li><strong>süre biterse:</strong> yazılı sorular "bilemedi" sayılır, diğerleri ${Math.round(0.25 * 100)} puan alır.</li>
  </ul>

  <h2 id="hile">hile koruması</h2>
  <ul>
    <li><strong>tek hak:</strong> her ekşi nicki bir testi bir kere çözer. hesabını silip yeniden açsan da aynı testi tekrar çözemezsin.</li>
    <li><strong>kim çözdü belli:</strong> çözmek için ekşi nickinin sana ait olduğunu kanıtlarsın.</li>
    <li><strong>cevaplar sende değil:</strong> doğru cevaplar, işaretler ve ağırlıklar tarayıcıya hiç gönderilmez; puan sunucuda, test bitince hesaplanır.</li>
    <li><strong>soru soru:</strong> sorular tek tek gelir, sonrakini görmeden öncekini kilitlersin. geri dönüş yok.</li>
    <li><strong>süre sunucuda:</strong> süreli bir soru ilk göründüğü an sayaç başlar; sayfayı yenilemek, sekmeyi kapatmak süreyi durdurmaz.</li>
    <li><strong>karışık sıra:</strong> seçeneklerin sırası her çözende farklı ("b şıkkı doğru" taktiği işlemez).</li>
    <li><strong>doğru/yanlış yok:</strong> sonunda sadece toplam uyum gösterilir; hangi soruda ne kaybettiğini sadece test sahibi görür.</li>
    <li><strong>sekme takibi:</strong> süreli sorularda sekme değiştirirsen test sahibi 👀 sayısını görür.</li>
    <li><strong>sahte ekran görüntüsü:</strong> her sonuç kartında bir doğrulama linki var.</li>
    <li><strong>sürümler:</strong> test sahibi soruları sonradan değiştirse de eski sonuçlar değişmez.</li>
  </ul>

  <h2 id="dogrulama">ekşi doğrulaması</h2>
  <p>ekşi sözlük'ün üçüncü taraflara açık bir "ekşi ile giriş" sistemi yok. o yüzden sana tek kullanımlık bir kod veriyoruz; sen onu ekşi'de biyografine ya da kendi entry'lerinden birine yazıyorsun, biz o herkese açık sayfaya bakıp kodu senin içeriğinde görünce nickin senin olduğunu kabul ediyoruz. şifren ekşi şifren değil, burada belirlediğin ayrı bir şifre. ekşi şifreni asla isteme(yiz/m).</p>

  <h2 id="gizlilik">gizlilik</h2>
  <ul>
    <li>sakladıklarımız: nickin, şifrenin özeti (şifrenin kendisi değil), testlerin, cevapların ve sonuçların. e-posta, telefon, gerçek isim istemiyoruz.</li>
    <li>test sahibi "cevapları görebileyim" dediyse çözmeden önce sana söylenir; cevaplarını o görür.</li>
    <li>sonuç kartı linki tahmin edilemez; sadece paylaştığın kişiler görür.</li>
    <li>tek çerezimiz oturum ve güvenlik çerezi. reklam, takip yok.</li>
    <li>hesabını panelden silebilirsin. tekrar çözmeyi engellemek için nickinin geri döndürülemez şifrelenmiş izi kalır, başka bir şey kalmaz.</li>
  </ul>

  <h2 id="kurallar">kurallar</h2>
  <ul>
    <li>18 yaş ve üstü.</li>
    <li>gerçek isim, telefon, adres, iş yeri gibi kişisel bilgi soran sorular yazma.</li>
    <li>taciz, nefret söylemi, müstehcenlik yok. şikayet edilen testler ve hesaplar kapatılır.</li>
    <li>${cfg.appName} ekşi sözlük'ün resmi bir parçası değildir.</li>
  </ul>
</article>`;
  return layout(ctx, { title: 'nasıl çalışır', body });
}

// ---------------------------------------------------------------------------

export function adminPage(ctx, { queued, users, quizzes, stats }) {
  const cfg = ctx.cfg;
  const body = html`
<section class="panel-head"><div><h1>admin</h1><p class="muted">doğrulama modu: <strong>${cfg.verify}</strong> · ${stats.users} kullanıcı · ${stats.quizzes} test · ${stats.solves} çözüm</p></div></section>
${reportsSection(cfg.moderation ? cfg.moderation.openGroups(30) : [], true)}
<section class="card">
  <h2>onay bekleyen doğrulamalar</h2>
  ${
    queued.length
      ? html`<table class="table"><thead><tr><th>nick</th><th>kod</th><th>yöntem</th><th>kanıt</th><th></th></tr></thead><tbody>${queued.map(
          (v) => html`<tr><td>@${v.nick} <span class="muted small">${v.purpose === 'reset' ? '(şifre sıfırlama)' : ''}</span></td><td><code>${v.code}</code></td><td>${v.method}</td>
          <td><a class="ext" href="${v.method === 'entry' ? safeEvidence(cfg, v.evidence) : eksiProfileUrl(cfg, v.nick)}" target="_blank" rel="noopener noreferrer nofollow">kontrol et ↗</a></td>
          <td class="nowrap"><button class="btn btn-sm" data-approve="${v.id}">onayla</button> <button class="btn btn-sm btn-ghost" data-reject="${v.id}">reddet</button></td></tr>`,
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
  const titles = { 404: 'böyle bir şey yok', 403: 'buraya giremezsin', 410: 'artık yok', 429: 'biraz yavaş', 500: 'bir şeyler patladı' };
  const body = html`
<section class="narrow card center errorbox">
  <p class="err-code">${status}</p>
  <h1>${titles[status] || 'hata'}</h1>
  <p>${message || ''}</p>
  <p>${bkz('ana sayfa', '/')}</p>
</section>`;
  return layout(ctx, { title: titles[status] || 'hata', body, noindex: true });
}

// ---------------------------------------------------------------------------
// feature slots: each workstream adds new page functions directly below its own marker

// @@slot:result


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
