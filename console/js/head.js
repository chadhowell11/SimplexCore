// Loaded as a plain (blocking) script at the top of every console page, so the remembered theme is on <html> before
// the first paint (UI-UX-STANDARD §7.6), and so is the folded sidebar (§2.6), so a page never opens wide and then
// snaps to the rail. The CSP forbids inline scripts, so it is a file. shell.js keeps both toggles.
(function () {
  try { document.documentElement.dataset.theme = localStorage.getItem('sxc-theme') === 'light' ? 'light' : 'dark'; }
  catch (e) { document.documentElement.dataset.theme = 'dark'; }
  try { if (localStorage.getItem('sxc-side') === 'folded') document.documentElement.classList.add('side-folded'); }
  catch (e) { /* storage off (a private window): the sidebar opens wide */ }
})();
