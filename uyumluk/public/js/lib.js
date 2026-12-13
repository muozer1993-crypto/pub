// Small DOM + fetch helpers shared by the page scripts. User content is only
// ever inserted with textContent (never innerHTML).

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'selected') el.selected = !!v;
      else if (k === 'disabled') el.disabled = !!v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function pageData() {
  const el = document.getElementById('page-data');
  if (!el) return {};
  try {
    return JSON.parse(el.textContent);
  } catch {
    return {};
  }
}

export class ApiError extends Error {
  constructor(status, data) {
    super((data && data.error) || `hata (${status})`);
    this.status = status;
    this.data = data || {};
  }
}

export async function api(method, url, body) {
  const csrf = document.querySelector('meta[name="csrf"]')?.content || '';
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, { error: 'bağlantı yok gibi. internetini kontrol edip tekrar dene' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export function toast(message, kind = 'info', ms = 3200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  box.appendChild(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => {
    t.classList.remove('in');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { class: 'sr-copy', readonly: true });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function debounce(fn, ms) {
  let t;
  const d = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  d.flush = (...args) => {
    clearTimeout(t);
    return fn(...args);
  };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function formError(form, message) {
  const el = form.querySelector('.form-error');
  if (!el) return toast(message, 'error');
  el.textContent = message || '';
  el.hidden = !message;
}

/** Disable a button while an async action runs. */
export async function busy(btn, fn) {
  if (btn.disabled) return undefined;
  const prev = btn.textContent;
  btn.disabled = true;
  btn.classList.add('is-busy');
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-busy');
    if (btn.textContent !== prev && btn.dataset.keepText === undefined) btn.textContent = prev;
  }
}

export function modal({ title, body, actions = [], onClose, wide = false }) {
  const prevFocus = document.activeElement;
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('has-modal');
    if (prevFocus && prevFocus.focus) prevFocus.focus();
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const dialog = h(
    'div',
    { class: `modal ${wide ? 'modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', { text: title }), h('button', { class: 'icon-btn', 'aria-label': 'kapat', onclick: close }, '✕')),
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-actions' }, actions) : null,
  );
  const overlay = h('div', { class: 'overlay', onclick: (e) => e.target === overlay && close() }, dialog);
  document.body.appendChild(overlay);
  document.body.classList.add('has-modal');
  document.addEventListener('keydown', onKey);
  setTimeout(() => (dialog.querySelector('input, textarea, button:not(.icon-btn)') || dialog).focus(), 30);
  return { close, el: dialog };
}

export function confirmBox(title, text, okText = 'tamam', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title,
      body: h('p', { text }),
      actions: [
        h('button', { class: 'btn btn-ghost', onclick: () => { done = true; m.close(); resolve(false); } }, 'vazgeç'),
        h('button', { class: `btn ${danger ? 'btn-danger' : ''}`, onclick: () => { done = true; m.close(); resolve(true); } }, okText),
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}
