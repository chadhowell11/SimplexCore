// The tenant admin's pages, one entry each (UI-UX-STANDARD §2.1). The menu, the page header, the guide and the visit
// counts all come from this list, on the server too. `roles` is the least role that may open it; the server checks again.
export const GROUPS = [{ key: 'run', label: 'Day to day' }, { key: 'setup', label: 'Set up' }];
export const NAV = [
  { key: 'home', href: '/admin', label: 'Home', icon: 'home', desc: 'Where things stand today.', group: 'run' },
  { key: 'updates', href: '/admin/updates', label: 'Updates', icon: 'megaphone', desc: 'Short news for the front page of your site.', group: 'run', feature: 'updates' },
  { key: 'guide', href: '/admin/guide', label: 'Guide', icon: 'book', desc: 'How each page works, in plain words.', group: 'run' },
  { key: 'people', href: '/admin/people', label: 'People', icon: 'people', desc: 'Who can sign in here, and what they can do.', group: 'setup', roles: 'manager' },
  { key: 'domains', href: '/admin/domains', label: 'Web address', icon: 'globe', desc: 'Use your own domain for your site.', group: 'setup', feature: 'own_domain', roles: 'manager' },
  { key: 'settings', href: '/admin/settings', label: 'Settings', icon: 'settings', desc: 'Your name, time zone, color and reply address.', group: 'setup', roles: 'manager' },
];
