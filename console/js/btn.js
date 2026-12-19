// withBtn: a button that does work shows the click landed before the work starts, says what is happening, and is
// released in finally on every exit (PLATFORM-STANDARD §9).
export async function withBtn(btn, busyLabel, fn) {
  const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = busyLabel; }
  try { return await fn(); } finally {
    if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; }
  }
}
