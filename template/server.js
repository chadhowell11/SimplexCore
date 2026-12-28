// @ts-check
// Boot: settings, then migrations, then the tenant list, then listen. Any of them failing stops the boot, so Render keeps
// the previous version live.
import { createApp } from './app.js';
import { closePool } from './lib/db.js';
import { jobsOn, missingRequired, port } from './lib/env.js';
import { startJobs, stopJobs } from './lib/jobs.js';
import { PLATFORM } from './lib/platform.js';
import { tenants } from './lib/registry.js';
import { stripe } from './lib/stripe.js';
import { counts } from './lib/telemetry.js';
import { migrate } from './scripts/migrate.js';

const missing = missingRequired();
if (missing.length) { console.error(`${PLATFORM.name} can't start. Not set: ${missing.join(', ')}. See docs/OWNER-STEPS.md.`); process.exit(1); }
try { await migrate(); await tenants().start(); } catch (e) { console.error('boot:', /** @type {Error} */ (e).message); process.exit(1); }
for (const w of stripe.configWarnings()) console.warn(w);

const server = createApp().listen(port(), () => console.log(`${PLATFORM.name} listening on ${port()}`));
if (jobsOn()) startJobs(); else console.log('background jobs: switched off');

process.on('SIGTERM', () => {
  stopJobs();
  tenants().stop();
  server.close(async () => { await counts().stop().catch(() => {}); await closePool(); process.exit(0); });
  setTimeout(() => process.exit(0), 10_000).unref();
});
