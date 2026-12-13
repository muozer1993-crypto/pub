// Quiz player: one question at a time, lock-in answers, timers, tab-switch
// counting. Works against the server (real attempts) or locally (owner preview).

import { h, clear, api, ApiError, toast } from './lib.js';
import { publicQuestion, attemptOrder, validateAnswer, fmtNumber, randomString, snapNumber } from '/shared/schema.js';
import { scoreQuiz } from '/shared/scoring.js';
import { TIME_GRACE_MS } from '/shared/vibes.js';

export function serverAdapter(attemptId) {
  return {
    state: () => api('GET', `/api/attempts/${attemptId}`),
    ready: (index) => api('POST', `/api/attempts/${attemptId}/ready`, { index }),
    answer: (qid, value, blur) => api('POST', `/api/attempts/${attemptId}/answer`, { qid, value, blur }),
  };
}

/** Same rules as the server, run in the browser on the owner's own draft. */
export function localAdapter(quiz) {
  const seed = randomString(10);
  const order = attemptOrder(quiz, seed);
  const byId = new Map(quiz.questions.map((q) => [q.id, q]));
  const answers = {};
  let cur = 0;
  let servedAt = null;
  const now = () => performance.now();
  const settle = () => {
    while (cur < order.length) {
      const q = byId.get(order[cur]);
      if (!servedAt || !q.timeLimit || now() - servedAt <= q.timeLimit * 1000 + TIME_GRACE_MS) break;
      answers[q.id] = { to: 1 };
      cur++;
      servedAt = null;
    }
  };
  const st = () => {
    settle();
    if (cur >= order.length) return { status: 'done', local: true, result: scoreQuiz(quiz, answers), answers };
    const q = byId.get(order[cur]);
    // like the server: a timed question waits for "hazırım" before its clock starts
    if (!servedAt && q.timeLimit) return { status: 'active', index: cur, total: order.length, pending: { timeLimit: q.timeLimit } };
    if (!servedAt) servedAt = now();
    const limitMs = q.timeLimit * 1000;
    return { status: 'active', index: cur, total: order.length, question: publicQuestion(q, seed), limitMs, remainingMs: limitMs ? Math.max(0, limitMs - (now() - servedAt)) : 0 };
  };
  return {
    async state() {
      return st();
    },
    async ready(index) {
      settle();
      if (cur < order.length && !servedAt && (index === undefined || index === cur)) servedAt = now();
      return st();
    },
    async answer(qid, value) {
      settle();
      const q = byId.get(order[cur]);
      if (!q || q.id !== qid) return { ...st(), late: true };
      const elapsed = now() - servedAt;
      const timedOut = q.timeLimit && (elapsed > q.timeLimit * 1000 + TIME_GRACE_MS || (value === null && elapsed >= q.timeLimit * 1000 - 1500));
      if (timedOut) answers[q.id] = { to: 1 };
      else {
        const chk = validateAnswer(q, value);
        if (!chk.ok) throw new ApiError(400, { error: chk.error });
        answers[q.id] = { v: chk.value };
      }
      cur++;
      servedAt = null;
      return st();
    },
  };
}

// shown when the server says the clock had already run out
const LATE = [
  'süre bitti. düşünürken hayat geçti gitti.',
  'süre doldu. o soru cevapsız kaldı. (bkz: geçmiş olsun)',
  'saat seni beklemedi. o soruda en kötü cevabı vermiş sayıldın, hayat devam ediyor.',
];

// shown when the server kept the answer that was locked first (a double send, a retry)
const DUP = 'ilk cevabın kilitlenmişti, o sayıldı';

// Enter on a focused control (an option, a chip, a rank arrow, a link, a button) belongs
// to that control: its own click runs and the shortcut stays out of it. Otherwise the
// answer from before the key press would be locked in a moment before the click lands.
const CONTROLS = 'button, a[href], select, textarea, summary, [role=button], [role=radio], [role=checkbox], [role=tab], [role=link], [role=option], [role=menuitem]';

/**
 * Does Enter on this keydown target lock in the answer? Only from the question's own
 * answer field, or when nothing interactive has focus (the page body, the question card).
 */
export function enterSubmits(target, root) {
  if (!target || !target.tagName) return true;
  const tag = String(target.tagName).toUpperCase();
  if (tag === 'BODY' || tag === 'HTML') return true;
  if (tag === 'INPUT') return !!(root && root.contains(target) && target.closest && target.closest('.pq-input'));
  if (target.isContentEditable) return false;
  return !(target.closest && target.closest(CONTROLS));
}

const THINKING = [
  'cevaplar toplanıyor…',
  'boyuna posuna bakılıyor…',
  'müzik zevkin inceleniyor…',
  'kırmızı çizgiler kontrol ediliyor…',
  'red flag\'ler sayılıyor…',
  'menemen tercihin tartılıyor…',
  'uyum hesaplanıyor…',
];

export function mountPlayer(root, adapter, { onDone, thinkingMs = 2400 } = {}) {
  let st = null;
  let timer = null;
  let blur = 0;
  let lastBlurAt = 0;
  let submitting = false;
  let getValue = () => null;
  let ready = () => false;
  let lockBtn = null;
  // every request gets a number; a response that is not from the latest one is dropped
  let seq = 0;

  const onBlur = () => {
    if (!st || st.status !== 'active' || !st.limitMs) return;
    const t = Date.now();
    if (t - lastBlurAt > 600) blur++;
    lastBlurAt = t;
  };
  const onVis = () => {
    if (document.visibilityState === 'hidden') onBlur();
  };
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVis);

  function stopTimer() {
    if (timer) cancelAnimationFrame(timer);
    timer = null;
  }

  async function load() {
    const my = ++seq;
    try {
      const next = await adapter.state();
      if (my === seq) show(next);
    } catch (err) {
      if (my === seq) fail(err);
    }
  }

  function fail(err) {
    stopTimer();
    // only "tekrar dene" acts from here: no Enter shortcut, no answer to re-send, and
    // whatever is still in flight is stale
    seq++;
    st = null;
    keyHandler = null;
    getValue = () => null;
    ready = () => false;
    lockBtn = null;
    clear(root);
    const retry = h('button', { class: 'btn', type: 'button', onclick: load }, 'tekrar dene');
    root.appendChild(h('div', { class: 'pcard pcard-msg' }, h('p', { text: (err && err.message) || 'bir şeyler ters gitti' }), retry));
    retry.focus({ preventScroll: true });
  }

  function show(next) {
    stopTimer();
    st = next;
    blur = 0;
    if (next.late) toast(LATE[Math.floor(Math.random() * LATE.length)], 'error');
    else if (next.dup) toast(DUP, 'info');
    if (next.status === 'done') return finish(next);
    if (next.pending) return renderPending(next);
    render(next);
  }

  async function submit(value) {
    if (submitting || !st || st.status !== 'active' || !st.question) return;
    submitting = true;
    const my = ++seq;
    if (lockBtn) lockBtn.disabled = true;
    root.classList.add('is-sending');
    try {
      const next = await adapter.answer(st.question.id, value, blur);
      if (my === seq) show(next);
    } catch (err) {
      if (my !== seq) return;
      if (err.status === 409) {
        toast('bu soru kapanmış, devam ediyoruz', 'error');
        await load();
      } else if (err.status === 400) {
        const e = root.querySelector('.pq-err');
        if (e) {
          e.textContent = err.message;
          e.hidden = false;
        }
        if (lockBtn) lockBtn.disabled = !ready();
      } else {
        fail(err);
      }
    } finally {
      submitting = false;
      root.classList.remove('is-sending');
    }
  }

  /** The "hazırım" step: announce the time limit, start the clock only on a tap. */
  function renderPending(s) {
    clear(root);
    getValue = () => null;
    ready = () => false;
    lockBtn = null;
    const secs = s.pending.timeLimit;
    // a double tap on "kilitle" must not land on this button and start the clock unseen
    const armedAt = performance.now() + 700;
    const progress = h('div', { class: 'pq-progress' }, h('i'));
    progress.firstChild.style.width = `${Math.round((s.index / s.total) * 100)}%`;
    const go = h('button', { class: 'btn btn-lg pq-ready-go', type: 'button', disabled: true }, 'hazırım, saati başlat');
    setTimeout(() => {
      if (!submitting) go.disabled = false;
    }, armedAt - performance.now());
    const start = async () => {
      if (submitting || performance.now() < armedAt) return;
      submitting = true;
      const my = ++seq;
      go.disabled = true;
      root.classList.add('is-sending');
      try {
        const next = await adapter.ready(s.index);
        if (my === seq) show(next);
      } catch (err) {
        if (my !== seq) return;
        if (err.status === 409) await load();
        else fail(err);
      } finally {
        submitting = false;
        root.classList.remove('is-sending');
      }
    };
    go.addEventListener('click', start);
    keyHandler = (e) => e.key === 'Enter' && start();
    const title = h('h2', { class: 'pq-prompt pq-ready-title', tabindex: '-1', text: `sıradaki soru süreli: ${secs} saniye.` });
    const card = h(
      'div',
      { class: 'pcard pcard-ready' },
      h('div', { class: 'pq-top' }, h('span', { class: 'pq-count', text: `${s.index + 1} / ${s.total}` }), progress),
      h('div', { class: 'pq-ready-clock', 'aria-hidden': 'true' }, h('span', { text: String(secs) }), h('small', { text: 'sn' })),
      title,
      h('p', { class: 'pq-ready-text', text: 'hazır olunca bas, saat o zaman başlar.' }),
      h('div', { class: 'pq-actions pq-ready-actions' }, go),
      h('p', { class: 'pq-foot small muted', text: 'soruyu görmeden saat işlemez. sayfayı yenilesen de başlamaz. (bkz: adalet mülkün temelidir)' }),
    );
    root.appendChild(card);
    title.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function render(s) {
    clear(root);
    const q = s.question;
    const progress = h('div', { class: 'pq-progress' }, h('i'));
    progress.firstChild.style.width = `${Math.round((s.index / s.total) * 100)}%`;
    const err = h('p', { class: 'pq-err', role: 'alert', hidden: true });
    lockBtn = h('button', { class: 'btn btn-lg pq-lock', type: 'button', disabled: true }, 'kilitle →');
    const input = renderInput(q, () => {
      err.hidden = true;
      lockBtn.disabled = !ready();
    });
    lockBtn.addEventListener('click', () => ready() && submit(getValue()));

    const card = h(
      'div',
      { class: `pcard pcard-${q.type} ${s.limitMs ? 'is-timed' : ''}` },
      h('div', { class: 'pq-top' }, h('span', { class: 'pq-count', text: `${s.index + 1} / ${s.total}` }), progress),
      s.limitMs ? timerEl(s) : null,
      h('h2', { class: 'pq-prompt', text: q.prompt }),
      q.note ? h('p', { class: 'pq-note', text: q.note }) : null,
      input,
      err,
      h('div', { class: 'pq-actions' }, q.type === 'text' ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => submit('') }, 'bilmiyorum') : null, lockBtn),
      h('p', { class: 'pq-foot small muted', text: 'kilitledikten sonra değiştiremezsin.' }),
    );
    root.appendChild(card);
    lockBtn.disabled = !ready();
    const first = card.querySelector('.pq-input input.text-input, .pq-input input.num-input');
    if (first) first.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function timerEl(s) {
    const bar = h('i', { 'aria-hidden': 'true' });
    const num = h('span', { class: 'pq-timer-n', 'aria-hidden': 'true' });
    // screen readers hear the time sparingly: once at 10 s and once at 5 s, not every second
    const live = h('span', { class: 'pq-sr', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const el = h('div', { class: 'pq-timer', role: 'timer', 'aria-label': `süre: ${Math.round(s.limitMs / 1000)} saniye` }, bar, num, live);
    const deadline = performance.now() + s.remainingMs;
    const said = new Set([10, 5].filter((x) => s.remainingMs <= x * 1000));
    const tick = () => {
      const left = Math.max(0, deadline - performance.now());
      bar.style.width = `${(left / s.limitMs) * 100}%`;
      num.textContent = `${Math.ceil(left / 1000)}`;
      el.classList.toggle('is-low', left < 5000);
      for (const x of [10, 5]) {
        if (left > 0 && left <= x * 1000 && !said.has(x)) {
          said.add(x);
          live.textContent = `${x} saniye kaldı`;
        }
      }
      if (left <= 0) {
        timer = null;
        submit(ready() ? getValue() : null);
        return;
      }
      timer = requestAnimationFrame(tick);
    };
    timer = requestAnimationFrame(tick);
    return el;
  }

  // ---------------------------------------------------------------- inputs

  function renderInput(q, changed) {
    if (q.type === 'single') return singleInput(q, changed);
    if (q.type === 'multi') return multiInput(q, changed);
    if (q.type === 'number') return numberInput(q, changed);
    if (q.type === 'rank') return rankInput(q, changed);
    return textInput(q, changed);
  }

  function optContent(o) {
    return [o.emoji ? h('span', { class: 'opt-emoji', text: o.emoji }) : null, h('span', { class: 'opt-label', text: o.label })];
  }

  function singleInput(q, changed) {
    let sel = null;
    const list = h('div', { class: 'pq-input opts', role: 'radiogroup' });
    q.options.forEach((o, i) => {
      const b = h('button', { type: 'button', class: 'opt', role: 'radio', 'aria-checked': 'false', dataset: { k: String(i + 1) } }, optContent(o));
      b.addEventListener('click', () => {
        sel = o.id;
        for (const x of list.children) x.setAttribute('aria-checked', x === b ? 'true' : 'false');
        changed();
      });
      list.appendChild(b);
    });
    getValue = () => sel;
    ready = () => sel !== null;
    keyHandler = (e) => {
      const n = Number(e.key);
      if (n >= 1 && n <= q.options.length) list.children[n - 1].click();
      if (e.key === 'Enter' && ready()) submit(getValue());
    };
    return list;
  }

  function multiInput(q, changed) {
    const sel = new Set();
    const counter = h('p', { class: 'pq-counter small muted' });
    const list = h('div', { class: 'pq-input opts opts-multi', role: 'group' });
    const upd = () => {
      const max = q.maxPicks || q.options.length;
      counter.textContent = `${sel.size} seçili${q.maxPicks ? ` · en fazla ${q.maxPicks}` : ''}${q.minPicks ? ` · en az ${q.minPicks}` : ''}${!q.minPicks ? ' · hiç seçmesen de olur' : ''}`;
      for (const b of list.children) {
        const on = sel.has(b.dataset.id);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.disabled = !on && sel.size >= max;
      }
      changed();
    };
    for (const o of q.options) {
      const b = h('button', { type: 'button', class: 'opt opt-chip', 'aria-pressed': 'false', dataset: { id: o.id } }, optContent(o));
      b.addEventListener('click', () => {
        if (sel.has(o.id)) sel.delete(o.id);
        else sel.add(o.id);
        upd();
      });
      list.appendChild(b);
    }
    getValue = () => Array.from(sel);
    ready = () => sel.size >= (q.minPicks || 0) && (!q.maxPicks || sel.size <= q.maxPicks);
    keyHandler = (e) => e.key === 'Enter' && ready() && submit(getValue());
    const wrap = h('div', null, list, counter);
    setTimeout(upd);
    return wrap;
  }

  function numberInput(q, changed) {
    const fmt = (v) => fmtNumber(q, v);
    if (q.ui === 'slider') {
      const mid = snapNumber(q, q.min + (q.max - q.min) / 2);
      let touched = false;
      const out = h('output', { class: 'num-out', text: fmt(mid) });
      const range = h('input', { type: 'range', min: q.min, max: q.max, step: q.step, value: mid, class: 'range', 'aria-label': q.prompt });
      const hint = h('p', { class: 'small muted center', text: 'kaydırıcıyı oynat' });
      range.addEventListener('input', () => {
        touched = true;
        hint.hidden = true;
        out.textContent = fmt(Number(range.value));
        changed();
      });
      getValue = () => Number(range.value);
      ready = () => touched;
      keyHandler = (e) => e.key === 'Enter' && ready() && submit(getValue());
      return h(
        'div',
        { class: 'pq-input num' },
        out,
        range,
        h('div', { class: 'range-ends small muted' }, h('span', { text: q.leftLabel || fmt(q.min) }), h('span', { text: q.rightLabel || fmt(q.max) })),
        hint,
      );
    }
    const field = h('input', { type: 'text', inputmode: 'decimal', class: 'input num-input', placeholder: `${fmt(q.min)} – ${fmt(q.max)}`, autocomplete: 'off', 'aria-label': q.prompt });
    const parse = () => {
      const s = field.value.trim().replace(',', '.');
      if (!s) return null;
      if (q.display === 'time') {
        const m = /^(\d{1,2})(?::|\.)?(\d{2})?$/.exec(s);
        if (!m) return null;
        let v = Number(m[1]) * 60 + Number(m[2] || 0);
        while (v < q.min) v += 1440;
        return v;
      }
      const v = Number(s);
      return Number.isFinite(v) ? v : null;
    };
    field.addEventListener('input', changed);
    getValue = () => parse();
    ready = () => {
      const v = parse();
      return v !== null && v >= q.min && v <= q.max;
    };
    keyHandler = (e) => e.key === 'Enter' && ready() && submit(getValue());
    return h('div', { class: 'pq-input num' }, h('div', { class: 'num-row' }, field, q.unit ? h('span', { class: 'num-unit', text: q.unit }) : null), h('p', { class: 'small muted', text: `${fmt(q.min)} ile ${fmt(q.max)} arası` }));
  }

  function rankInput(q, changed) {
    let order = q.options.slice();
    let moved = false;
    const list = h('ol', { class: 'pq-input rank' });
    const draw = () => {
      clear(list);
      order.forEach((o, i) => {
        const up = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'yukarı', disabled: i === 0 }, '▲');
        const down = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'aşağı', disabled: i === order.length - 1 }, '▼');
        up.addEventListener('click', () => swap(i, i - 1));
        down.addEventListener('click', () => swap(i, i + 1));
        const handle = h('span', { class: 'rank-handle', 'aria-hidden': 'true', text: '⠿' });
        const li = h('li', { class: 'rank-item', dataset: { id: o.id } }, h('span', { class: 'rank-n', text: String(i + 1) }), handle, optContent(o), h('span', { class: 'rank-btns' }, up, down));
        handle.addEventListener('pointerdown', (e) => drag(e, li));
        list.appendChild(li);
      });
    };
    const swap = (i, j) => {
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      moved = true;
      draw();
      list.children[j]?.querySelector(j < i ? '.icon-btn' : '.icon-btn:last-child')?.focus();
      changed();
    };
    function drag(e, li) {
      e.preventDefault();
      const items = Array.from(list.children);
      const from = items.indexOf(li);
      li.classList.add('is-drag');
      li.setPointerCapture(e.pointerId);
      let to = from;
      const move = (ev) => {
        const y = ev.clientY;
        to = items.length - 1;
        for (let k = 0; k < items.length; k++) {
          const r = items[k].getBoundingClientRect();
          if (y < r.top + r.height / 2) {
            to = k;
            break;
          }
        }
        for (const it of items) it.classList.toggle('is-target', it === items[to] && to !== from);
      };
      const up = () => {
        li.removeEventListener('pointermove', move);
        li.removeEventListener('pointerup', up);
        li.removeEventListener('pointercancel', up);
        if (to !== from) {
          const [x] = order.splice(from, 1);
          order.splice(to, 0, x);
          moved = true;
        }
        draw();
        changed();
      };
      li.addEventListener('pointermove', move);
      li.addEventListener('pointerup', up);
      li.addEventListener('pointercancel', up);
    }
    draw();
    getValue = () => order.map((o) => o.id);
    ready = () => moved;
    keyHandler = (e) => e.key === 'Enter' && ready() && submit(getValue());
    return h('div', null, list, h('p', { class: 'small muted center', text: 'sürükle ya da oklarla sırala (en üste en önemlisini ya da en sevdiğini koy)' }));
  }

  function textInput(q, changed) {
    const field = h('input', { type: 'text', class: 'input text-input', maxlength: 200, placeholder: q.placeholder || 'cevabını yaz', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': q.prompt });
    field.addEventListener('input', changed);
    getValue = () => field.value;
    ready = () => field.value.trim().length > 0;
    keyHandler = (e) => e.key === 'Enter' && ready() && submit(getValue());
    return h('div', { class: 'pq-input' }, field);
  }

  // ---------------------------------------------------------------- end

  function finish(s) {
    clear(root);
    const line = h('p', { class: 'thinking-line', text: THINKING[0] });
    root.appendChild(h('div', { class: 'pcard pcard-thinking' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), line));
    let i = 0;
    const iv = setInterval(() => {
      i = (i + 1) % THINKING.length;
      line.textContent = THINKING[i];
    }, Math.max(250, thinkingMs / THINKING.length));
    setTimeout(() => {
      clearInterval(iv);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
      if (onDone) onDone(s);
    }, thinkingMs);
  }

  let keyHandler = null;
  const onKey = (e) => {
    if (!keyHandler || submitting) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'TEXTAREA') return;
    if (e.key === 'Enter') {
      // a held Enter must not lock in, and a focused control gets its own click instead
      if (e.repeat || e.isComposing || !enterSubmits(e.target, root)) return;
    } else if (tag === 'INPUT') return;
    keyHandler(e);
  };
  document.addEventListener('keydown', onKey);

  load();
  return {
    destroy() {
      stopTimer();
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
    },
  };
}
