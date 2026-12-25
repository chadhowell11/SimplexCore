// One invented restaurant's baseline as Restful's simplexcore.presence_baselines view gives it (D37), with the result the
// engine here gives the same facts.
import { corpus, toCoreFacts, KEY_MAP } from './presence-corpus.js';
import { readSiteSignals } from '../../lib/logic/presence/site.js';
import { scorePresence } from '../../lib/logic/presence/score.js';
import { PROFILES } from '../../lib/logic/presence/profiles.js';

const back = Object.fromEntries(Object.entries(KEY_MAP).map(([a, b]) => [b, a]));
const P = PROFILES.restaurant;

export function restfulRow() {
  const { page, facts: f } = corpus().find(({ facts }) => ['website', 'google', 'search', 'design'].every((k) => facts[k].state === 'read') && !facts.restful && facts.terms.cuisine && facts.design.items.length === 8
    && facts.design.items.every((i) => i.rating !== 'great'));
  const signals = readSiteSignals(page.html, page.url, P, page.headers);
  const result = scorePresence(toCoreFacts(f, signals), P);
  const old = (items) => items.map((i) => (i.key === 'offer_easy' ? { ...i, key: 'menu_easy' } : i));
  const checks = result.checks.map((c) => ({ ...c, key: back[c.key] || c.key, source: c.source === 'platform' ? 'restful' : c.source, ...(c.items ? { items: old(c.items) } : {}) }));
  return { result, row: { rubric_version: 3, score: result.score, checked_points: result.checkedPoints, checks, facts: { ...f, website: { ...f.website, signals } } } };
}
