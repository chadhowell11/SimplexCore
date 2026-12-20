// Sign in: password, then the authenticator (enrolled with a QR code on the first sign-in). "Remember this device"
// (on by default, D19) skips the code here for 30 days and keeps this browser signed in for up to 30 days.
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { applyTheme } from '../shell.js';

applyTheme();
const next = (() => { const n = new URLSearchParams(location.search).get('next') || '/'; return n.startsWith('/') && !n.startsWith('//') ? n : '/'; })();
const err = h('p', { class: 'err', role: 'alert', hidden: true });
const showErr = (m) => { err.textContent = m; err.hidden = !m; };
const card = h('div', { class: 'panel auth' });
document.body.replaceChildren(h('div', { class: 'auth-wrap' }, card));

function frame(title, lead, ...content) {
  card.replaceChildren(h('div', { class: 'brand' }, h('span', { class: 'mark', 'aria-hidden': 'true' }, 'S'), 'SimplexCore'),
    h('h1', {}, title), h('p', { class: 'lead' }, lead), err, ...content);
  showErr('');
}

let remember = true;

function passwordStep() {
  const keep = h('input', { type: 'checkbox', name: 'remember' }); keep.checked = remember;
  keep.addEventListener('change', () => { remember = keep.checked; });
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true });
  const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Continue');
  const form = h('form', { class: 'form', novalidate: true },
    h('label', { class: 'field' }, 'Email', email), h('label', { class: 'field' }, 'Password', password),
    h('label', { class: 'check-row' }, keep, h('span', {}, h('strong', {}, 'Remember this device'), h('br'),
      h('span', { class: 'muted' }, 'Stay signed in for up to 30 days, and skip the authenticator code here for 30 days. Leave it off on a shared computer.'))),
    btn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    withBtn(btn, 'Checking…', async () => {
      try {
        const r = await apiFetch('/api/auth/login', { method: 'POST', body: { email: email.value, password: password.value, remember }, redirectOn401: false });
        if (r.next === 'done') location.assign(next); else if (r.next === 'enroll') enrollStep(r); else codeStep();
      } catch (x) { showErr(x.message); }
    });
  });
  frame('Sign in', 'The SimplexIT control console.', form);
  email.focus();
}

function codeForm(label) {
  const code = h('input', { type: 'text', name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: '7', required: true });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, label);
  const form = h('form', { class: 'form', novalidate: true }, h('label', { class: 'field' }, 'Six-digit code', code), btn,
    h('button', { class: 'btn ghost', type: 'button', onclick: passwordStep }, 'Start again'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    withBtn(btn, 'Checking…', async () => {
      try {
        await apiFetch('/api/auth/code', { method: 'POST', body: { code: code.value, remember }, redirectOn401: false });
        location.assign(next);
      } catch (x) { showErr(x.message); if (x.code === 'NOT_SIGNED_IN') setTimeout(passwordStep, 1500); }
    });
  });
  return { form, code };
}

function enrollStep(r) {
  const { form, code } = codeForm('Turn on and sign in');
  frame('Set up your authenticator', 'Every sign-in needs a code from an authenticator app. Scan this once.',
    h('div', { class: 'qr' }, h('img', { src: r.qr_data_url, alt: 'QR code for your authenticator app' })),
    h('p', { class: 'small muted' }, "Can't scan? Enter this key instead: ", h('code', {}, r.secret)),
    form);
  code.focus();
}

function codeStep() {
  const { form, code } = codeForm('Sign in');
  frame('Enter your code', remember
    ? 'Open your authenticator app and enter the code for SimplexCore. This device will be remembered for 30 days.'
    : 'Open your authenticator app and enter the code for SimplexCore.', form);
  code.focus();
}

passwordStep();
