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

/** True when the user asked the OS for less motion. */
export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 'smooth' or 'auto' for scrollIntoView/scrollTo, honouring reduced motion. */
export const scrollBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth');

export function toast(message, kind = 'info', ms = 3200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  // errors stay up long enough to be read (and heard) in full
  if (kind === 'error') ms = Math.max(ms, 6000);
  // #toasts is a polite live region already; errors interrupt with role=alert.
  // Plain toasts get no role of their own so they are not announced twice.
  const t = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : null, 'aria-atomic': 'true' }, message);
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
  if (!el.hasAttribute('role')) el.setAttribute('role', 'alert');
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

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Keyboard-reachable, visible elements inside root, in tab order. */
export function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[hidden], [inert]') && el.getClientRects().length > 0,
  );
}

/**
 * Where Tab (or Shift+Tab) should go inside a focus trap: the element to
 * focus, or null to let the browser move focus normally.
 */
export function trapTarget(list, active, shift = false) {
  if (!list.length) return null;
  const i = list.indexOf(active);
  if (i === -1) return shift ? list[list.length - 1] : list[0];
  if (shift && i === 0) return list[list.length - 1];
  if (!shift && i === list.length - 1) return list[0];
  return null;
}

const openModals = [];
let modalSeq = 0;

export function modal({ title, body, actions = [], onClose, wide = false }) {
  const prevFocus = document.activeElement;
  const titleId = `modal-title-${++modalSeq}`;
  let closed = false;
  const inerted = [];
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    const i = openModals.indexOf(handle);
    if (i !== -1) openModals.splice(i, 1);
    for (const el of inerted) el.inert = false;
    if (!openModals.length) document.body.classList.remove('has-modal');
    if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus();
    if (onClose) onClose();
  };
  const onKey = (e) => {
    // only the top-most modal reacts, so nested dialogs close one at a time
    if (openModals[openModals.length - 1] !== handle) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      const list = focusables(dialog);
      const next = list.length ? trapTarget(list, document.activeElement, e.shiftKey) : dialog;
      if (next) {
        e.preventDefault();
        next.focus();
      }
    }
  };
  const dialog = h(
    'div',
    { class: `modal ${wide ? 'modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' },
    h('div', { class: 'modal-head' }, h('h2', { id: titleId, text: title }), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'kapat', onclick: close }, '✕')),
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-actions' }, actions) : null,
  );
  const overlay = h('div', { class: 'overlay', onclick: (e) => e.target === overlay && close() }, dialog);
  // hide the page behind the dialog from keyboard and screen readers (toasts stay live)
  for (const el of document.body.children) {
    if (el.id === 'toasts' || el.tagName === 'SCRIPT' || el.inert) continue;
    el.inert = true;
    inerted.push(el);
  }
  document.body.appendChild(overlay);
  document.body.classList.add('has-modal');
  document.addEventListener('keydown', onKey);
  const handle = { close, el: dialog };
  openModals.push(handle);
  setTimeout(() => {
    if (closed || dialog.contains(document.activeElement)) return;
    (dialog.querySelector('input, textarea, select, button:not(.icon-btn)') || dialog).focus();
  }, 30);
  return handle;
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
