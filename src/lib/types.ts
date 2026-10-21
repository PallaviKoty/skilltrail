export type SessionStatus = 'scheduled' | 'attended' | 'missed' | 'cancelled' | 'makeup' | 'holiday';

/** 0 = Sunday ... 6 = Saturday (same as JS Date.getDay()). */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface Activity {
  id: string;
  name: string;
  dayOfWeek: DayOfWeek;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  venue: string;
  color: string; // hex
  active: boolean;
  /** First date (YYYY-MM-DD) from which weekly occurrences are generated. */
  scheduleStart: string;
  createdAt: string;
  updatedAt: string;
}

/** A prepaid package. Every payment creates exactly one package. */
export interface Package {
  id: string;
  activityId: string;
  paymentDate: string; // YYYY-MM-DD
  amount: number;
  classesPurchased: number;
  startDate: string; // YYYY-MM-DD
  expiryDate: string | null; // YYYY-MM-DD (inclusive) or null
  notes: string;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClassSession {
  id: string;
  activityId: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  status: SessionStatus;
  /** Package this regular class was allocated to (FIFO). Always null for non-regular sessions. */
  packageId: string | null;
  /** For status 'makeup': the missed session this make-up is for. */
  makeupForSessionId: string | null;
  notes: string;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DataState {
  activities: Activity[];
  packages: Package[];
  sessions: ClassSession[];
}

export interface SessionDraft {
  id?: string;
  activityId: string;
  date: string;
  startTime: string;
  status: SessionStatus;
  makeupForSessionId: string | null;
  notes: string;
}

export interface PackageDraft {
  id?: string;
  activityId: string;
  paymentDate: string;
  amount: number;
  classesPurchased: number;
  startDate: string;
  expiryDate: string | null;
  notes: string;
}

export interface ActivityBalance {
  activityId: string;
  purchased: number;
  consumed: number; // regular attended + regular missed
  remaining: number; // purchased - consumed
  usableRemaining: number; // unexpired, already-started packages with free classes
  expiredUnused: number; // free classes in expired packages
  notStartedUnused: number; // free classes in packages not yet started
  attended: number;
  missed: number;
  makeupsAttended: number;
  cancelled: number;
  holidays: number;
  makeupsPending: number;
  unallocated: number; // regular classes without an eligible package
  attendancePct: number | null;
}

export const STATUS_META: Record<SessionStatus, { icon: string; label: string }> = {
  attended: { icon: '✓', label: 'Attended' },
  missed: { icon: '✕', label: 'Missed' },
  makeup: { icon: '★', label: 'Make-up' },
  cancelled: { icon: '↻', label: 'Cancelled' },
  holiday: { icon: '—', label: 'Holiday' },
  scheduled: { icon: '⏳', label: 'Scheduled' },
};

export const isRegularConsuming = (s: SessionStatus) => s === 'attended' || s === 'missed';

