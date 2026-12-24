// The one list of console pages. The sidebar and every page header are built from it (PLATFORM-STANDARD §9).
export const NAV = [
  { key: 'overview', href: '/', label: 'Overview', icon: 'overview', desc: 'Every platform at a glance, and what needs you today.' },
  { key: 'tenants', href: '/tenants', label: 'Tenants', icon: 'tenants', desc: 'Every tenant on every platform, as of the last read.' },
  { key: 'domains', href: '/domains', label: 'Domains', icon: 'domains', desc: 'Every custom domain and subdomain, and its state.' },
  { key: 'presence', href: '/presence', label: 'Presence', icon: 'presence', desc: 'Score any business\'s online presence, approve the result, and choose which platform tenant sees it.' },
  { key: 'traffic', href: '/traffic', label: 'Traffic', icon: 'traffic', desc: 'Visits to tenants\' websites and what came of them, and which admin pages get used. Counts only.' },
  { key: 'meta', href: '/meta', label: 'Meta', icon: 'meta', desc: 'Which tenants have connected Facebook and Instagram, and any post that didn\'t go out.' },
  { key: 'activity', href: '/activity', label: 'Activity', icon: 'activity', desc: 'How many people sign in to each platform. Counts only.' },
  { key: 'products', href: '/products', label: 'Platforms', icon: 'products', desc: 'The platforms SimplexCore watches, how it reaches them, alerts, and the change log.' },
];
