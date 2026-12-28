// npm run dev: the whole platform on this computer, with nothing to sign up for. A local Postgres, a stand-in for the
// sign-in service, two tenants and a console administrator, all with the password printed below. Never for production.
import { execFileSync } from 'node:child_process';
import { startFakeAuth } from '../test/helpers/fake-auth.js';

const PASSWORD = 'exampleco dev password';
if (process.env.NODE_ENV === 'production') { console.error('npm run dev is for a development computer only.'); process.exit(1); }
process.env.PORT ||= '8080';
if (!process.env.EXC_DATABASE_URL) process.env.EXC_DATABASE_URL = execFileSync('bash', ['scripts/dev-db.sh'], { encoding: 'utf8' }).trim().split('EXC_DATABASE_URL=').pop();
const auth = await startFakeAuth();
Object.assign(process.env, { EXC_BASE_DOMAIN: 'localhost', EXC_SECRET: 'd'.repeat(64), EXC_SUPABASE_URL: auth.url, EXC_SUPABASE_PUBLISHABLE_KEY: 'dev', EXC_SUPABASE_SECRET_KEY: 'dev' });

const { platformQuery: sql } = await import('../lib/db.js');
const { F } = await import('../lib/features.js');
const { migrate } = await import('./migrate.js');
await migrate();
const on = Object.fromEntries(F.KEYS.map((k) => [k, true]));
// The stand-in forgets its logins when it stops, so the seeded people are written again at each start.
const person = (email) => auth.add(email, PASSWORD);
for (const [slug, name, accent] of [['north', 'North Example', '#0b6e77'], ['south', 'South Example', '#8a3b12']]) {
  const id = (await sql(`insert into platform.tenants (slug, name, status, accent, features) values ($1, $2, 'live', $3, $4) on conflict (slug) do update set name = platform.tenants.name returning id`, [slug, name, accent, on])).rows[0].id;
  await sql("delete from public.memberships where tenant_id = $1 and email like '%@example.com'", [id]);
  for (const role of ['owner', 'manager', 'staff']) {
    const u = person(`${role}.${slug}@example.com`);
    await sql('insert into public.memberships (tenant_id, user_id, email, name, role) values ($1, $2, $3, $4, $5)', [id, u.id, u.email, `${role[0].toUpperCase()}${role.slice(1)} ${name.split(' ')[0]}`, role]);
  }
  if (!(await sql('select 1 from public.updates where tenant_id = $1', [id])).rows[0]) await sql("insert into public.updates (tenant_id, title, body, published) values ($1, 'Welcome', $2, true)", [id, `This is the first update from ${name}.`]);
}
const admin = person('admin@example.com');
await sql("delete from platform.platform_admins where email = 'admin@example.com'");
await sql('insert into platform.platform_admins (user_id, email) values ($1, $2)', [admin.id, admin.email]);

await import('../server.js');
const p = process.env.PORT;
console.log(`
  A tenant's site    http://north.localhost:${p}
  Its admin          http://north.localhost:${p}/admin     owner.north@example.com (also manager.north, staff.north)
  A second tenant    http://south.localhost:${p}/admin     owner.south@example.com
  The console        http://console.localhost:${p}         admin@example.com
  Password for all   ${PASSWORD}
`);
