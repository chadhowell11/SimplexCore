// Load as a plain blocking script in <head>, before the stylesheet, so the remembered theme and the folded sidebar are
// set before the first paint (no flash of the wrong colours or width, UI-UX-STANDARD §7.6). The CSP forbids inline scripts, so it is a file; the key comes from its own tag:
//   <script src="/kit/js/theme-head.js" data-theme-key="restful-theme"></script>
(function () {
  var s = document.currentScript, key = (s && s.getAttribute('data-theme-key')) || 'theme';
  try { document.documentElement.dataset.theme = localStorage.getItem(key) === 'light' ? 'light' : 'dark'; }
  catch (e) { document.documentElement.dataset.theme = 'dark'; }
  try { if (localStorage.getItem(key + '-side') === 'folded') document.documentElement.classList.add('side-folded'); }
  catch (e) { /* storage off: the sidebar opens wide */ }
})();
