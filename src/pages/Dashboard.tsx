import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { activityBalance, entriesInRange, nextClass, overallStats, checkSession, ValidationError } from '../lib/accounting';
import { addDays, formatDate, formatTime } from '../lib/dates';
import { Card, PageTitle, Stat, btn } from '../components/ui';
import SessionModal, { type SessionTarget } from '../components/SessionModal';
import { hasSampleData } from '../lib/sample';
import { PackageFormModal } from '../components/Packages';
import { backupAgeDays } from '../lib/backup';

export default function Dashboard() {
  const { state, today, saveSession, toast, loadSample } = useStore();
  const [target, setTarget] = useState<SessionTarget | null>(null);
  const [pay, setPay] = useState(false);
  const stats = overallStats(state, today);
  const active = state.activities.filter((a) => a.active);
  const act = (id: string) => state.activities.find((a) => a.id === id)!;

  // Quick attendance: today's unrecorded classes + unrecorded ones from the last 7 days
  const pending = entriesInRange(state, addDays(today, -7), today).filter((e) => e.session === null && e.status === 'scheduled' && act(e.activityId).active);
  const todays = pending.filter((e) => e.date === today);
  const earlier = pending.filter((e) => e.date < today).reverse();

  const quick = async (e: (typeof pending)[number], status: 'attended' | 'missed') => {
    const draft = { activityId: e.activityId, date: e.date, startTime: e.startTime, status, makeupForSessionId: null, notes: '' };
    const check = checkSession(state, draft);
    if (check.warnings.length && !window.confirm(`${check.warnings.join('\n\n')}\n\nSave anyway?`)) return;
    try {
      await saveSession(draft);
      toast(`${act(e.activityId).name}: ${status === 'attended' ? 'attended ✓' : 'missed ✕'}`);
    } catch (err) {
      toast(err instanceof ValidationError ? err.errors.join(' ') : `Could not save: ${(err as Error).message}`, 'error');
    }
  };

  const row = (e: (typeof pending)[number]) => (
    <li key={e.key} className="flex flex-wrap items-center gap-2 py-3">
      <span className="size-3 shrink-0 rounded-full" style={{ background: act(e.activityId).color }} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{act(e.activityId).name}</div>
        <div className="text-xs text-slate-500">
          {e.date === today ? 'Today' : formatDate(e.date)} · {formatTime(e.startTime)}
        </div>
      </div>
      <button className="min-h-12 rounded-xl bg-emerald-600 px-4 font-semibold text-white active:bg-emerald-800" onClick={() => quick(e, 'attended')}>
        ✓ Attended
      </button>
      <button className="min-h-12 rounded-xl bg-red-600 px-4 font-semibold text-white active:bg-red-800" onClick={() => quick(e, 'missed')}>
        ✕ Missed
      </button>
      <button
        className="min-h-12 rounded-xl border border-slate-300 px-3 font-semibold"
        aria-label="More options"
        onClick={() => setTarget({ activityId: e.activityId, date: e.date, startTime: e.startTime })}
      >
        ⋯
      </button>
    </li>
  );

  return (
    <div className="space-y-5">
      <PageTitle action={<button className={btn.primary} onClick={() => setPay(true)}>＋ Payment</button>}>Dashboard</PageTitle>

      {state.packages.length === 0 && state.sessions.length === 0 && !hasSampleData(state) && (
        <Card className="border-indigo-200 bg-indigo-50">
          <p className="font-semibold">Welcome! Start by adding a payment for an activity.</p>
          <p className="mt-1 text-sm text-slate-600">Or explore the app with clearly-labelled sample data (removable any time from Settings).</p>
          <div className="mt-3 flex gap-2">
            <button className={btn.primary} onClick={() => setPay(true)}>Add payment</button>
            <button className={btn.secondary} onClick={() => loadSample().then(() => toast('Sample data loaded'))}>Load sample data</button>
          </div>
        </Card>
      )}
      {(state.packages.length > 0 || state.sessions.length > 0) && (backupAgeDays() === null || backupAgeDays()! > 14) && (
        <Card className="border-amber-300 bg-amber-50 text-sm">
          💾 {backupAgeDays() === null ? 'You have not backed up this data yet.' : 'Your last backup is over 2 weeks old.'} <Link className="font-semibold underline" to="/settings">Back up now</Link>
        </Card>
      )}
      {hasSampleData(state) && (
        <Card className="border-fuchsia-200 bg-fuchsia-50 text-sm">
          Sample data is loaded (marked SAMPLE). Remove it in <Link className="font-semibold underline" to="/settings">Settings</Link> – real records are not affected.
        </Card>
      )}

      <section aria-label="Overall statistics" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><Stat label="Attended this month" value={stats.attendedThisMonth} tone="good" /></Card>
        <Card><Stat label="Missed this month" value={stats.missedThisMonth} tone={stats.missedThisMonth ? 'bad' : undefined} /></Card>
        <Card><Stat label="Make-ups pending" value={stats.makeupsPending} tone={stats.makeupsPending ? 'warn' : undefined} /></Card>
        <Card><Stat label="Upcoming this week" value={stats.upcomingThisWeek.length} /></Card>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">Quick attendance</h2>
        <Card>
          {todays.length === 0 && earlier.length === 0 ? (
            <p className="text-sm text-slate-500">No unrecorded classes today. Use the Calendar to record any other date.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {todays.map(row)}
              {earlier.length > 0 && <li className="pt-3 text-xs font-semibold uppercase text-slate-400">Earlier this week – not recorded yet</li>}
              {earlier.map(row)}
            </ul>
          )}
        </Card>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">Activities</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {active.map((a) => {
            const b = activityBalance(state, a.id, today);
            const next = nextClass(state, a.id, today);
            return (
              <Link key={a.id} to={`/activities/${a.id}`} className="block">
                <Card className="!p-0">
                  <div style={{ borderLeftColor: a.color }} className="rounded-2xl border-l-8 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-lg font-bold">{a.name}</h3>
                      <span className="text-sm text-slate-500">
                        {next ? `Next: ${next.date === today ? 'Today' : formatDate(next.date)} ${formatTime(next.startTime)}` : 'No upcoming class'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <Stat label="Purchased" value={b.purchased} />
                      <Stat label="Consumed" value={b.consumed} />
                      <Stat label="Usable left" value={b.usableRemaining} tone={b.usableRemaining <= 1 ? 'warn' : 'good'} />
                      <Stat label="Expired unused" value={b.expiredUnused} tone={b.expiredUnused ? 'bad' : undefined} />
                      <Stat label="Missed" value={b.missed} />
                      <Stat label="Make-ups pending" value={b.makeupsPending} tone={b.makeupsPending ? 'warn' : undefined} />
                    </div>
                    {b.unallocated > 0 && (
                      <p className="mt-2 text-xs font-semibold text-amber-700">⚠️ {b.unallocated} class(es) recorded without a prepaid package</p>
                    )}
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      </section>

      {stats.upcomingThisWeek.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-bold">Upcoming this week</h2>
          <Card>
            <ul className="divide-y divide-slate-100">
              {stats.upcomingThisWeek.map((e) => (
                <li key={e.key}>
                  <button className="flex min-h-12 w-full items-center gap-3 text-left" onClick={() => setTarget({ activityId: e.activityId, date: e.date, startTime: e.startTime, session: e.session })}>
                    <span className="size-3 rounded-full" style={{ background: act(e.activityId).color }} />
                    <span className="flex-1 font-medium">{act(e.activityId).name}</span>
                    <span className="text-sm text-slate-500">⏳ {e.date === today ? 'Today' : formatDate(e.date)} · {formatTime(e.startTime)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      {target && <SessionModal target={target} onClose={() => setTarget(null)} />}
      {pay && <PackageFormModal onClose={() => setPay(false)} />}
    </div>
  );
}

