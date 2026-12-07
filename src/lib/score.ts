import type { Account, Dataset, Finding, Inspection, Property, Turnover } from './types';

/** Health score weights (sum = 100). */
export const WEIGHTS = {
  coverage: 30,
  recording: 20,
  checklist: 15,
  delivery: 10,
  actioned: 15,
  trend: 10,
} as const;

export type PartKey = keyof typeof WEIGHTS;

export const PART_LABELS: Record<PartKey, string> = {
  coverage: 'Inspection coverage',
  recording: 'Recording success',
  checklist: 'Checklist completion',
  delivery: 'Report delivery',
  actioned: 'Findings actioned',
  trend: 'Trend vs prior 14 days',
};

export const SCORE_WINDOW_DAYS = 14;

export type HealthStatus = 'healthy' | 'watch' | 'at_risk';

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** Divide-by-zero-safe ratio, clamped to [0, 1]. Returns `fallback` when the denominator is 0 or invalid. */
export function safeRatio(num: number, den: number, fallback: number): number {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return fallback;
  return clamp01(num / den);
}

export function statusFor(score: number): HealthStatus {
  const s = Math.round(score);
  if (s >= 80) return 'healthy';
  if (s >= 60) return 'watch';
  return 'at_risk';
}

export const STATUS_LABEL: Record<HealthStatus, string> = { healthy: 'Healthy', watch: 'Watch', at_risk: 'At risk' };

// ---------------------------------------------------------------------------
// Per-dataset indexes, cached so repeated score calls stay cheap.

interface Index {
  accountById: Map<string, Account>;
  propertyById: Map<string, Property>;
  turnoversByAccount: Map<string, Turnover[]>;
  inspectionsByAccount: Map<string, Inspection[]>;
  findingsByAccount: Map<string, Finding[]>;
}

const cache = new WeakMap<Dataset, Index>();

function group<T extends { accountId: string }>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const list = m.get(r.accountId);
    if (list) list.push(r);
    else m.set(r.accountId, [r]);
  }
  return m;
}

export function indexOf(ds: Dataset): Index {
  let idx = cache.get(ds);
  if (!idx) {
    idx = {
      accountById: new Map(ds.accounts.map((a) => [a.id, a])),
      propertyById: new Map(ds.properties.map((p) => [p.id, p])),
      turnoversByAccount: group(ds.turnovers),
      inspectionsByAccount: group(ds.inspections),
      findingsByAccount: group(ds.findings),
    };
    cache.set(ds, idx);
  }
  return idx;
}

// ---------------------------------------------------------------------------

export interface WindowMetrics {
  turnovers: number; // eligible turnovers: baselined homes, after the account connected
  inspections: number;
  failed: number;
  withReport: number;
  verified: number;
  missed: number;
  findings: number;
  actioned: number;
  coverage: number;
  recording: number;
  checklist: number;
  delivery: number;
  actionedRate: number;
}

/**
 * True if a turnover should have been inspected: it happened after the account connected its PMS.
 * Turnovers at homes with no baseline still count, so a stalled onboarding shows up as low coverage.
 */
export function isEligibleTurnover(t: Turnover, ds: Dataset): boolean {
  const acc = indexOf(ds).accountById.get(t.accountId);
  if (!acc) return false;
  return t.dayAgo < acc.connectedDaysAgo;
}

/**
 * Metrics for turnovers / inspections / findings with dayAgo in [fromDay, toDay] (inclusive, 0 = today).
 * Ratios with no denominator fall back to 0 (no evidence the thing is working), except findings
 * actioned, which falls back to 1 (no findings means nothing was left un-actioned).
 */
export function windowMetrics(ds: Dataset, accountId: string, fromDay: number, toDay: number): WindowMetrics {
  const idx = indexOf(ds);
  const inRange = (d: number) => d >= fromDay && d <= toDay;
  const turnovers = (idx.turnoversByAccount.get(accountId) ?? []).filter((t) => inRange(t.dayAgo) && isEligibleTurnover(t, ds)).length;
  const insp = (idx.inspectionsByAccount.get(accountId) ?? []).filter((i) => inRange(i.dayAgo));
  const fnds = (idx.findingsByAccount.get(accountId) ?? []).filter((f) => inRange(f.detectedDaysAgo));

  let failed = 0;
  let withReport = 0;
  let verified = 0;
  let missed = 0;
  for (const i of insp) {
    if (i.status === 'failed') failed++;
    if (i.hasReport) withReport++;
    verified += i.checklistCounts.verified;
    missed += i.checklistCounts.missed;
  }
  const actioned = fnds.filter((f) => f.actioned).length;
  const inspections = insp.length;
  return {
    turnovers,
    inspections,
    failed,
    withReport,
    verified,
    missed,
    findings: fnds.length,
    actioned,
    coverage: safeRatio(inspections, turnovers, 0),
    recording: inspections > 0 ? clamp01(1 - failed / inspections) : 0,
    checklist: safeRatio(verified, verified + missed, 0),
    delivery: safeRatio(withReport, inspections, 0),
    actionedRate: safeRatio(actioned, fnds.length, 1),
  };
}

/** Score of the five measured parts only (0..1), used for the trend comparison and the sparkline. */
export function baseScore(m: WindowMetrics): number {
  const w = WEIGHTS;
  const total = w.coverage + w.recording + w.checklist + w.delivery + w.actioned;
  return clamp01(
    (w.coverage * m.coverage + w.recording * m.recording + w.checklist * m.checklist + w.delivery * m.delivery + w.actioned * m.actionedRate) / total,
  );
}

export interface ScorePart {
  key: PartKey;
  label: string;
  weight: number;
  value: number; // 0..1
  points: number; // value * weight
  detail: string;
}

export interface HealthScore {
  accountId: string;
  score: number; // 0..100, unrounded
  status: HealthStatus;
  parts: ScorePart[];
  current: WindowMetrics;
  prior: WindowMetrics;
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export function healthScore(ds: Dataset, accountId: string): HealthScore {
  const current = windowMetrics(ds, accountId, 0, SCORE_WINDOW_DAYS - 1);
  const prior = windowMetrics(ds, accountId, SCORE_WINDOW_DAYS, SCORE_WINDOW_DAYS * 2 - 1);
  const priorHasData = prior.turnovers > 0 || prior.inspections > 0;
  const delta = baseScore(current) - baseScore(prior);
  // Flat = 0.5. Each base-score point gained or lost moves the trend by 5 points of its 0..1 range.
  const trend = priorHasData ? clamp01(0.5 + delta * 5) : 0.5;

  const values: Record<PartKey, [number, string]> = {
    coverage: [current.coverage, `${current.inspections} inspections / ${current.turnovers} turnovers`],
    recording: [current.recording, `${current.failed} failed of ${current.inspections}`],
    checklist: [current.checklist, `${current.verified} verified, ${current.missed} missed`],
    delivery: [current.delivery, `${current.withReport} reports of ${current.inspections}`],
    actioned: [current.actionedRate, `${current.actioned} of ${current.findings} findings`],
    trend: [trend, priorHasData ? `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)} pts vs prior 14 days` : 'No prior data yet (neutral)'],
  };
  const parts: ScorePart[] = (Object.keys(WEIGHTS) as PartKey[]).map((key) => {
    const [value, detail] = values[key];
    const v = clamp01(value);
    return { key, label: PART_LABELS[key], weight: WEIGHTS[key], value: v, points: v * WEIGHTS[key], detail };
  });
  const score = parts.reduce((s, p) => s + p.points, 0);
  return { accountId, score, status: statusFor(score), parts, current, prior };
}

/**
 * 14 points: base score (0..100) over a rolling 7-day window ending on each of the last 14 days,
 * oldest first. `null` where the account had nothing to measure yet (before it connected).
 */
export function scoreSparkline(ds: Dataset, accountId: string): (number | null)[] {
  const out: (number | null)[] = [];
  for (let d = SCORE_WINDOW_DAYS - 1; d >= 0; d--) {
    const m = windowMetrics(ds, accountId, d, d + 6);
    out.push(m.turnovers > 0 ? Math.round(baseScore(m) * 1000) / 10 : null);
  }
  return out;
}

export { pct };
