// The one list of console pages. The sidebar and every page header are built from it (PLATFORM-STANDARD §9).
// `group` is the heading it sits under in the sidebar (UI-UX-STANDARD §2.2); entries of one group stay together.
export const NAV = [
  { key: 'overview', href: '/', label: 'Overview', icon: 'overview', desc: 'Every platform at a glance, and what needs you today.' },
  { key: 'tenants', group: 'Customers', href: '/tenants', label: 'Tenants', icon: 'tenants', desc: 'Every tenant on every platform, as of the last read. Open one to see everything about it.' },
  { key: 'domains', group: 'Customers', href: '/domains', label: 'Domains', icon: 'domains', desc: 'Every address, grouped under the tenant it belongs to, and whether it works.' },
  { key: 'presence', group: 'Marketing', href: '/presence', label: 'Presence', icon: 'presence', desc: 'Score any business\'s online presence, approve the result, and choose which platform tenant sees it.' },
  { key: 'traffic', group: 'Marketing', href: '/traffic', label: 'Traffic', icon: 'traffic', desc: 'Visits to tenants\' websites and what came of them, and which admin pages get used. Counts only.' },
  { key: 'meta', group: 'Marketing', href: '/meta', label: 'Meta', icon: 'meta', desc: 'Which tenants have connected Facebook and Instagram, and any post that didn\'t go out.' },
  { key: 'google', group: 'Marketing', href: '/google', label: 'Google', icon: 'google', desc: 'Which tenants have connected their Google Business Profile, and any post that didn\'t go out.' },
  { key: 'activity', group: 'System', href: '/activity', label: 'Activity', icon: 'activity', desc: 'How many people sign in to each platform. Counts only.' },
  { key: 'products', group: 'System', href: '/products', label: 'Platforms', icon: 'products', desc: 'The platforms SimplexCore watches, how it reaches them, alerts, and the change log.' },
];
