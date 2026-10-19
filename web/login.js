'use strict';
/* Posts the login form; the server sets the HttpOnly session cookie. */
const form = document.getElementById('login');
const err = document.getElementById('err');
const go = document.getElementById('go');
const qs = new URLSearchParams(location.search);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  go.disabled = true;
  const user = document.getElementById('user').value;
  const password = document.getElementById('pass').value;
  try {
    const r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ user, password }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      err.textContent = data.error || 'Не удалось войти';
      go.disabled = false;
      return;
    }
    let next = qs.get('next') || '/';
    if (!next.startsWith('/') || next.startsWith('//')) next = '/';
    location.href = next;
  } catch (e2) {
    err.textContent = 'Сервер не отвечает: ' + e2.message;
    go.disabled = false;
  }
});
