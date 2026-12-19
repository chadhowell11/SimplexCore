// @ts-check
// A company's Presence Score over time (D14), after Restful's lib/logic/presenceTrend.js (D347): when its monthly rescan
// is due, and the trend the console draws. Pure: `now` is an input.
//
// A company with a baseline is rescanned once a calendar month (UTC); a run that couldn't scan it leaves it due, so the
// next day tries again. Its baseline counts as this month's scan.
//
// The trend compares like with like: only scans scored with today's rules AND the same industry profile at the same
// version (a scan scored any other way is counted in `older`, never drawn beside the new ones), from the baseline on. A
// withdrawn scan isn't drawn. A scan with too little to score is a gap (score null), never a zero.

/** Midnight UTC on the first of the month holding `now`. @param {Date} now */
export const monthStart = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
/** Midnight UTC on the first of the next month: when the next monthly rescan is due. @param {Date} now */
export const nextMonthStart = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

/**
 * @typedef {{ id: string, created_at: string | Date, source: string, status: string, is_baseline: boolean, score: number | null,
 *   rubric_version: number, profile_key: string, profile_version: number }} TrendScan
 */

/**
 * Is this company's monthly rescan due? Yes unless a monthly rescan or its baseline was made since the month began.
 * @param {{ now: Date, scans: Pick<TrendScan, 'created_at' | 'source' | 'is_baseline'>[] }} o
 */
export function rescanDue({ now, scans }) {
  const from = monthStart(now).getTime();
  return !scans.some((s) => (s.source === 'monthly' || s.is_baseline) && new Date(s.created_at).getTime() >= from);
}

/**
 * The trend from the baseline on, oldest first, with the change from the baseline to the latest scored scan.
 * @param {{ scans: TrendScan[], version: number, profile: string, profileVersion: number }} o
 */
export function trendPoints({ scans, version, profile, profileVersion }) {
  const t = (/** @type {TrendScan} */ s) => new Date(s.created_at).getTime();
  const live = scans.filter((s) => s.status !== 'withdrawn');
  const same = live.filter((s) => s.rubric_version === version && s.profile_key === profile && s.profile_version === profileVersion).sort((a, b) => t(a) - t(b));
  const base = same.find((s) => s.is_baseline) || null;
  const points = same.filter((s) => !base || t(s) >= t(base))
    .map((s) => ({ id: String(s.id), created_at: new Date(s.created_at).toISOString(), score: s.score, baseline: s.is_baseline, source: s.source, status: s.status }));
  const latest = [...points].reverse().find((p) => p.score !== null) || null;
  const baseline = base ? points.find((p) => p.id === String(base.id)) || null : null;
  const change = baseline && baseline.score !== null && latest && latest.id !== baseline.id ? Number(latest.score) - Number(baseline.score) : null;
  return { baseline, latest, change, points, older: live.length - same.length };
}
