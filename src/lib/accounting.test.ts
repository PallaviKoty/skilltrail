import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ValidationError,
  activityBalance,
  applyPackage,
  applySession,
  checkSession,
  emptyState,
  removeSession,
  removePackage,
  outstandingMissed,
  entriesInRange,
} from './accounting';
import { defaultActivities } from './defaults';
import { attendanceCsv, exportBackupJson, parseBackup, paymentsCsv } from './backup';
import { deleteDatabase, loadAll, persistDiff, replaceAll } from './db';
import { addSampleData, hasSampleData, removeSampleData } from './sample';
import type { DataState, SessionStatus } from './types';

const TODAY = '2026-10-21';
const DANCE = 'act-dance';

function base(): DataState {
  return { ...emptyState(), activities: defaultActivities('2026-10-01') };
}
function pay(st: DataState, n: number, opts: { start?: string; expiry?: string | null; paid?: string; amount?: number } = {}) {
  return applyPackage(st, {
    activityId: DANCE,
    paymentDate: opts.paid ?? '2026-09-01',
    amount: opts.amount ?? 10 * n,
    classesPurchased: n,
    startDate: opts.start ?? '2026-09-01',
    expiryDate: opts.expiry ?? null,
    notes: '',
  }).state;
}
function rec(st: DataState, date: string, status: SessionStatus, extra: { id?: string; link?: string | null; time?: string } = {}) {
  return applySession(st, {
    id: extra.id,
    activityId: DANCE,
    date,
    startTime: extra.time ?? '17:00',
    status,
    makeupForSessionId: extra.link ?? null,
    notes: '',
  });
}
const bal = (st: DataState, today = TODAY) => activityBalance(st, DANCE, today);

describe('attendance rules', () => {
  it('1. attended consumes one prepaid class', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-07', 'attended').state;
    const b = bal(st);
    expect([b.purchased, b.consumed, b.remaining]).toEqual([4, 1, 3]);
    expect(st.sessions[0].packageId).toBe(st.packages[0].id);
  });

  it('2. missed consumes one class and creates one make-up owed', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-07', 'missed').state;
    const b = bal(st);
    expect(b.consumed).toBe(1);
    expect(b.makeupsPending).toBe(1);
  });

  it('3. make-up consumes zero prepaid classes and reduces pending make-ups', () => {
    let st = pay(base(), 4);
    const missed = rec(st, '2026-10-07', 'missed');
    st = missed.state;
    st = rec(st, '2026-10-14', 'makeup', { link: missed.id }).state;
    const b = bal(st);
    expect(b.consumed).toBe(1);
    expect(b.remaining).toBe(3);
    expect(b.makeupsPending).toBe(0);
    const mk = st.sessions.find((s) => s.status === 'makeup')!;
    expect(mk.packageId).toBeNull();
    expect(mk.makeupForSessionId).toBe(missed.id);
  });

  it('3b. make-up without outstanding missed class warns; linking an already-linked miss errors', () => {
    let st = pay(base(), 4);
    const chk = checkSession(st, { activityId: DANCE, date: '2026-10-14', startTime: '17:00', status: 'makeup', makeupForSessionId: null, notes: '' });
    expect(chk.warnings.join(' ')).toMatch(/no outstanding missed/i);
    const missed = rec(st, '2026-10-07', 'missed');
    st = rec(missed.state, '2026-10-14', 'makeup', { link: missed.id }).state;
    expect(() => rec(st, '2026-10-15', 'makeup', { link: missed.id })).toThrow(ValidationError);
  });

  it('4. cancelled and holiday consume zero classes', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-07', 'cancelled').state;
    st = rec(st, '2026-10-14', 'holiday').state;
    const b = bal(st);
    expect([b.consumed, b.remaining, b.makeupsPending]).toEqual([0, 4, 0]);
  });

  it('5. future scheduled classes consume zero classes', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-28', 'scheduled').state;
    const b = bal(st);
    expect([b.consumed, b.remaining]).toEqual([0, 4]);
  });
});

describe('top-ups', () => {
  it('6. multiple top-ups accumulate (4 â†’ +8 â†’ +4)', () => {
    let st = pay(base(), 4);
    for (const d of ['2026-09-02', '2026-09-09', '2026-09-16']) st = rec(st, d, 'attended').state;
    let b = bal(st);
    expect([b.purchased, b.consumed, b.remaining]).toEqual([4, 3, 1]);
    st = pay(st, 8, { paid: '2026-09-20' });
    b = bal(st);
    expect([b.purchased, b.consumed, b.remaining]).toEqual([12, 3, 9]);
    st = pay(st, 4, { paid: '2026-10-01' });
    b = bal(st);
    expect([b.purchased, b.consumed, b.remaining]).toEqual([16, 3, 13]);
    expect(st.packages).toHaveLength(3);
  });

  it('7. top-ups preserve attendance records and outstanding make-ups', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-07', 'missed').state;
    st = rec(st, '2026-10-14', 'attended').state;
    const before = JSON.stringify(st.sessions);
    st = pay(st, 8, { paid: '2026-10-15' });
    expect(JSON.stringify(st.sessions)).toBe(before);
    expect(bal(st).makeupsPending).toBe(1);
    expect(outstandingMissed(st, DANCE)).toHaveLength(1);
  });
});

describe('FIFO and package dates', () => {
  it('8. FIFO consumes the oldest eligible package first', () => {
    let st = pay(base(), 2, { start: '2026-09-01', paid: '2026-09-01' });
    st = pay(st, 3, { start: '2026-09-10', paid: '2026-09-10' });
    const [p1, p2] = st.packages;
    for (const d of ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']) st = rec(st, d, 'attended').state;
    const alloc = st.sessions.sort((a, b) => (a.date < b.date ? -1 : 1)).map((s) => s.packageId);
    expect(alloc).toEqual([p1.id, p1.id, p2.id, p2.id]);
  });

  it('9. package start and expiry dates are respected', () => {
    let st = pay(base(), 2, { start: '2026-09-01', expiry: '2026-09-30' });
    st = pay(st, 2, { start: '2026-10-10', paid: '2026-10-01' });
    const [p1, p2] = st.packages;
    st = rec(st, '2026-09-30', 'attended').state; // last valid day of p1
    st = rec(st, '2026-10-05', 'attended').state; // before p2 starts, after p1 expiry â†’ no package
    st = rec(st, '2026-10-12', 'attended').state; // p2
    const by = (d: string) => st.sessions.find((s) => s.date === d)!.packageId;
    expect(by('2026-09-30')).toBe(p1.id);
    expect(by('2026-10-05')).toBeNull();
    expect(by('2026-10-12')).toBe(p2.id);
  });

  it('10. expired unused classes are reported separately from usable', () => {
    let st = pay(base(), 5, { start: '2026-08-01', expiry: '2026-09-30' });
    st = pay(st, 4, { start: '2026-10-01', paid: '2026-10-01' });
    st = rec(st, '2026-09-15', 'attended').state;
    st = rec(st, '2026-10-07', 'attended').state;
    const b = bal(st);
    expect(b.expiredUnused).toBe(4); // 5 - 1 used
    expect(b.usableRemaining).toBe(3); // 4 - 1 used
    expect(b.remaining).toBe(7); // 9 purchased - 2 consumed
  });

  it('a package that has not started is not usable yet', () => {
    const st = pay(base(), 4, { start: '2026-11-01' });
    const b = bal(st);
    expect([b.usableRemaining, b.notStartedUnused]).toEqual([0, 4]);
  });
});

describe('edit / delete / validation', () => {
  it('11. editing and deleting attendance recalculates balances and make-ups', () => {
    let st = pay(base(), 4);
    const m = rec(st, '2026-10-07', 'missed');
    st = m.state;
    const mk = rec(st, '2026-10-14', 'makeup', { link: m.id });
    st = mk.state;
    expect(bal(st)).toMatchObject({ consumed: 1, makeupsPending: 0 });

    // edit the missed class to attended â†’ make-up link must be released, nothing owed
    st = rec(st, '2026-10-07', 'attended', { id: m.id }).state;
    expect(bal(st)).toMatchObject({ consumed: 1, makeupsPending: 0 });
    expect(st.sessions.find((s) => s.id === mk.id)!.makeupForSessionId).toBeNull();

    // back to missed â†’ one make-up owed (make-up not auto re-linked)
    st = rec(st, '2026-10-07', 'missed', { id: m.id }).state;
    expect(bal(st).makeupsPending).toBe(1);

    // delete the make-up, then the missed class
    st = removeSession(st, mk.id);
    expect(bal(st)).toMatchObject({ consumed: 1, makeupsPending: 1 });
    st = removeSession(st, m.id);
    expect(bal(st)).toMatchObject({ consumed: 0, remaining: 4, makeupsPending: 0 });
  });

  it('11b. deleting a class re-allocates later classes FIFO', () => {
    let st = pay(base(), 1, { paid: '2026-09-01' });
    st = pay(st, 1, { paid: '2026-09-02' });
    const a = rec(st, '2026-10-01', 'attended');
    const b = rec(a.state, '2026-10-02', 'attended');
    st = removeSession(b.state, a.id);
    expect(st.sessions[0].packageId).toBe(st.packages[0].id);
  });

  it('12. duplicate attendance for same activity/date/time is prevented', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-07', 'attended').state;
    expect(() => rec(st, '2026-10-07', 'missed')).toThrow(/already has a record/);
    // different time is fine
    expect(() => rec(st, '2026-10-07', 'attended', { time: '18:30' })).not.toThrow();
  });

  it('13. insufficient prepaid balance and missing package produce a warning', () => {
    const none = rec(base(), '2026-10-07', 'attended');
    expect(none.warnings.join(' ')).toMatch(/no prepaid package/i);
    let st = pay(base(), 1);
    st = rec(st, '2026-10-07', 'attended').state;
    const second = rec(st, '2026-10-14', 'missed');
    expect(second.warnings.length).toBeGreaterThan(0);
    expect(second.state.sessions.find((s) => s.date === '2026-10-14')!.packageId).toBeNull();
    // still counted as consumed â†’ negative remaining
    expect(bal(second.state).remaining).toBe(-1);
  });

  it('a package with allocated classes cannot be deleted; unused can', () => {
    let st = pay(base(), 2);
    st = rec(st, '2026-10-07', 'attended').state;
    expect(() => removePackage(st, st.packages[0].id)).toThrow(ValidationError);
    const st2 = pay(base(), 2);
    expect(removePackage(st2, st2.packages[0].id).packages).toHaveLength(0);
  });

  it('validates package input', () => {
    expect(() => applyPackage(base(), { activityId: DANCE, paymentDate: '2026-09-01', amount: 1, classesPurchased: 0, startDate: '2026-09-01', expiryDate: null, notes: '' })).toThrow(ValidationError);
    expect(() => applyPackage(base(), { activityId: DANCE, paymentDate: '2026-09-01', amount: 1, classesPurchased: 2, startDate: '2026-09-10', expiryDate: '2026-09-01', notes: '' })).toThrow(ValidationError);
  });
});

describe('backup / restore and storage', () => {
  beforeEach(async () => {
    await deleteDatabase();
  });

  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : 1));
  const norm = (s: DataState): DataState => ({ activities: byId(s.activities), packages: byId(s.packages), sessions: byId(s.sessions) });

  function populated(): DataState {
    let st = pay(base(), 4);
    st = pay(st, 8, { paid: '2026-09-20' });
    const m = rec(st, '2026-10-07', 'missed');
    st = rec(m.state, '2026-10-14', 'makeup', { link: m.id }).state;
    st = rec(st, '2026-10-21', 'attended').state;
    return st;
  }

  it('14. JSON export/import preserves all data and relationships', () => {
    const st = populated();
    const parsed = parseBackup(exportBackupJson(st));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state).toEqual(st);
      expect(activityBalance(parsed.state, DANCE, TODAY)).toEqual(activityBalance(st, DANCE, TODAY));
    }
  });

  it('rejects invalid backups', () => {
    expect(parseBackup('nope').ok).toBe(false);
    expect(parseBackup('{"format":"x"}').ok).toBe(false);
    const st = populated();
    const broken = JSON.parse(exportBackupJson(st));
    broken.sessions[0].packageId = 'missing';
    expect(parseBackup(JSON.stringify(broken)).ok).toBe(false);
  });

  it('persists to IndexedDB and reloads identically (diff + replaceAll)', async () => {
    const first = await loadAll(); // seeds defaults
    expect(first.activities).toHaveLength(4);
    const st = populated();
    await replaceAll(st);
    expect(norm(await loadAll())).toEqual(norm(st));

    const next = rec(st, '2026-10-28', 'holiday').state;
    await persistDiff(st, next);
    expect((await loadAll()).sessions).toHaveLength(next.sessions.length);
    const removed = removeSession(next, next.sessions[0].id);
    await persistDiff(next, removed);
    expect(norm(await loadAll())).toEqual(norm(removed));
  });

  it('CSV exports include rows', () => {
    const st = populated();
    expect(attendanceCsv(st).split('\r\n').length).toBeGreaterThan(4);
    expect(paymentsCsv(st)).toContain('Dance');
  });

  it('sample data can be added and removed without touching real records', () => {
    let st = pay(base(), 4);
    st = rec(st, '2026-10-07', 'attended').state;
    const real = JSON.stringify({ p: st.packages, s: st.sessions });
    const withSample = addSampleData(st, TODAY);
    expect(hasSampleData(withSample)).toBe(true);
    expect(withSample.packages.length).toBeGreaterThan(st.packages.length);
    const cleaned = removeSampleData(withSample);
    expect(hasSampleData(cleaned)).toBe(false);
    expect(cleaned.packages.map((p) => p.id)).toEqual(st.packages.map((p) => p.id));
    expect(cleaned.sessions.map((s) => s.id)).toEqual(st.sessions.map((s) => s.id));
    expect(JSON.stringify({ p: cleaned.packages, s: cleaned.sessions })).toBe(real);
  });
});


describe('calendar generation follows prepaid classes', () => {
  it('shows no scheduled classes without a package, and only as many as were purchased', () => {
    let st = base();
    expect(entriesInRange(st, '2026-01-01', '2027-12-31', DANCE)).toHaveLength(0);
    st = pay(st, 3, { start: '2026-10-01' }); // Wednesdays: Oct 7, 14, 21
    let es = entriesInRange(st, '2026-01-01', '2027-12-31', DANCE);
    expect(es.map((e) => e.date)).toEqual(['2026-10-07', '2026-10-14', '2026-10-21']);
    // a cancelled class does not use a prepaid class, so the schedule extends by one week
    st = rec(st, '2026-10-07', 'cancelled').state;
    es = entriesInRange(st, '2026-01-01', '2027-12-31', DANCE).filter((e) => e.status === 'scheduled');
    expect(es.map((e) => e.date)).toEqual(['2026-10-14', '2026-10-21', '2026-10-28']);
    // an attended class uses one: remaining slots stay at 3 total
    st = rec(st, '2026-10-14', 'attended').state;
    es = entriesInRange(st, '2026-01-01', '2027-12-31', DANCE).filter((e) => e.status === 'scheduled');
    expect(es.map((e) => e.date)).toEqual(['2026-10-21', '2026-10-28']);
    // top-up adds more
    st = pay(st, 2, { start: '2026-10-01', paid: '2026-10-02' });
    es = entriesInRange(st, '2026-01-01', '2027-12-31', DANCE).filter((e) => e.status === 'scheduled');
    expect(es).toHaveLength(4);
  });
});
