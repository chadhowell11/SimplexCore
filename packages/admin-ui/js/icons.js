// Line icons: 24 px grid, stroke 1.7, round caps and joins, currentColor. No emoji anywhere (UI-UX-STANDARD §3).
// A platform registers its own set beside these; a page asks by name. The SVG is built from fixed path strings with
// DOMParser (never innerHTML), and an unknown name is an empty frame plus a console warning, not a crash.
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sideFold: '<rect x="3" y="3.5" width="18" height="17" rx="3"/><path d="M9 3.5v17M16 9.5l-2.5 2.5 2.5 2.5"/>',
  sideUnfold: '<rect x="3" y="3.5" width="18" height="17" rx="3"/><path d="M9 3.5v17M13.5 9.5 16 12l-2.5 2.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  upDown: '<path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/>',
  theme: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  signout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.5M12 17h.01"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  external: '<path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/>',
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
};

export function registerIcons(more) {
  for (const [k, v] of Object.entries(more)) {
    if (!/^[a-z][a-z0-9-]*$/.test(k)) throw new Error(`icon name "${k}" must be lowercase with dashes`);
    PATHS[k] = v;
  }
}
export const hasIcon = (name) => Object.prototype.hasOwnProperty.call(PATHS, name);
export const iconNames = () => Object.keys(PATHS);

export function icon(name, cls = 'icon') {
  if (!hasIcon(name)) console.warn(`icon "${name}" is not registered`);
  const doc = new DOMParser().parseFromString(`<svg xmlns="${NS}">${PATHS[name] || ''}</svg>`, 'image/svg+xml');
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ class: cls, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  svg.append(...[...doc.documentElement.childNodes].map((n) => document.importNode(n, true)));
  return svg;
}
