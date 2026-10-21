import type { Activity, ClassSession, DataState, Package, SessionStatus } from './types';
import { STATUS_META } from './types';
import { isValidISO, isValidTime } from './dates';

export const BACKUP_FORMAT = 'kids-class-tracker-backup';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  activities: Activity[];
  packages: Package[];
  sessions: ClassSession[];
  /** Informational: explicit class -> package allocations. */
  allocations: { sessionId: string; packageId: string | null }[];
  /** Informational: explicit make-up -> missed class links. */
  makeupLinks: { makeupSessionId: string; missedSessionId: string }[];
}

export function exportBackup(state: DataState, now = new Date().toISOString()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    activities: state.activities,
    packages: state.packages,
    sessions: state.sessions,
    allocations: state.sessions
      .filter((s) => s.packageId)
      .map((s) => ({ sessionId: s.id, packageId: s.packageId })),
    makeupLinks: state.sessions
      .filter((s) => s.status === 'makeup' && s.makeupForSessionId)
      .map((s) => ({ makeupSessionId: s.id, missedSessionId: s.makeupForSessionId as string })),
  };
}

export function exportBackupJson(state: DataState): string {
  return JSON.stringify(exportBackup(state), null, 2);
}

const STATUSES = Object.keys(STATUS_META);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

export type ParseResult = { ok: true; state: DataState } | { ok: false; errors: string[] };

/** Parse and strictly validate a backup (structure + referential integrity). */
export function parseBackup(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['The file is not valid JSON.'] };
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) return { ok: false, errors: ['This is not a Class Tracker backup file.'] };
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) {
    return { ok: false, errors: ['Backup was created by a newer version of the app.'] };
  }
  const errors: string[] = [];
  const { activities, packages, sessions } = raw;
  if (!Array.isArray(activities) || !Array.isArray(packages) || !Array.isArray(sessions)) {
    return { ok: false, errors: ['Backup is missing activities, packages or sessions.'] };
  }
  const ids = new Set<string>();
  const dupCheck = (kind: string, id: string) => {
    if (ids.has(`${kind}:${id}`)) errors.push(`Duplicate ${kind} id: ${id}`);
    ids.add(`${kind}:${id}`);
  };

  activities.forEach((a, i) => {
    if (!isObj(a) || !isStr(a.id) || !isStr(a.name) || !isValidTime(a.startTime) || !isValidTime(a.endTime) ||
      typeof a.dayOfWeek !== 'number' || a.dayOfWeek < 0 || a.dayOfWeek > 6 || !isStr(a.color) ||
      typeof a.active !== 'boolean' || !isValidISO(a.scheduleStart)) {
      errors.push(`Activity #${i + 1} is invalid.`);
    } else dupCheck('activity', a.id);
  });
  packages.forEach((p, i) => {
    if (!isObj(p) || !isStr(p.id) || !isStr(p.activityId) || !isValidISO(p.paymentDate) || !isValidISO(p.startDate) ||
      typeof p.amount !== 'number' || !Number.isFinite(p.amount) ||
      typeof p.classesPurchased !== 'number' || !Number.isInteger(p.classesPurchased) || p.classesPurchased < 1 ||
      !(p.expiryDate === null || isValidISO(p.expiryDate))) {
      errors.push(`Package #${i + 1} is invalid.`);
    } else dupCheck('package', p.id);
  });
  sessions.forEach((s, i) => {
    if (!isObj(s) || !isStr(s.id) || !isStr(s.activityId) || !isValidISO(s.date) || !isValidTime(s.startTime) ||
      !STATUSES.includes(s.status as string) ||
      !(s.packageId === null || isStr(s.packageId)) || !(s.makeupForSessionId === null || isStr(s.makeupForSessionId))) {
      errors.push(`Class record #${i + 1} is invalid.`);
    } else dupCheck('session', s.id);
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 8) };

  const acts = activities as Activity[];
  const pkgs = packages as Package[];
  const ses = sessions as ClassSession[];
  const actIds = new Set(acts.map((a) => a.id));
  const pkgById = new Map(pkgs.map((p) => [p.id, p]));
  const sesById = new Map(ses.map((s) => [s.id, s]));
  for (const p of pkgs) if (!actIds.has(p.activityId)) errors.push(`Package ${p.id} refers to an unknown activity.`);
  for (const s of ses) {
    if (!actIds.has(s.activityId)) errors.push(`Class ${s.id} refers to an unknown activity.`);
    if (s.packageId && pkgById.get(s.packageId)?.activityId !== s.activityId) errors.push(`Class ${s.id} refers to an unknown package.`);
    if (s.makeupForSessionId && !sesById.has(s.makeupForSessionId)) errors.push(`Make-up ${s.id} refers to an unknown missed class.`);
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 8) };

  const now = new Date().toISOString();
  const fill = <T extends { createdAt?: string; updatedAt?: string; notes?: string; venue?: string }>(x: T): T => ({
    ...x,
    createdAt: x.createdAt ?? now,
    updatedAt: x.updatedAt ?? now,
  });
  return {
    ok: true,
    state: {
      activities: acts.map((a) => fill({ ...a, venue: a.venue ?? '' })),
      packages: pkgs.map((p) => fill({ ...p, notes: p.notes ?? '' })),
      sessions: ses.map((s) => fill({ ...s, notes: s.notes ?? '' })),
    },
  };
}

/* ----------------------------- CSV ----------------------------- */

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export function attendanceCsv(state: DataState): string {
  const act = new Map(state.activities.map((a) => [a.id, a]));
  const ses = new Map(state.sessions.map((s) => [s.id, s]));
  const rows: unknown[][] = [
    ['Date', 'Activity', 'Start time', 'Status', 'Package ID', 'Package payment date', 'Make-up for (date)', 'Notes'],
  ];
  const sorted = [...state.sessions].sort((a, b) => (a.date + a.startTime < b.date + b.startTime ? -1 : 1));
  for (const s of sorted) {
    const pkg = s.packageId ? state.packages.find((p) => p.id === s.packageId) : undefined;
    const target = s.makeupForSessionId ? ses.get(s.makeupForSessionId) : undefined;
    rows.push([
      s.date,
      act.get(s.activityId)?.name ?? s.activityId,
      s.startTime,
      STATUS_META[s.status as SessionStatus].label,
      s.packageId ?? '',
      pkg?.paymentDate ?? '',
      target?.date ?? '',
      s.notes,
    ]);
  }
  return csv(rows);
}

export function paymentsCsv(state: DataState): string {
  const act = new Map(state.activities.map((a) => [a.id, a]));
  const rows: unknown[][] = [
    ['Payment date', 'Activity', 'Amount', 'Classes purchased', 'Classes used', 'Classes left', 'Start date', 'Expiry date', 'Notes', 'Package ID'],
  ];
  const sorted = [...state.packages].sort((a, b) => (a.paymentDate < b.paymentDate ? -1 : 1));
  for (const p of sorted) {
    const used = state.sessions.filter((s) => s.packageId === p.id).length;
    rows.push([
      p.paymentDate, act.get(p.activityId)?.name ?? p.activityId, p.amount.toFixed(2),
      p.classesPurchased, used, p.classesPurchased - used, p.startDate, p.expiryDate ?? '', p.notes, p.id,
    ]);
  }
  return csv(rows);
}

/** Trigger a browser download. */
export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


/* ------------------- backup reminders / sharing ------------------- */
const LAST_BACKUP_KEY = 'kct-last-backup';
export function markBackup(): void {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch { /* ignore */ }
}
export function lastBackupAt(): string | null {
  try { return localStorage.getItem(LAST_BACKUP_KEY); } catch { return null; }
}
export function backupAgeDays(): number | null {
  const v = lastBackupAt();
  return v ? Math.floor((Date.now() - Date.parse(v)) / 86_400_000) : null;
}
/** Use the phone's share sheet (Files, Drive, WhatsApp, email...) when available. Returns false if unsupported. */
export async function shareBackup(state: DataState, filename: string): Promise<boolean> {
  const file = new File([exportBackupJson(state)], filename, { type: 'application/json' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) return false;
  try {
    await nav.share({ files: [file], title: 'Class Tracker backup' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return true; // user cancelled
    throw e;
  }
  return true;
}
