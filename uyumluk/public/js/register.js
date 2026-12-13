// Registration / password reset: prove the ekşi nick with a one-time code.
import { h, api, clear, pageData, copyText, toast, busy } from './lib.js';

const data = pageData();
const root = document.getElementById('register-app');
let state = data.verification || null;

function render() {
  clear(root);
  if (!state) return root.appendChild(startForm());
  if (state.status === 'queued') return root.appendChild(queuedView());
  root.appendChild(codeView());
}

function startForm() {
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const form = h(
    'form',
    { class: 'form', novalidate: true },
    h('label', { class: 'field' }, h('span', { text: 'ekşi nickin' }), h('input', { name: 'nick', required: true, maxlength: 60, autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', placeholder: 'örn: hede hödö' })),
    h(
      'label',
      { class: 'field' },
      h('span', { text: data.reset ? 'yeni şifre' : 'burada kullanacağın şifre' }),
      h('input', { name: 'password', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }),
      h('small', { class: 'muted', text: 'en az 8 karakter. ekşi şifren olmasın! ekşi şifreni kimseye verme.' }),
    ),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'adult' }), h('span', { text: '18 yaşını doldurdum ve kuralları okudum' })),
    err,
    h('button', { class: 'btn btn-block', type: 'submit' }, 'kod al'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    err.hidden = true;
    busy(form.querySelector('button'), async () => {
      try {
        const r = await api('POST', '/api/verify/start', { nick: fd.get('nick'), password: fd.get('password'), adult: fd.get('adult') === 'on' });
        state = r.verification;
        render();
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    });
  });
  return form;
}

function codeView() {
  const s = state;
  const methods = (s.methods && s.methods.length ? s.methods : ['entry', 'bio']).filter((m) => m === 'entry' || m === 'bio');
  const msg = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const queueBtn = h('button', { class: 'btn btn-ghost', hidden: true, type: 'button' }, 'admin onayına gönder');
  let method = methods[0];
  const entryInput = h('input', { class: 'input', placeholder: 'https://eksisozluk.com/entry/123456', inputmode: 'url', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });

  const labels = { entry: 'entry\'ye yazacağım', bio: 'biyografime yazacağım' };
  const tabs = h(
    'div',
    { class: 'seg', role: 'tablist' },
    methods.map((m, i) => h('button', { type: 'button', class: `seg-btn ${i === 0 ? 'on' : ''}`, 'data-m': m, role: 'tab', 'aria-selected': i === 0 ? 'true' : 'false' }, labels[m], m === 'entry' && methods.length > 1 ? h('small', { class: 'muted', text: ' (önerilen)' }) : null)),
  );
  const entryPane = h(
    'div',
    { class: 'pane', hidden: method !== 'entry' },
    h('ol', { class: 'steps-list' },
      h('li', null, 'ekşi\'de kendi entry\'lerinden birini düzenle ve sonuna kodu ekle, mesela: ', h('code', { text: `edit: ${s.code}` }), '. yeni entry açmana gerek yok; çaylaklar da yapabilir.'),
      h('li', null, 'entry\'nin tarihine tıkla, adres çubuğundaki …/entry/123456 linkini kopyala.'),
      h('li', null, data.mode === 'manual' ? 'aşağıya yapıştırıp "kodu yazdım, onaya gönder"e bas. admin onaylayana kadar kodu silme.' : 'aşağıya yapıştırıp "kontrol et"e bas. doğrulandıktan sonra kodu silebilirsin.'),
    ),
    h('label', { class: 'field' }, h('span', { text: 'entry linki ya da numarası' }), entryInput),
  );
  const bioPane = h(
    'div',
    { class: 'pane', hidden: method !== 'bio' },
    h('ol', { class: 'steps-list' },
      h('li', null, 'ekşi\'de ', h('a', { href: s.profileUrl, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'profiline git ↗'), ' ve "biyografi düzenle"ye bas.'),
      h('li', null, 'kodu biyografine düz yazı olarak ekle ve kaydet.'),
      h('li', null, data.mode === 'manual' ? 'buraya dön, "kodu yazdım, onaya gönder"e bas. admin onaylayana kadar kodu silme.' : 'buraya dön, "kontrol et"e bas. doğrulandıktan sonra kodu silebilirsin.'),
    ),
    h('p', { class: 'small muted', text: 'biyografi bazen geç güncellenir; olmazsa entry yöntemini dene.' }),
  );
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    method = b.dataset.m;
    for (const x of tabs.children) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-selected', x === b ? 'true' : 'false');
    }
    entryPane.hidden = method !== 'entry';
    bioPane.hidden = method !== 'bio';
    msg.hidden = true;
    queueBtn.hidden = true;
  });

  const checkBtn = h('button', { class: 'btn', type: 'button' }, data.mode === 'manual' ? 'kodu yazdım, onaya gönder' : data.mode === 'dev' ? 'kontrol et (geliştirme modu)' : 'kontrol et');
  const doQueue = () =>
    busy(queueBtn.hidden ? checkBtn : queueBtn, async () => {
      try {
        const r = await api('POST', '/api/verify/queue', { method, entry: entryInput.value });
        state = r.verification || { ...state, status: 'queued' };
        render();
      } catch (ex) {
        msg.textContent = ex.message;
        msg.hidden = false;
      }
    });
  queueBtn.addEventListener('click', doQueue);
  checkBtn.addEventListener('click', () => {
    msg.hidden = true;
    if (method === 'entry' && !entryInput.value.trim()) {
      msg.textContent = 'önce entry linkini yapıştır.';
      msg.hidden = false;
      entryInput.focus();
      return;
    }
    if (data.mode === 'manual') return doQueue();
    busy(checkBtn, async () => {
      try {
        const r = await api('POST', '/api/verify/check', { method, entry: entryInput.value, next: data.next || '' });
        if (r.ok) {
          toast('doğrulandı, hoş geldin!', 'ok');
          location.href = r.next || '/panel';
          return;
        }
        msg.textContent = r.canQueue ? `${r.message} istersen bir admin elle baksın.` : r.message;
        msg.hidden = false;
        queueBtn.hidden = !r.canQueue;
      } catch (ex) {
        msg.textContent = ex.message;
        msg.hidden = false;
      }
    });
  });

  const codeBox = h(
    'div',
    { class: 'codebox' },
    h('span', { class: 'muted small', text: `@${s.nick} için tek kullanımlık kodun` }),
    h('code', { class: 'code-big', text: s.code }),
    h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: async () => toast((await copyText(s.code)) ? 'kod kopyalandı' : 'kopyalanamadı', 'ok') }, 'kopyala'),
  );
  const left = Math.max(0, Math.round((s.expiresAt - Date.now()) / 60000));
  return h(
    'div',
    { class: 'reg-code' },
    codeBox,
    h('p', { class: 'small muted', text: `kod ${left} dakika geçerli ve sadece bu tarayıcıda işe yarar. biri senden bir kod yazmanı isterse yazma: kendi kodun değilse onun hesabını onaylamış olursun.${s.purpose === 'reset' ? ' bu nick burada kayıtlı: doğrulanınca şifren yenisiyle değişir ve diğer oturumlar kapanır.' : ''}` }),
    methods.length > 1 ? tabs : null,
    entryPane,
    bioPane,
    msg,
    h('div', { class: 'cta-row' }, checkBtn, queueBtn),
    h('p', { class: 'small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); cancel(); } }, 'baştan başla / başka nick')),
  );
}

function queuedView() {
  return h(
    'div',
    { class: 'note' },
    h('p', null, h('strong', { text: 'admin onayına gönderildi.' })),
    h('p', { text: `bir admin ekşi'de kodunu (${state.code}) gördüğünde hesabın açılacak. sonra @${state.nick} ve seçtiğin şifreyle giriş yapabilirsin. kodu o zamana kadar silme.` }),
    h('p', { class: 'small' }, h('a', { href: '/giris' }, 'giriş sayfası'), ' · ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); cancel(); } }, 'baştan başla')),
  );
}

async function cancel() {
  try {
    await api('POST', '/api/verify/cancel', {});
  } catch {
    // ignore
  }
  state = null;
  render();
}

render();
