// The nav registry's rules (PLATFORM-STANDARD §9, UI-UX-STANDARD §2.1–§2.3): one list builds the sidebar, every page
// header and the help link. Pure, so a platform's static test can check its own list:
//   assert.deepEqual(checkNav(NAV, { icons: iconNames() }), [])
/**
 * @param {{ key: string, href: string, label: string, icon: string, desc: string, group?: string, guide?: string, feature?: string, roles?: string[] }[]} nav
 * @param {{ icons?: string[], groups?: string[], requireGuide?: boolean }} [o]
 * @returns {string[]} problems, empty when the list is sound
 */
export function checkNav(nav, { icons = null, groups = null, requireGuide = false } = {}) {
  const out = [];
  const keys = new Set(), hrefs = new Set(), iconsUsed = new Map();
  for (const n of nav) {
    const at = n && n.key ? `nav "${n.key}"` : 'a nav entry';
    if (!n || !/^[a-z][a-z0-9-]*$/.test(n.key || '')) { out.push(`${at}: key must be lowercase with dashes`); continue; }
    if (keys.has(n.key)) out.push(`${at}: key used twice`); keys.add(n.key);
    if (!n.href || !n.href.startsWith('/')) out.push(`${at}: href must start with /`);
    else { if (hrefs.has(n.href)) out.push(`${at}: href ${n.href} used twice`); hrefs.add(n.href); }
    if (!n.label) out.push(`${at}: no label`);
    if (!n.desc || n.desc.length < 10) out.push(`${at}: needs a one-line description`);
    if (!n.icon) out.push(`${at}: no icon`);
    else if (icons && !icons.includes(n.icon)) out.push(`${at}: icon "${n.icon}" is not registered`);
    else if (iconsUsed.has(n.icon)) out.push(`${at}: icon "${n.icon}" is already ${iconsUsed.get(n.icon)}'s (every page has its own)`);
    if (n.icon) iconsUsed.set(n.icon, n.key);
    if (groups && n.group && !groups.includes(n.group)) out.push(`${at}: group "${n.group}" is not one of ${groups.join(', ')}`);
    if (requireGuide && !n.guide) out.push(`${at}: no guide article`);
    if (/\p{Extended_Pictographic}/u.test(`${n.label} ${n.desc}`)) out.push(`${at}: emoji in the label or description`);
  }
  return out;
}
