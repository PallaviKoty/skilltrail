import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { activityBalance, nextClass } from '../lib/accounting';
import type { ClassSession, Package, SessionStatus } from '../lib/types';
import { DAY_NAMES, formatDate, formatTime } from '../lib/dates';
import { Card, Chip, Stat, StatusBadge, btn } from '../components/ui';
import { PackageCard, PackageFormModal } from '../components/Packages';
import SessionModal, { type SessionTarget } from '../components/SessionModal';

const FILTERS: { key: SessionStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'attended', label: '✓ Attended' },
  { key: 'missed', label: '✕ Missed' },
  { key: 'makeup', label: '★ Make-up' },
  { key: 'cancelled', label: '↻ Cancelled' },
  { key: 'holiday', label: '— Holiday' },
];

export default function ActivityDetail() {
  const { id } = useParams();
  const { state, today } = useStore();
  const [filter, setFilter] = useState<SessionStatus | 'all'>('all');
  const [edit, setEdit] = useState<SessionTarget | null>(null);
  const [pkgForm, setPkgForm] = useState<{ pkg: Package | null } | null>(null);
  const a = state.activities.find((x) => x.id === id);
  if (!a) return <p>Activity not found. <Link className="underline" to="/activities">Back</Link></p>;

  const b = activityBalance(state, a.id, today);
  const next = nextClass(state, a.id, today);
  const pkgs = state.packages.filter((p) => p.activityId === a.id).sort((x, y) => (x.paymentDate < y.paymentDate ? 1 : -1));
  const sessions = state.sessions
    .filter((s) => s.activityId === a.id && s.status !== 'scheduled' && (filter === 'all' || s.status === filter))
    .sort((x, y) => (x.date + x.startTime < y.date + y.startTime ? 1 : -1));
  const pkgOf = (s: ClassSession) => (s.packageId ? state.packages.find((p) => p.id === s.packageId) : undefined);
  const missedDate = (s: ClassSession) => (s.makeupForSessionId ? state.sessions.find((x) => x.id === s.makeupForSessionId)?.date : undefined);

  return (
    <div className="space-y-5">
      <Link to="/activities" className="text-sm font-semibold text-indigo-700">‹ Activities</Link>
      <div className="flex items-center gap-3">
        <span className="size-10 rounded-full" style={{ background: a.color }} />
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{a.name}</h1>
          <p className="text-sm text-slate-600">Every {DAY_NAMES[a.dayOfWeek]} · {formatTime(a.startTime)}–{formatTime(a.endTime)}{a.venue && ` · ${a.venue}`}</p>
        </div>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Classes purchased" value={b.purchased} />
          <Stat label="Classes consumed" value={b.consumed} />
          <Stat label="Usable remaining" value={b.usableRemaining} tone={b.usableRemaining <= 1 ? 'warn' : 'good'} />
          <Stat label="Expired unused" value={b.expiredUnused} tone={b.expiredUnused ? 'bad' : undefined} />
          <Stat label="Make-ups pending" value={b.makeupsPending} tone={b.makeupsPending ? 'warn' : undefined} />
          <Stat label="Attendance" value={b.attendancePct === null ? '–' : `${b.attendancePct}%`} />
          <Stat label="Total remaining" value={b.remaining} tone={b.remaining < 0 ? 'bad' : undefined} />
          <Stat label="Next class" value={<span className="text-base">{next ? `${next.date === today ? 'Today' : formatDate(next.date)}` : '–'}</span>} />
        </div>
        {b.notStartedUnused > 0 && <p className="mt-2 text-xs text-slate-500">{b.notStartedUnused} class(es) are in packages that have not started yet.</p>}
        {b.unallocated > 0 && <p className="mt-2 text-sm font-semibold text-amber-700">⚠️ {b.unallocated} recorded class(es) have no prepaid package. Add a top-up or adjust package dates.</p>}
        <p className="mt-2 text-xs text-slate-500">Attendance % = attended ÷ (attended + missed) of regular classes.</p>
      </Card>

      <div className="flex gap-2">
        <button className={`${btn.primary} flex-1`} onClick={() => setPkgForm({ pkg: null })}>＋ Top up</button>
        <button className={`${btn.secondary} flex-1`} onClick={() => setEdit({ activityId: a.id, date: today })}>＋ Record class</button>
      </div>

      <section>
        <h2 className="mb-2 text-lg font-bold">Payment / package history</h2>
        {pkgs.length === 0 ? <p className="text-slate-500">No packages yet.</p> : (
          <div className="grid gap-3 md:grid-cols-2">
            {pkgs.map((p) => <PackageCard key={p.id} pkg={p} onEdit={(x) => setPkgForm({ pkg: x })} />)}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">Attendance history</h2>
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
          {FILTERS.map((f) => <Chip key={f.key} active={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</Chip>)}
        </div>
        <Card className="!p-0">
          {sessions.length === 0 ? <p className="p-4 text-slate-500">No records.</p> : (
            <ul className="divide-y divide-slate-100">
              {sessions.map((s) => {
                const p = pkgOf(s);
                const md = missedDate(s);
                return (
                  <li key={s.id}>
                    <button className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" onClick={() => setEdit({ activityId: s.activityId, date: s.date, session: s })}>
                      <div className="flex-1">
                        <div className="font-semibold">{formatDate(s.date)} <span className="font-normal text-slate-500">{formatTime(s.startTime)}</span></div>
                        <div className="text-xs text-slate-500">
                          {p ? `Package paid ${formatDate(p.paymentDate)}` : s.status === 'attended' || s.status === 'missed' ? '⚠️ no prepaid package' : 'No class consumed'}
                          {md && ` · make-up for ${formatDate(md)}`}
                          {s.status === 'missed' && !state.sessions.some((m) => m.makeupForSessionId === s.id) && ' · make-up owed'}
                          {s.notes && ` · ${s.notes}`}
                          {s.isSample && ' · SAMPLE'}
                        </div>
                      </div>
                      <StatusBadge status={s.status} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </section>

      {edit && <SessionModal target={edit} onClose={() => setEdit(null)} />}
      {pkgForm && <PackageFormModal pkg={pkgForm.pkg} defaultActivityId={a.id} onClose={() => setPkgForm(null)} />}
    </div>
  );
}

