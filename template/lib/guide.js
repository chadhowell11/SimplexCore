// @ts-check
// The staff guide: docs/guide/<page key>.md, one per admin page (a static test holds that), read once at start.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NAV } from '../web/assets/js/nav.js';
import { parseArticle } from './logic/guide.js';
import { PLATFORM } from './platform.js';

const source = new Map(NAV.map((n) => [n.key, readFileSync(fileURLToPath(new URL(`../docs/guide/${n.key}.md`, import.meta.url)), 'utf8')]));
/** @param {string} tenantName */
export const articles = (tenantName) => NAV.map((n) => ({ key: n.key, feature: n.feature, roles: n.roles, ...parseArticle(String(source.get(n.key)), { tenant: tenantName, platform: PLATFORM.name }) }));
