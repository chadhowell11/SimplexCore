// onReturn(): a page a person comes back to after a while reads its data again, in place (UI-UX-STANDARD §7.1). It never
// reloads the page, and does nothing while the person is in the middle of something, so typing is never thrown away.
//   onReturn(() => draw(), { busy: () => form.dirty() });
/** Pure: is what is on screen old enough to read again? @param {{ hiddenAt: number | null, now: number, staleMs: number, busy: boolean }} o */
export const shouldRefresh = ({ hiddenAt, now, staleMs, busy }) => hiddenAt !== null && now - hiddenAt >= staleMs && !busy;

/** @param {() => unknown} refresh @param {{ staleMs?: number, busy?: () => boolean }} [o] @returns {() => void} stop listening */
export function onReturn(refresh, { staleMs = 60_000, busy = () => false } = {}) {
  let hiddenAt = /** @type {number | null} */ (null);
  const change = () => {
    if (document.visibilityState === 'hidden') { hiddenAt ??= Date.now(); return; }
    const go = shouldRefresh({ hiddenAt, now: Date.now(), staleMs, busy: busy() });
    hiddenAt = null;
    if (go) refresh();
  };
  document.addEventListener('visibilitychange', change);
  return () => document.removeEventListener('visibilitychange', change);
}
