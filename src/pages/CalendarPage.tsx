import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { entriesInRange, type CalendarEntry } from '../lib/accounting';
import { DAY_SHORT, MONTH_NAMES, addMonths, daysInRange, formatDate, formatTime, monthEnd, monthStart, parseISO, weekRange } from '../lib/dates';
import { STATUS_META } from '../lib/types';
import { Card, Chip, Modal, StatusBadge, btn } from '../components/ui';
import SessionModal, { type SessionTarget } from '../components/SessionModal';

const MARK_COLOR: Record<string, string> = {
  attended: 'text-green-600',
  missed: 'text-red-600',
  makeup: 'text-amber-500',
  cancelled: 'text-sky-600',
  holiday: 'text-slate-500',
  scheduled: 'text-slate-500',
};

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((i) => DAY_SHORT[i]);

export default function CalendarPage() {
  const { state, today } = useStore();
  const [view, setView] = useState<'month' | 'year'>('month');
  const [cursor, setCursor] = useState(monthStart(today));
  const [filter, setFilter] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [edit, setEdit] = useState<SessionTarget | null>(null);

  const year = parseISO(cursor).getFullYear();
  const range = useMemo(() => {
    if (view === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
    return { from: weekRange(cursor).start, to: weekRange(monthEnd(cursor)).end };
  }, [view, cursor, year]);

  const entries = useMemo(() => entriesInRange(state, range.from, range.to, filter), [state, range, filter]);
  const byDate = useMemo(() => {
    const m = new Map<string, CalendarEntry[]>();
    for (const e of entries) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [entries]);
  const act = (id: string) => state.activities.find((a) => a.id === id);
  const activeActs = state.activities.filter((a) => a.active);

  const nav = (n: number) => setCursor((c) => addMonths(c, view === 'year' ? n * 12 : n));
  const title = view === 'year' ? String(year) : `${MONTH_NAMES[parseISO(cursor).getMonth()]} ${year}`;
  const defaultActivity = filter ?? activeActs[0]?.id ?? state.activities[0]?.id ?? '';
  const openEntry = (e: CalendarEntry) => setEdit({ activityId: e.activityId, date: e.date, startTime: e.startTime, session: e.session });

  const dm = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}`;
  /** "Dance" or, for make-ups, "Dance – make up for 07-10". */
  const label = (e: CalendarEntry) => {
    const name = act(e.activityId)?.name ?? '';
    if (e.status !== 'makeup') return name;
    const missed = e.session?.makeupForSessionId ? state.sessions.find((s) => s.id === e.session!.makeupForSessionId) : undefined;
    return missed ? `${name} – make up for ${dm(missed.date)}` : `${name} – make up`;
  };
  const chipCls = (e: CalendarEntry) => {
    const a = act(e.activityId);
    const isPastUnrecorded = e.status === 'scheduled' && e.date < today;
    const color = a?.color ?? '#64748b';
    // Activity colour: tinted background + thick left bar. Status mark sits at the end.
    return {
      style: { background: `${color}26`, borderColor: color, borderLeftWidth: 4 },
      className: `flex w-full items-start gap-0.5 overflow-hidden rounded border px-1 text-[10px] font-semibold leading-4 text-slate-900 sm:text-xs sm:leading-5 ${e.status === 'cancelled' || e.status === 'holiday' ? 'opacity-60' : ''} ${isPastUnrecorded ? 'border-dashed' : ''}`,
    };
  };
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <button className={`${btn.secondary} !px-3`} aria-label="Previous" onClick={() => nav(-1)}>‹</button>
        <h1 className="min-w-0 flex-1 text-center text-xl font-bold">{title}</h1>
        <button className={`${btn.secondary} !px-3`} aria-label="Next" onClick={() => nav(1)}>›</button>
      </div>
      <div className="mb-3 flex items-center gap-2">
        <button className={btn.secondary} onClick={() => setCursor(monthStart(today))}>Today</button>
        <div className="flex flex-1 rounded-xl border border-slate-300 bg-white p-1">
          {(['month', 'year'] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`min-h-10 flex-1 rounded-lg text-sm font-semibold capitalize ${view === v ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}>
              {v}
            </button>
          ))}
        </div>
        <button className={btn.primary} onClick={() => setSheet(today)} aria-label="Add record">＋</button>
      </div>
      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Activity filter">
        <Chip active={filter === null} onClick={() => setFilter(null)}>All</Chip>
        {['Dance', 'Swimming', 'Music', 'Taekwondo']
          .map((n) => activeActs.find((a) => a.name === n))
          .concat(activeActs.filter((a) => !['Dance', 'Swimming', 'Music', 'Taekwondo'].includes(a.name)))
          .filter((a): a is NonNullable<typeof a> => !!a)
          .map((a) => (
            <Chip key={a.id} active={filter === a.id} color={a.color} onClick={() => setFilter(a.id)}>{a.name}</Chip>
          ))}
      </div>

      {view === 'month' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-500">
            {WEEKDAYS.map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {daysInRange(range.from, range.to).map((d) => {
              const es = byDate.get(d) ?? [];
              const inMonth = d.slice(0, 7) === cursor.slice(0, 7);
              return (
                <div
                  key={d}
                  role="button"
                  tabIndex={0}
                  aria-label={`${formatDate(d)}, ${es.length} classes`}
                  onClick={() => setSheet(d)}
                  onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && setSheet(d)}
                  className={`min-h-20 cursor-pointer border-b border-r border-slate-100 p-0.5 sm:min-h-28 sm:p-1 ${inMonth ? '' : 'bg-slate-50 opacity-50'}`}
                >
                  <div className={`mb-0.5 flex size-6 items-center justify-center rounded-full text-xs font-semibold ${d === today ? 'bg-indigo-600 text-white' : 'text-slate-700'}`}>
                    {parseISO(d).getDate()}
                  </div>
                  <div className="space-y-0.5">
                    {es.map((e) => {
                      const c = chipCls(e);
                      return (
                        <button
                          key={e.key}
                          style={c.style}
                          className={c.className}
                          title={`${label(e)} – ${STATUS_META[e.status].label}`}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            openEntry(e);
                          }}
                        >
                          <span className={`min-w-0 flex-1 text-left ${e.status === 'makeup' ? 'break-words' : 'truncate'}`}>{label(e)}</span>
                          {e.status !== 'makeup' && (
                            <span aria-hidden className={`shrink-0 text-[11px] font-black sm:text-sm ${MARK_COLOR[e.status]}`}>
                              {STATUS_META[e.status].icon}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 12 }, (_, m) => {
            const first = `${year}-${String(m + 1).padStart(2, '0')}-01`;
            const cells = daysInRange(weekRange(first).start, weekRange(monthEnd(first)).end);
            return (
              <Card key={m} className="!p-2">
                <button className="mb-1 w-full text-left text-sm font-bold text-indigo-700" onClick={() => { setCursor(first); setView('month'); }}>
                  {MONTH_NAMES[m]}
                </button>
                <div className="grid grid-cols-7 gap-px text-center text-[10px]">
                  {cells.map((d) => {
                    if (d.slice(0, 7) !== first.slice(0, 7)) return <div key={d} />;
                    const es = byDate.get(d) ?? [];
                    const first1 = es[0];
                    return (
                      <button
                        key={d}
                        onClick={() => setSheet(d)}
                        aria-label={formatDate(d)}
                        style={first1 ? { background: act(first1.activityId)?.color, color: 'white', opacity: first1.status === 'scheduled' ? 0.5 : 1 } : undefined}
                        className={`aspect-square rounded ${d === today ? 'ring-2 ring-indigo-600' : ''} ${first1 ? 'font-bold' : 'text-slate-600'}`}
                      >
                        {parseISO(d).getDate()}
                      </button>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {Object.entries(STATUS_META).map(([k, m]) => (
          <span key={k}>{m.icon} {m.label}</span>
        ))}
      </div>

      {sheet && !edit && (
        <Modal
          title={formatDate(sheet)}
          onClose={() => setSheet(null)}
          footer={
            <button className={`${btn.primary} w-full`} onClick={() => setEdit({ activityId: defaultActivity, date: sheet })}>
              ＋ Record a class on this date
            </button>
          }
        >
          {(() => {
            const es = entriesInRange(state, sheet, sheet, filter);
            if (!es.length) return <p className="text-slate-500">No classes scheduled or recorded.</p>;
            return (
              <ul className="space-y-2">
                {es.map((e) => (
                  <li key={e.key}>
                    <button onClick={() => openEntry(e)} className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left active:bg-slate-50">
                      <span className="h-10 w-1.5 rounded" style={{ background: act(e.activityId)?.color }} />
                      <span className="flex-1">
                        <span className="block font-semibold">{label(e)}</span>
                        <span className="text-sm text-slate-500">{formatTime(e.startTime)}{e.session?.notes ? ` · ${e.session.notes}` : ''}</span>
                      </span>
                      <StatusBadge status={e.status} />
                    </button>
                  </li>
                ))}
              </ul>
            );
          })()}
        </Modal>
      )}
      {edit && (
        <SessionModal
          target={edit}
          onClose={(saved) => {
            setEdit(null);
            if (saved) setSheet(null);
          }}
        />
      )}
    </div>
  );
}

