// @ts-check
// Scheduled rescans (D15), after Restful's monthlyRescans (D347). Every company with a baseline is scanned again on its
// schedule (weekly, monthly or quarterly, D37; monthly unless an operator picked another), the way its baseline was (its listing, its website, the baseline's industry), and saved as a
// draft with source 'monthly' for an operator to approve, unless the operator chose to auto-approve that company's
// monthly rescans (core.companies.auto_approve_monthly) and the rescan has a score.
//
// A rescan that fails leaves the company due, so the next day's run tries again; one failure never stops the others.
// lib/monitor.js runs this once a day at RESCAN_HOUR_UTC, under its own lock, only when presence is switched on.
import { collectPresence } from './presence.js';
import { saveScan, rescansDue, autoApprove } from './presence-store.js';

/** The hour (UTC) the monitor runs the day's rescans. 09:00 UTC is early morning across the US. */
export const RESCAN_HOUR_UTC = 9;

/**
 * Rescan every company that is due.
 * @param {{ now?: Date, collect?: typeof collectPresence, log?: (line: string) => void, dryRun?: boolean }} [o] collect: tests only
 * @returns {Promise<{ due: number, done: number, approved: number, failed: string[] }>}
 */
export async function monthlyRescans(o = {}) {
  const now = o.now || new Date();
  const log = o.log || ((/** @type {string} */ l) => console.log(l));
  const due = await rescansDue(now);
  if (o.dryRun) return { due: due.length, done: 0, approved: 0, failed: [] };
  /** @type {string[]} */ const failed = [];
  let done = 0; let approved = 0;
  for (const c of due) {
    try {
      const found = await (o.collect || collectPresence)(c.input, { now });
      const saved = await saveScan(found, { operatorId: null, source: 'monthly', companyId: c.id });
      done += 1;
      if (c.autoApprove && await autoApprove(String(saved.scan.id))) approved += 1;
    } catch (e) {
      failed.push(c.name);
      log(`[presence] scheduled rescan of ${c.name} (#${c.id}) failed, will try again tomorrow: ${/** @type {Error} */ (e).message}`);
    }
  }
  if (due.length) log(`[presence] scheduled rescans: ${done} of ${due.length} done, ${approved} auto-approved${failed.length ? `, ${failed.length} failed` : ''}`);
  return { due: due.length, done, approved, failed };
}
