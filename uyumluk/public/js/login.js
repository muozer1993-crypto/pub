import { api, formError, busy } from './lib.js';

const form = document.getElementById('login-form');
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  formError(form, '');
  busy(form.querySelector('button[type="submit"]'), async () => {
    try {
      const r = await api('POST', '/api/auth/login', { nick: fd.get('nick'), password: fd.get('password'), next: fd.get('next') || '' });
      location.href = r.next || '/panel';
    } catch (err) {
      formError(form, err.message);
    }
  });
});
