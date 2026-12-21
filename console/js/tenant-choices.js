// What the Presence page's tenant picker offers for one platform (D20). Pure: no DOM, so a unit test can hold it.
// A read that failed or never happened is said so, and the operator can still type an id; it is never "no tenants".

/**
 * @param {{ productName: string, tenants?: Array<{ tenant_id: string, name?: string|null, slug?: string|null }>|null,
 *   run?: { state?: string, last_ok_at?: string|null, last_error?: string|null }|null, readError?: string|null,
 *   linkedIds?: string[] }} a
 * @returns {{ mode: 'list'|'type', options: Array<{ value: string, label: string }>, note: string|null, tone: 'muted'|'warn' }}
 */
export function tenantChoices(a) {
  const name = a.productName;
  if (a.readError) {
    return { mode: 'type', options: [], tone: 'warn', note: `Couldn't read ${name}'s tenants (${a.readError}). Type the tenant id instead.` };
  }
  const linked = new Set(a.linkedIds || []);
  const all = a.tenants || [];
  const options = all.filter((t) => !linked.has(t.tenant_id))
    .map((t) => ({ value: t.tenant_id, label: t.slug && t.slug !== t.name ? `${t.name || t.tenant_id} (${t.slug})` : (t.name || t.tenant_id) }))
    .sort((x, y) => x.label.localeCompare(y.label, undefined, { sensitivity: 'base' }));
  const run = a.run || null;
  const neverRead = !run || !run.last_ok_at;
  if (!all.length) {
    if (run && run.state === 'failed') return { mode: 'type', options: [], tone: 'warn', note: `The last read of ${name}'s tenants failed${run.last_error ? ` (${run.last_error})` : ''}. Type the tenant id instead.` };
    if (neverRead) return { mode: 'type', options: [], tone: 'muted', note: `${name}'s tenants haven't been read yet: its data isn't connected (Owner steps, section 5). Type the tenant id instead.` };
    return { mode: 'type', options: [], tone: 'muted', note: `${name} has no tenants. Type a tenant id if you know one.` };
  }
  const stale = run && run.state === 'failed' ? `The last read failed, so this list may be out of date.` : null;
  if (!options.length) return { mode: 'type', options: [], tone: 'muted', note: `Every ${name} tenant is already linked to this business.` };
  return { mode: 'list', options, tone: stale ? 'warn' : 'muted', note: stale };
}
