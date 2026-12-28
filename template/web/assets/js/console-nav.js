// The platform console's pages. Never mixed with a tenant's own admin (nav.js).
export const CONSOLE_NAV = [
  { key: 'tenants', href: '/', label: 'Tenants', icon: 'building', desc: 'Every account on the platform, and its switches.' },
  { key: 'requests', href: '/requests', label: 'Requests', icon: 'inbox', desc: 'What tenants have asked, and what still needs an answer.' },
  { key: 'activity', href: '/activity', label: 'Activity', icon: 'clock', desc: 'The latest changes, by whom, before and after.' },
  { key: 'system', href: '/system', label: 'System', icon: 'pulse', desc: 'What is connected, and what is not set up yet.' },
];
