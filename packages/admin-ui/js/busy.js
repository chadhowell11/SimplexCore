// withBtn(btn, busyLabel, fn): a button that does work shows the click landed before the work starts, says what is
// happening ("Saving…", never "Loading…"), ignores a second click while busy, and is released in finally on every exit
// (PLATFORM-STANDARD §9, UI-UX-STANDARD). The button's own nodes are kept, so an icon survives the label swap.
// Drift: Restful's is withBtn(btn, fn, label), OwnHealth's withButtonBusy(btn, label, fn), TatamiWay's withBtn(btn, fn)
// with a spinner and no label, SimplexCore's withBtn(btn, label, fn). This is the label-second form, with Restful's
// double-click guard and kept nodes. A null button still runs the work (a keyboard shortcut has no button).
export async function withBtn(btn, busyLabel, fn) {
  if (typeof busyLabel === 'function') throw new TypeError('withBtn(btn, busyLabel, fn): the label comes second');
  if (!btn) return fn();
  if (btn.getAttribute('aria-busy') === 'true') return undefined;
  const kids = [...btn.childNodes];
  const wasDisabled = btn.disabled;
  btn.setAttribute('aria-busy', 'true');
  btn.disabled = true;
  if (busyLabel) btn.textContent = busyLabel;
  try {
    return await fn();
  } finally {
    btn.removeAttribute('aria-busy');
    btn.disabled = wasDisabled;
    btn.replaceChildren(...kids);
  }
}
