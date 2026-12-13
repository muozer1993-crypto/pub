// Ekşi page fixtures, reconstructed from the selectors open-source ekşi parsers use (not copied HTML).

export const CODE = 'uyumluk-k7qm2x';

export function entryPage({ id = 1, author = 'ssg', content = 'gitar calmak icin kullanilan minik plastik garip nesne.', extra = '' } = {}) {
  return `<!doctype html><html><head><title>pena - ekşi sözlük</title></head><body data-logged-in="false">
<div id="index-section"><ul class="topic-list"><li><a href="/uyumluk-k7qm2x--123">${CODE} başlığı</a></li></ul></div>
<div id="content"><div id="topic">
<h1 id="title" data-title="pena" data-id="31782" data-slug="pena"><a href="/pena--31782">pena</a></h1>
<ul id="entry-item-list">
<li id="entry-item" data-id="${id}" data-author="${author}" data-author-id="8097" data-favorite-count="10" data-comment-count="2">
  <div class="content"> ${content} </div>
  <footer><div class="info"><div class="entry-footer-bottom"><div class="footer-info"><div id="entry-nick-container"><div><a class="entry-author" href="/biri/${author.replace(/ /g, '-')}">${author}</a></div></div><a class="entry-date permalink" href="/entry/${id}">15.02.1999 10:00</a></div></div></div></footer>
  <div class="comment-list"><div class="content">${CODE} (başkasının yorumu)</div></div>
</li>
${extra}
</ul></div></div>
<aside id="aside"><ul><li><a href="/x--1">${CODE}</a></li></ul></aside>
</body></html>`;
}

export function profilePage({ nick = 'hede hödö', bio = '', header = '', after = '' } = {}) {
  return `<!doctype html><html><head><title>kullanıcı: ${nick} - ekşi sözlük</title></head><body>
<div id="index-section"><ul class="topic-list"><li><a href="/a--1">${CODE}</a></li></ul></div>
<div id="content">
<h1 id="user-profile-title" data-nick="${nick}"><a href="/biri/${nick.replace(/ /g, '-')}">${nick}</a></h1>
<ul id="user-text-badges"><li><a href="/rozetler">çaylak</a></li></ul>
<div class="muted">karma: acemi</div>
${header}
<div class="profile-bio">${bio}</div>
<ul id="entry-item-list"><li data-id="9" data-author="${nick}"><div class="content">${after}</div></li></ul>
</div>
<aside id="aside">${CODE}</aside>
</body></html>`;
}

export function mockFetch(routes) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    const r = typeof routes === 'function' ? routes(url) : routes[url];
    if (!r) return new Response('not found', { status: 404 });
    if (r instanceof Error) throw r;
    return new Response(r.body ?? '', { status: r.status ?? 200, headers: { 'content-type': 'text/html; charset=utf-8', ...(r.headers || {}) } });
  };
  fn.calls = calls;
  return fn;
}
