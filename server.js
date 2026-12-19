// @ts-check
// Boot: migrations first (a failed one stops the boot, so the previous deploy stays live), then the app, then the
// monitor (unless SXC_MONITOR=off, the kill switch).
import { createApp } from './app.js';
import { migrate } from './scripts/migrate.js';
import { startMonitor } from './lib/monitor.js';
import { monitorOn, port, databaseUrl } from './lib/env.js';

if (!databaseUrl()) {
  console.error('SXC_DATABASE_URL is not set: SimplexCore will not start without its database.');
  process.exit(1);
}
try {
  await migrate();
} catch (e) {
  console.error('boot: migrations failed:', /** @type {Error} */ (e).message);
  process.exit(1);
}
const app = createApp();
app.listen(port(), () => console.log(`SimplexCore listening on ${port()}`));
if (monitorOn()) startMonitor();
else console.log('monitor: switched off (SXC_MONITOR=off)');
