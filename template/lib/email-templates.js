// @ts-check
// One template per message (test/unit/email.test.js fails on an event without one). Each returns { subject, text, html }.
// No emoji. Copy names the tenant from its row, never a literal.
import { PLATFORM } from './platform.js';

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** @param {{ subject: string, lines: string[], button?: { label: string, url: string }, after?: string }} m */
function message({ subject, lines, button, after }) {
  const text = [...lines, ...(button ? [`${button.label}: ${button.url}`] : []), ...(after ? [after] : [])].join('\n\n');
  const p = (/** @type {string} */ s) => `<p style="margin:0 0 16px">${esc(s).replace(/\n/g, '<br>')}</p>`;
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4f6f8;color:#17212b;font:16px/1.5 -apple-system,Segoe UI,sans-serif"><div style="max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border-radius:12px">${lines.map(p).join('')}${button ? `<p style="margin:0 0 16px"><a href="${esc(button.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#17212b;color:#ffffff;text-decoration:none;font-weight:600">${esc(button.label)}</a></p>` : ''}${after ? p(after) : ''}</div></body></html>`;
  return { subject, text, html };
}

export const EVENTS = Object.freeze(['invite', 'password_reset', 'support_request', 'domain_status']);
/** @type {Record<string, (d: any) => { subject: string, text: string, html: string }>} */
export const TEMPLATES = {
  invite: (d) => message({
    subject: `You've been added to ${d.place}`,
    lines: [`You now have access to ${d.place} on ${PLATFORM.name}.`],
    button: { label: d.hasPassword ? 'Sign in' : 'Choose your password', url: d.url },
    after: d.hasPassword ? 'Use the password you already have.' : 'The link works once and for a limited time. If it has expired, use "Forgot your password?" on the sign-in page.',
  }),
  password_reset: (d) => message({
    subject: `Set your ${d.place} password`, lines: ['Someone asked to set a new password for this address.'],
    button: { label: 'Choose a new password', url: d.url }, after: "If that wasn't you, ignore this email. Your password hasn't changed.",
  }),
  support_request: (d) => message({
    subject: `${d.tenant}: ${{ question: 'a question', request: 'a request', problem: "something isn't working" }[/** @type {'question'} */ (d.kind)]}`,
    lines: [`${d.asker} (${d.role}) at ${d.tenant} wrote:`, d.message, `Page: ${d.page || 'not known'}. Reply to this email to answer them.`],
    button: { label: 'Open Requests', url: d.url },
  }),
  domain_status: (d) => message({
    subject: `${d.host}: ${d.words}`, lines: [d.active ? `${d.host} is connected and showing your site.` : `${d.host} has a problem: ${d.error}`],
    button: { label: 'Open Web address', url: d.url },
  }),
};
