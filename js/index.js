// @simplexit/admin-ui: the admin frame and its parts, as plain browser ES modules (no build step). Serve this folder
// (for example at /kit/) and import what a page needs. See README.md.
export { h, clear } from './dom.js';
export { withBtn } from './busy.js';
export { alertDialog, confirmDialog, promptDialog } from './dialog.js';
export { createApi, ApiError } from './api.js';
export { icon, registerIcons, hasIcon, iconNames } from './icons.js';
export { tabs, tabFromUrl } from './tabs.js';
export { checkNav } from './nav.js';
export { accountMenu, accountLetters } from './account-menu.js';
export { onReturn, shouldRefresh } from './on-return.js';
export { createShell, applyTheme } from './shell.js';
