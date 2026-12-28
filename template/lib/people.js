// @ts-check
// The people who run a tenant. Managers look after staff and managers; only an owner adds, changes or removes an owner,
// and a tenant always keeps one.
import { HttpError, notFound } from './errors.js';
import { ensureLogin } from './supabase-auth.js';
import { queueEmail } from './email.js';
import { roleAtLeast } from './platform.js';

/** May someone with `actor`'s role give or take away `role`? Pure. @param {string} actor @param {string} role */
export const mayManage = (actor, role) => (role === 'owner' ? actor === 'owner' : roleAtLeast(actor, 'manager'));
const refuse = () => { throw new HttpError(403, 'INSUFFICIENT_ROLE', 'Only an owner can add, change or remove an owner.'); };
const LAST = 'Every account needs an owner. Make someone else an owner first.';

/**
 * @param {ReturnType<typeof import('./db.js').tenantDb>} db @param {{ email: string, name: string, role: string }} p
 * @returns {Promise<{ id: string, emailed: boolean }>}
 */
export async function addPerson(db, { email, name, role }) {
  if (!mayManage(db.role, role)) refuse();
  const userId = await ensureLogin(email);
  const r = await db.query('insert into public.memberships (tenant_id, user_id, email, name, role) values (platform.current_tenant(), $1, $2, $3, $4) on conflict (tenant_id, user_id) do nothing returning id', [userId, email, name, role]);
  if (!r.rows[0]) throw new HttpError(409, 'ALREADY_HERE', `${email} already has access.`);
  // The person is added whether or not the email could be queued; the page says which.
  const emailed = await sendInvite(db.tenantId, email).then(() => true, (e) => { console.error('invite not queued:', e.message); return false; });
  return { id: r.rows[0].id, emailed };
}
/** @param {string | null} tenantId @param {string} email */
export const sendInvite = (tenantId, email) => queueEmail({ tenantId, to: email, template: 'invite' });

/** Change a role, or remove the person (role null). @param {ReturnType<typeof import('./db.js').tenantDb>} db @param {string} id @param {string | null} role */
export const changePerson = (db, id, role) => db.tx(async (q) => {
  // Every owner row is locked, so two owners can't step down at the same moment and leave none.
  const owners = (await q("select id from public.memberships where role = 'owner' order by id for update")).rows;
  const p = (await q('select id, role from public.memberships where id = $1 for update', [id])).rows[0];
  if (!p) throw notFound();
  if (!mayManage(db.role, p.role) || (role && !mayManage(db.role, role))) refuse();
  if (p.role === 'owner' && role !== 'owner' && owners.length <= 1) throw new HttpError(409, 'LAST_OWNER', LAST);
  if (role) await q('update public.memberships set role = $2, updated_at = now() where id = $1', [id, role]);
  else await q('delete from public.memberships where id = $1', [id]);
});
