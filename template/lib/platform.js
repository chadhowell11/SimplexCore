// @ts-check
// Who this platform is. Shared pages and tenant-facing code take names from here or from the tenant, never a literal.
export const PLATFORM = Object.freeze({
  key: 'exampleco',
  name: 'Exampleco',
  accent: '#0b6e77', // the platform's own colour, on its icon and any tenant's that hasn't chosen one
  tagline: 'Replace this line with what Exampleco does.',
});
export const ROLES = Object.freeze(/** @type {const} */ (['staff', 'manager', 'owner'])); // rising
/** @param {string | null | undefined} role @param {string} min */
export const roleAtLeast = (role, min) => ROLES.indexOf(/** @type {any} */ (role)) >= 0 && ROLES.indexOf(/** @type {any} */ (role)) >= ROLES.indexOf(/** @type {any} */ (min));
export const TENANT_STATUSES = Object.freeze(['setup', 'live', 'archived']);
