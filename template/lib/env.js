// @ts-check
// The one file that reads this platform's own environment (EXC_*). test/static/guards.test.js fails on a read anywhere
// else. Every value is read when it is asked for, so nothing depends on import order.

/** Every variable, by name: docs, render.yaml and the console's System page all come from this list. */
export const ENV = Object.freeze({
  databaseUrl: 'EXC_DATABASE_URL',
  databaseCa: 'EXC_DATABASE_CA',
  baseDomain: 'EXC_BASE_DOMAIN',
  secret: 'EXC_SECRET',
  supabaseUrl: 'EXC_SUPABASE_URL',
  supabasePublicKey: 'EXC_SUPABASE_PUBLISHABLE_KEY',
  supabaseSecretKey: 'EXC_SUPABASE_SECRET_KEY',
  resendKey: 'EXC_RESEND_KEY',
  resendWebhook: 'EXC_RESEND_WEBHOOK_SECRET',
  sendingDomain: 'EXC_SENDING_DOMAIN',
  supportEmail: 'EXC_SUPPORT_EMAIL',
  renderKey: 'EXC_RENDER_API_KEY',
  renderService: 'EXC_RENDER_SERVICE_ID',
  renderHost: 'EXC_RENDER_HOST',
  sentryDsn: 'EXC_SENTRY_DSN',
  coreUrl: 'EXC_CORE_URL',
  trafficKey: 'EXC_CORE_TRAFFIC_KEY',
  jobs: 'EXC_JOBS',
});

/** Without these the server does not start. */
export const REQUIRED = Object.freeze(['databaseUrl', 'baseDomain', 'secret', 'supabaseUrl', 'supabasePublicKey', 'supabaseSecretKey']);

/** @param {keyof typeof ENV} name @returns {string | null} */
export function env(name) {
  const v = process.env[ENV[name]];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** The names of required variables that aren't set, or are set wrong. Never a value. */
export function missingRequired() {
  const out = REQUIRED.filter((k) => !env(/** @type {keyof typeof ENV} */ (k))).map((k) => ENV[/** @type {keyof typeof ENV} */ (k)]);
  const s = env('secret');
  if (s && !/^[0-9a-f]{64}$/i.test(s)) out.push(`${ENV.secret} (must be 64 hex characters)`);
  return out;
}

export const isProduction = () => process.env.NODE_ENV === 'production';
export const port = () => Number(process.env.PORT) || 8080;
/** The background jobs run unless EXC_JOBS is off (the kill switch). */
export const jobsOn = () => !/^(off|false|0|no)$/i.test(env('jobs') || '');
/** Stripe's variables, read by lib/stripe.js through @simplexit/stripe's fromEnv. */
export const STRIPE_PREFIX = 'EXC_';
export const stripeEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith(`${STRIPE_PREFIX}STRIPE_`)));
export const release = () => process.env.RENDER_GIT_COMMIT || null;

/** An address on one of our hosts. A local host keeps http and the port. @param {string} host @param {string} [path] */
export function urlOn(host, path = '/') {
  const local = host === 'localhost' || host.endsWith('.localhost');
  return `${local ? 'http' : 'https'}://${host}${local ? `:${port()}` : ''}${path}`;
}
