import type { ClassSession, DataState, Package, SessionStatus } from './types';
import { addDays, dayOfWeek } from './dates';
import { applyPackage, reallocate, newId } from './accounting';

/**
 * Sample data. Everything generated here has isSample = true so it can be removed
 * without touching real records. Dates are relative to "today".
 */
export const isSampleRecord = (x: { isSample?: boolean }) => x.isSample === true;

export function hasSampleData(state: DataState): boolean {
  return state.packages.some(isSampleRecord) || state.sessions.some(isSampleRecord);
}

export function removeSampleData(state: DataState): DataState {
  return reallocate({
    ...state,
    packages: state.packages.filter((p) => !p.isSample),
    sessions: state.sessions.filter((s) => !s.isSample).map((s) => {
      // real make-ups that pointed at a removed sample miss become unlinked
      if (s.makeupForSessionId && state.sessions.find((t) => t.id === s.makeupForSessionId)?.isSample) {
        return { ...s, makeupForSessionId: null };
      }
      return s;
    }),
  });
}

const PATTERN: SessionStatus[] = ['attended', 'attended', 'missed', 'attended', 'cancelled', 'attended', 'missed', 'attended'];

export function addSampleData(state: DataState, today: string): DataState {
  let st = removeSampleData(state);
  const now = new Date().toISOString();
  const nowStamp = (i: number) => new Date(Date.parse(now) + i).toISOString();

  for (const a of st.activities.filter((x) => ['Dance', 'Music', 'Taekwondo', 'Swimming'].includes(x.name))) {
    const aid = a.id;
    const pkg = (paymentOffset: number, amount: number, n: number, startOffset: number, expiryOffset: number | null, notes: string) => {
      const res = applyPackage(st, {
        activityId: aid,
        paymentDate: addDays(today, paymentOffset),
        amount,
        classesPurchased: n,
        startDate: addDays(today, startOffset),
        expiryDate: expiryOffset === null ? null : addDays(today, expiryOffset),
        notes: `[SAMPLE] ${notes}`,
      });
      st = {
        ...res.state,
        packages: res.state.packages.map((p) => (p.id === res.id ? ({ ...p, isSample: true } as Package) : p)),
      };
    };
    // Expired package (4 classes, 2 will be used before it expires), then a package, then top-ups.
    pkg(-100, 80, 4, -100, -52, 'Term package (expired)');
    pkg(-60, 80, 4, -60, null, 'Package of 4');
    pkg(-25, 150, 8, -25, null, 'Top-up of 8');
    pkg(-5, 80, 4, -5, null, 'Top-up of 4');

    // 8 most recent weekly occurrences up to today (inclusive of today if it matches)
    const dates: string[] = [];
    let d = today;
    while (dates.length < 8) {
      if (dayOfWeek(d) === a.dayOfWeek && d >= addDays(today, -80)) dates.push(d);
      d = addDays(d, -1);
      if (d < addDays(today, -80)) break;
    }
    dates.reverse();
    // Leave "today" unrecorded so Quick Attendance has something to show.
    const past = dates.filter((x) => x < today);
    const sessions: ClassSession[] = [];
    past.forEach((date, i) => {
      sessions.push({
        id: newId('sample-ses'),
        activityId: aid,
        date,
        startTime: a.startTime,
        status: PATTERN[i % PATTERN.length],
        packageId: null,
        makeupForSessionId: null,
        notes: '[SAMPLE]',
        isSample: true,
        createdAt: nowStamp(sessions.length),
        updatedAt: nowStamp(sessions.length),
      });
    });
    // One make-up for the first missed class (2 days later, if that is in the past), the other stays pending.
    const firstMissed = sessions.find((s) => s.status === 'missed');
    if (firstMissed && addDays(firstMissed.date, 2) <= today) {
      sessions.push({
        id: newId('sample-ses'),
        activityId: aid,
        date: addDays(firstMissed.date, 2),
        startTime: a.startTime,
        status: 'makeup',
        packageId: null,
        makeupForSessionId: firstMissed.id,
        notes: '[SAMPLE] Make-up class',
        isSample: true,
        createdAt: nowStamp(99),
        updatedAt: nowStamp(99),
      });
    }
    st = reallocate({ ...st, sessions: [...st.sessions, ...sessions] });
  }
  return st;
}

