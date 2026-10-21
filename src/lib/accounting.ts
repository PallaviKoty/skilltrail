import {
  type Activity,
  type ActivityBalance,
  type ClassSession,
  type DataState,
  type Package,
  type PackageDraft,
  type SessionDraft,
  type SessionStatus,
  isRegularConsuming,
} from './types';
import {
  addDays,
  dayOfWeek,
  formatDate,
  isValidISO,
  isValidTime,
  monthEnd,
  monthStart,
  weekRange,
} from './dates';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function newId(prefix: string): string {
  const c = globalThis.crypto as Crypto | undefined;
  const raw =
    c && typeof c.randomUUID === 'function'
      ? c.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${raw}`;
}

export class ValidationError extends Error {
  errors: string[];
  constructor(errors: string[]) {
    super(errors.join(' '));
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

const STATUSES: SessionStatus[] = ['scheduled', 'attended', 'missed', 'cancelled', 'makeup', 'holiday'];

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const emptyState = (): DataState => ({ activities: [], packages: [], sessions: [] });

/* ------------------------------------------------------------------ */
/* FIFO allocation                                                     */
/* ------------------------------------------------------------------ */

export function packageEligible(p: Package, date: string): boolean {
  return p.startDate <= date && (p.expiryDate === null || date <= p.expiryDate);
}

/**
 * Deterministic FIFO allocation. Regular classes (attended/missed) are processed
 * chronologically; each is assigned to ONE eligible package (oldest first) that
 * still has a free class. Returns sessionId -> packageId | null (null = unpaid).
 */
export function computeAllocations(packages: Package[], sessions: ClassSession[]): Map<string, string | null> {
  const result = new Map<string, string | null>();
  const activityIds = new Set(sessions.map((s) => s.activityId));
  for (const s of sessions) result.set(s.id, null);

  for (const activityId of activityIds) {
    const pkgs = packages
      .filter((p) => p.activityId === activityId)
      .sort((a, b) => cmp(a.startDate, b.startDate) || cmp(a.paymentDate, b.paymentDate) || cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id));
    const used = new Map<string, number>();
    const regular = sessions
      .filter((s) => s.activityId === activityId && isRegularConsuming(s.status))
      .sort((a, b) => cmp(a.date, b.date) || cmp(a.startTime, b.startTime) || cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id));
    for (const s of regular) {
      const p = pkgs.find((x) => packageEligible(x, s.date) && (used.get(x.id) ?? 0) < x.classesPurchased);
      if (p) {
        used.set(p.id, (used.get(p.id) ?? 0) + 1);
        result.set(s.id, p.id);
      }
    }
  }
  return result;
}

/** Re-run FIFO allocation and store the result in each class record. */
export function reallocate(state: DataState): DataState {
  const alloc = computeAllocations(state.packages, state.sessions);
  let changed = false;
  const sessions = state.sessions.map((s) => {
    const pid = alloc.get(s.id) ?? null;
    if (s.packageId === pid) return s;
    changed = true;
    return { ...s, packageId: pid };
  });
  return changed ? { ...state, sessions } : state;
}

/** Regular classes that have no eligible prepaid package. */
export function unallocatedSessions(state: DataState): ClassSession[] {
  return state.sessions.filter((s) => isRegularConsuming(s.status) && s.packageId === null);
}

/* ------------------------------------------------------------------ */
/* Balances                                                            */
/* ------------------------------------------------------------------ */

export type PackageStatus = 'upcoming' | 'active' | 'expired' | 'exhausted';

export interface PackageUsage {
  used: number;
  free: number;
  status: PackageStatus;
}

export function packageUsage(state: DataState, p: Package, today: string): PackageUsage {
  const used = state.sessions.filter((s) => s.packageId === p.id && isRegularConsuming(s.status)).length;
  const free = Math.max(0, p.classesPurchased - used);
  let status: PackageStatus;
  if (p.expiryDate !== null && p.expiryDate < today) status = 'expired';
  else if (free === 0) status = 'exhausted';
  else if (p.startDate > today) status = 'upcoming';
  else status = 'active';
  return { used, free, status };
}

/** Make-ups still owed: missed classes not linked from any make-up session. */
export function outstandingMissed(state: DataState, activityId: string, ignoreMakeupId?: string): ClassSession[] {
  const linked = new Set(
    state.sessions
      .filter((s) => s.status === 'makeup' && s.makeupForSessionId && s.id !== ignoreMakeupId)
      .map((s) => s.makeupForSessionId as string),
  );
  return state.sessions
    .filter((s) => s.activityId === activityId && s.status === 'missed' && !linked.has(s.id))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.startTime, b.startTime));
}

export function activityBalance(state: DataState, activityId: string, today: string): ActivityBalance {
  const pkgs = state.packages.filter((p) => p.activityId === activityId);
  const sessions = state.sessions.filter((s) => s.activityId === activityId);
  const count = (st: SessionStatus) => sessions.filter((s) => s.status === st).length;

  const purchased = pkgs.reduce((n, p) => n + p.classesPurchased, 0);
  const attended = count('attended');
  const missed = count('missed');
  const consumed = attended + missed;

  let usableRemaining = 0;
  let expiredUnused = 0;
  let notStartedUnused = 0;
  for (const p of pkgs) {
    const u = packageUsage(state, p, today);
    if (p.expiryDate !== null && p.expiryDate < today) expiredUnused += u.free;
    else if (p.startDate > today) notStartedUnused += u.free;
    else usableRemaining += u.free;
  }

  return {
    activityId,
    purchased,
    consumed,
    remaining: purchased - consumed,
    usableRemaining,
    expiredUnused,
    notStartedUnused,
    attended,
    missed,
    makeupsAttended: count('makeup'),
    cancelled: count('cancelled'),
    holidays: count('holiday'),
    makeupsPending: outstandingMissed(state, activityId).length,
    unallocated: sessions.filter((s) => isRegularConsuming(s.status) && s.packageId === null).length,
    attendancePct: attended + missed === 0 ? null : Math.round((attended / (attended + missed)) * 100),
  };
}

/* ------------------------------------------------------------------ */
/* Calendar occurrences                                                */
/* ------------------------------------------------------------------ */

export interface CalendarEntry {
  key: string;
  activityId: string;
  date: string;
  startTime: string;
  status: SessionStatus;
  session: ClassSession | null; // null = generated from the weekly schedule, not yet recorded
}

/**
 * Weekly occurrences that are generated for the calendar. They only exist while the activity has
 * prepaid classes left to schedule: starting at the earliest package start date, one slot per
 * remaining prepaid class (purchased − consumed). Already-recorded dates are skipped, so cancelled
 * or holiday dates push the schedule out by one week and don't use up a class.
 */
export function generatedDates(state: DataState, a: Activity): string[] {
  const pkgs = state.packages.filter((p) => p.activityId === a.id);
  if (pkgs.length === 0) return [];
  const purchased = pkgs.reduce((n, p) => n + p.classesPurchased, 0);
  const regular = state.sessions.filter((s) => s.activityId === a.id);
  const consumed = regular.filter((s) => isRegularConsuming(s.status)).length;
  let budget = purchased - consumed;
  if (budget <= 0) return [];
  const recorded = new Set(regular.filter((s) => s.status !== 'makeup').map((s) => s.date));
  const base = pkgs.reduce((m, p) => (p.startDate < m ? p.startDate : m), pkgs[0].startDate);
  const startFrom = base > a.scheduleStart ? base : a.scheduleStart;
  const allExpire = pkgs.every((p) => p.expiryDate !== null);
  const lastExpiry = allExpire ? pkgs.reduce((m, p) => (p.expiryDate! > m ? p.expiryDate! : m), '') : null;

  let d = startFrom;
  while (dayOfWeek(d) !== a.dayOfWeek) d = addDays(d, 1);
  const out: string[] = [];
  for (let i = 0; i < 600 && budget > 0; i++, d = addDays(d, 7)) {
    if (lastExpiry && d > lastExpiry) break;
    if (recorded.has(d)) continue;
    out.push(d);
    budget--;
  }
  return out;
}

export function entriesInRange(state: DataState, from: string, to: string, activityId?: string | null): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  const recordedRegularDays = new Set<string>();
  for (const s of state.sessions) {
    if (activityId && s.activityId !== activityId) continue;
    if (s.date >= from && s.date <= to) {
      out.push({ key: s.id, activityId: s.activityId, date: s.date, startTime: s.startTime, status: s.status, session: s });
    }
    if (s.status !== 'makeup') recordedRegularDays.add(`${s.activityId}|${s.date}`);
  }
  for (const a of state.activities) {
    if (!a.active || (activityId && a.id !== activityId)) continue;
    for (const d of generatedDates(state, a)) {
      if (d < from || d > to) continue;
      if (recordedRegularDays.has(`${a.id}|${d}`)) continue;
      out.push({ key: `gen-${a.id}-${d}`, activityId: a.id, date: d, startTime: a.startTime, status: 'scheduled', session: null });
    }
  }
  return out.sort((x, y) => cmp(x.date, y.date) || cmp(x.startTime, y.startTime) || cmp(x.activityId, y.activityId));
}

export function nextClass(state: DataState, activityId: string, today: string): CalendarEntry | null {
  const horizon = addDays(today, 70);
  return (
    entriesInRange(state, today, horizon, activityId).find((e) => e.status === 'scheduled') ?? null
  );
}

export interface OverallStats {
  attendedThisMonth: number;
  missedThisMonth: number;
  makeupsPending: number;
  upcomingThisWeek: CalendarEntry[];
}

export function overallStats(state: DataState, today: string): OverallStats {
  const active = new Set(state.activities.filter((a) => a.active).map((a) => a.id));
  const from = monthStart(today);
  const to = monthEnd(today);
  const inMonth = state.sessions.filter((s) => active.has(s.activityId) && s.date >= from && s.date <= to);
  const wk = weekRange(today);
  return {
    attendedThisMonth: inMonth.filter((s) => s.status === 'attended' || s.status === 'makeup').length,
    missedThisMonth: inMonth.filter((s) => s.status === 'missed').length,
    makeupsPending: [...active].reduce((n, id) => n + outstandingMissed(state, id).length, 0),
    upcomingThisWeek: entriesInRange(state, today, wk.end).filter(
      (e) => e.status === 'scheduled' && active.has(e.activityId),
    ),
  };
}

/* ------------------------------------------------------------------ */
/* Session operations (pure)                                           */
/* ------------------------------------------------------------------ */

export interface SessionCheck {
  errors: string[];
  warnings: string[];
}

function unlinkOrphanMakeups(sessions: ClassSession[], now: string): ClassSession[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return sessions.map((s) => {
    if (s.status !== 'makeup' || !s.makeupForSessionId) return s;
    const t = byId.get(s.makeupForSessionId);
    if (t && t.status === 'missed' && t.activityId === s.activityId) return s;
    return { ...s, makeupForSessionId: null, updatedAt: now };
  });
}

function buildSessions(state: DataState, draft: SessionDraft, now: string): { sessions: ClassSession[]; id: string } {
  const existing = draft.id ? state.sessions.find((s) => s.id === draft.id) : undefined;
  const id = existing?.id ?? draft.id ?? newId('ses');
  const session: ClassSession = {
    id,
    activityId: draft.activityId,
    date: draft.date,
    startTime: draft.startTime,
    status: draft.status,
    packageId: null,
    makeupForSessionId: draft.status === 'makeup' ? draft.makeupForSessionId : null,
    notes: draft.notes.trim(),
    isSample: existing?.isSample,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  if (!session.isSample) delete session.isSample;
  const sessions = existing ? state.sessions.map((s) => (s.id === id ? session : s)) : [...state.sessions, session];
  return { sessions, id };
}

function applyUnchecked(state: DataState, draft: SessionDraft, now: string): { state: DataState; id: string } {
  const { sessions, id } = buildSessions(state, draft, now);
  return { state: reallocate({ ...state, sessions: unlinkOrphanMakeups(sessions, now) }), id };
}

export function checkSession(state: DataState, draft: SessionDraft, now = new Date().toISOString()): SessionCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const activity = state.activities.find((a) => a.id === draft.activityId);
  if (!activity) errors.push('Select an activity.');
  if (!isValidISO(draft.date)) errors.push('Enter a valid date.');
  if (!isValidTime(draft.startTime)) errors.push('Enter a valid start time.');
  if (!STATUSES.includes(draft.status)) errors.push('Select a status.');
  if (errors.length) return { errors, warnings };

  const dup = state.sessions.find(
    (s) => s.id !== draft.id && s.activityId === draft.activityId && s.date === draft.date && s.startTime === draft.startTime,
  );
  if (dup) {
    errors.push(`${activity!.name} already has a record on ${formatDate(draft.date)} at ${draft.startTime}. Edit that record instead.`);
  }

  if (draft.status === 'makeup') {
    const outstanding = outstandingMissed(state, draft.activityId, draft.id).filter((s) => s.id !== draft.id);
    if (draft.makeupForSessionId) {
      const target = state.sessions.find((s) => s.id === draft.makeupForSessionId);
      if (!target || target.activityId !== draft.activityId || target.status !== 'missed' || target.id === draft.id) {
        errors.push('The selected original class is not a missed class for this activity.');
      } else if (!outstanding.some((s) => s.id === target.id)) {
        errors.push('That missed class already has a make-up linked to it.');
      }
    } else if (outstanding.length === 0) {
      warnings.push('There is no outstanding missed class for this activity. This make-up will not reduce any pending make-ups.');
    } else {
      warnings.push('This make-up is not linked to a missed class, so pending make-ups will not be reduced.');
    }
  }
  if (errors.length) return { errors, warnings };

  // Simulate to detect missing / insufficient prepaid packages.
  const before = new Set(unallocatedSessions(state).map((s) => s.id));
  const sim = applyUnchecked(state, draft, now);
  const after = unallocatedSessions(sim.state);
  const mine = after.find((s) => s.id === sim.id);
  if (mine) {
    const pkgs = state.packages.filter((p) => p.activityId === draft.activityId);
    const why = pkgs.length === 0
      ? 'No prepaid package exists for this activity.'
      : 'No package is valid on this date (check package start/expiry dates) or all valid packages are used up.';
    warnings.push(`${why} This class will be recorded without a prepaid class — add a top-up or adjust a package.`);
  }
  const others = after.filter((s) => s.id !== sim.id && !before.has(s.id));
  if (others.length) {
    warnings.push(`${others.length} other class(es) would lose their prepaid package allocation.`);
  }
  return { errors, warnings };
}

export interface ApplyResult {
  state: DataState;
  id: string;
  warnings: string[];
}

export function applySession(state: DataState, draft: SessionDraft, now = new Date().toISOString()): ApplyResult {
  const { errors, warnings } = checkSession(state, draft, now);
  if (errors.length) throw new ValidationError(errors);
  const res = applyUnchecked(state, draft, now);
  return { state: res.state, id: res.id, warnings };
}

export function removeSession(state: DataState, id: string, now = new Date().toISOString()): DataState {
  const sessions = unlinkOrphanMakeups(state.sessions.filter((s) => s.id !== id), now);
  return reallocate({ ...state, sessions });
}

/* ------------------------------------------------------------------ */
/* Package operations (pure)                                           */
/* ------------------------------------------------------------------ */

export function checkPackage(state: DataState, d: PackageDraft): string[] {
  const errors: string[] = [];
  if (!state.activities.some((a) => a.id === d.activityId)) errors.push('Select an activity.');
  if (!isValidISO(d.paymentDate)) errors.push('Enter a valid payment date.');
  if (!isValidISO(d.startDate)) errors.push('Enter a valid package start date.');
  if (d.expiryDate !== null && !isValidISO(d.expiryDate)) errors.push('Enter a valid expiry date or leave it empty.');
  if (!Number.isInteger(d.classesPurchased) || d.classesPurchased < 1) errors.push('Number of classes must be a whole number of at least 1.');
  if (!Number.isFinite(d.amount) || d.amount < 0) errors.push('Amount must be zero or more.');
  if (!errors.length && d.expiryDate !== null && d.expiryDate < d.startDate) errors.push('Expiry date cannot be before the start date.');
  return errors;
}

/** Add a new package (every payment = one package) or edit an existing one. Never touches other packages. */
export function applyPackage(
  state: DataState,
  d: PackageDraft,
  now = new Date().toISOString(),
): { state: DataState; id: string; warnings: string[] } {
  const errors = checkPackage(state, d);
  if (errors.length) throw new ValidationError(errors);
  const existing = d.id ? state.packages.find((p) => p.id === d.id) : undefined;
  const id = existing?.id ?? d.id ?? newId('pkg');
  const pkg: Package = {
    id,
    activityId: d.activityId,
    paymentDate: d.paymentDate,
    amount: d.amount,
    classesPurchased: d.classesPurchased,
    startDate: d.startDate,
    expiryDate: d.expiryDate,
    notes: d.notes.trim(),
    isSample: existing?.isSample,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  if (!pkg.isSample) delete pkg.isSample;
  const packages = existing ? state.packages.map((p) => (p.id === id ? pkg : p)) : [...state.packages, pkg];
  const before = new Set(unallocatedSessions(state).map((s) => s.id));
  const next = reallocate({ ...state, packages });
  const newly = unallocatedSessions(next).filter((s) => !before.has(s.id));
  const warnings = newly.length ? [`${newly.length} recorded class(es) no longer have a prepaid package after this change.`] : [];
  return { state: next, id, warnings };
}

export function removePackage(state: DataState, id: string): DataState {
  const used = state.sessions.filter((s) => s.packageId === id && isRegularConsuming(s.status)).length;
  if (used > 0) {
    throw new ValidationError([`This package has ${used} class(es) allocated and cannot be deleted. Historical packages are kept.`]);
  }
  return reallocate({ ...state, packages: state.packages.filter((p) => p.id !== id) });
}

/* ------------------------------------------------------------------ */
/* Activity operations (pure)                                          */
/* ------------------------------------------------------------------ */

export function applyActivity(state: DataState, a: Activity, now = new Date().toISOString()): DataState {
  const errors: string[] = [];
  if (!a.name.trim()) errors.push('Activity name is required.');
  if (!isValidTime(a.startTime) || !isValidTime(a.endTime)) errors.push('Enter valid start and end times.');
  else if (a.endTime <= a.startTime) errors.push('End time must be after start time.');
  if (!isValidISO(a.scheduleStart)) errors.push('Enter a valid schedule start date.');
  if (!(a.dayOfWeek >= 0 && a.dayOfWeek <= 6)) errors.push('Select a day of the week.');
  if (errors.length) throw new ValidationError(errors);
  const exists = state.activities.some((x) => x.id === a.id);
  const next = { ...a, name: a.name.trim(), venue: a.venue.trim(), updatedAt: now };
  return {
    ...state,
    activities: exists ? state.activities.map((x) => (x.id === a.id ? next : x)) : [...state.activities, next],
  };
}

