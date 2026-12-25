// Loaded as a plain (blocking) script at the top of every console page, so the remembered theme is on <html> before
// the first paint (UI-UX-STANDARD §7.6), and so is the folded sidebar (§2.6), so a page never opens wide and then
// snaps to the rail. The CSP forbids inline scripts, so it is a file. shell.js keeps both toggles.
// It also points the PNG favicon (for browsers that don't show SVG ones) at the tile that reads on this browser's tab
// bar, and again when that changes (D26, D39). The tab bar follows the system, not the console's own theme button.
(function () {
  try { document.documentElement.dataset.theme = localStorage.getItem('sxc-theme') === 'light' ? 'light' : 'dark'; }
  catch (e) { document.documentElement.dataset.theme = 'dark'; }
  try { if (localStorage.getItem('sxc-side') === 'folded') document.documentElement.classList.add('side-folded'); }
  catch (e) { /* storage off (a private window): the sidebar opens wide */ }
  var png = document.getElementById('fav-png');
  if (!png || !window.matchMedia) return;
  var dark = window.matchMedia('(prefers-color-scheme: dark)');
  function tabIcon() { png.href = '/favicon-' + (dark.matches ? 'dark' : 'light') + '.png?v=2'; }
  tabIcon();
  if (dark.addEventListener) dark.addEventListener('change', tabIcon);
})();
