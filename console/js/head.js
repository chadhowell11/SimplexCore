// Loaded as a plain (blocking) script at the top of every console page, so the remembered theme is on <html> before
// the first paint (UI-UX-STANDARD §7.6). The CSP forbids inline scripts, so it is a file. shell.js keeps the toggle.
(function () {
  try { document.documentElement.dataset.theme = localStorage.getItem('sxc-theme') === 'light' ? 'light' : 'dark'; }
  catch (e) { document.documentElement.dataset.theme = 'dark'; }
})();
