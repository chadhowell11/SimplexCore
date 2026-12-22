// @simplexit/telemetry/browser.js: the few lines a public page loads, served from the platform's own domain.
// No cookie, nothing stored on the device, no id. It sends a page type, never the address, and the referring site's
// hostname, never its address. A browser sending Global Privacy Control sends nothing.
//
//   <script src="/js/telemetry.js" type="module" data-page="menu"></script>        on every counted page
//   import { itemView, action } from '/js/telemetry.js';  itemView('<public item id>');  action('call_tap');
//
// Only taps the browser alone can see go through action(). An order or a request is counted on the server.
const tag = document.querySelector('script[data-page][src*="telemetry"]');
const page = tag ? tag.dataset.page : '';
const url = (tag && tag.dataset.endpoint) || '/e';
const off = navigator.globalPrivacyControl === true;

function send(body) {
  if (off || !page) return;
  const text = JSON.stringify({ v: 1, p: page, ...body });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon(url, text)) return;
    fetch(url, { method: 'POST', body: text, keepalive: true, credentials: 'omit' }).catch(() => {});
  } catch { /* counting never breaks the page */ }
}
const refHost = () => { try { return document.referrer ? new URL(document.referrer).hostname : ''; } catch { return ''; } };
// A "Powered by" link names its campaign, and its utm_source is the tenant it was on: that name is never sent.
const tagWord = () => { const q = new URLSearchParams(location.search); return q.get('utm_campaign') === 'powered_by' ? 'powered_by' : (q.get('utm_source') || q.get('src') || '').slice(0, 40); };

/** A person opened an item: its page, or its pop-up on a list. Scrolling past one isn't a view. */
export function itemView(id) { send({ e: 'item_view', i: String(id) }); }
/** A tap only the browser can see, such as call_tap. */
export function action(name) { send({ e: 'action', a: String(name) }); }

function pageView() {
  const nav = performance.getEntriesByType('navigation')[0];
  // A reload or the Back button keeps the first referrer, so it would look like a new visit.
  send({ e: 'page_view', r: refHost(), s: tagWord(), n: !nav || nav.type === 'navigate' });
}
// A page drawn ahead of time that nobody opens isn't a view.
if (document.prerendering) document.addEventListener('prerenderingchange', pageView, { once: true });
else pageView();
