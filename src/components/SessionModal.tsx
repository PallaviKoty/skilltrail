import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { checkSession, outstandingMissed, ValidationError } from '../lib/accounting';
import { STATUS_META, type ClassSession, type SessionDraft, type SessionStatus } from '../lib/types';
import { formatDate } from '../lib/dates';
import { Field, Modal, Warnings, btn, inputCls, statusColors } from './ui';

export interface SessionTarget {
  activityId: string;
  date: string;
  startTime?: string;
  session?: ClassSession | null;
  status?: SessionStatus;
}

const OPTIONS: SessionStatus[] = ['attended', 'missed', 'makeup', 'cancelled', 'holiday'];

export default function SessionModal({ target, onClose }: { target: SessionTarget; onClose: (saved: boolean) => void }) {
  const { state, saveSession, deleteSession, toast } = useStore();
  const existing = target.session ?? null;
  const activity = (id: string) => state.activities.find((a) => a.id === id);

  const [draft, setDraft] = useState<SessionDraft>(() => ({
    id: existing?.id,
    activityId: existing?.activityId ?? target.activityId,
    date: existing?.date ?? target.date,
    startTime: existing?.startTime ?? target.startTime ?? activity(target.activityId)?.startTime ?? '17:00',
    status: existing?.status ?? target.status ?? 'attended',
    makeupForSessionId: existing?.makeupForSessionId ?? null,
    notes: existing?.notes ?? '',
  }));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<SessionDraft>) => setDraft((d) => ({ ...d, ...p }));

  const outstanding = useMemo(
    () => outstandingMissed(state, draft.activityId, draft.id).filter((s) => s.id !== draft.id),
    [state, draft.activityId, draft.id],
  );

  // Default the make-up link to the oldest outstanding missed class.
  useEffect(() => {
    if (draft.status !== 'makeup') return;
    if (draft.makeupForSessionId && outstanding.some((s) => s.id === draft.makeupForSessionId)) return;
    setDraft((d) => ({ ...d, makeupForSessionId: outstanding[0]?.id ?? null }));
  }, [draft.status, draft.activityId, outstanding, draft.makeupForSessionId]);

  const check = useMemo(() => checkSession(state, draft), [state, draft]);

  const save = async () => {
    setBusy(true);
    try {
      const r = await saveSession(draft);
      toast(r.warnings.length ? 'Saved (with warnings)' : 'Saved', r.warnings.length ? 'warning' : 'success');
      onClose(true);
    } catch (e) {
      toast(e instanceof ValidationError ? e.errors.join(' ') : `Could not save: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing || !window.confirm('Delete this record? Balances and make-ups will be recalculated.')) return;
    setBusy(true);
    try {
      await deleteSession(existing.id);
      toast('Deleted');
      onClose(true);
    } catch (e) {
      toast(`Could not delete: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const hasWarn = check.warnings.length > 0;
  return (
    <Modal
      title={existing ? 'Edit class record' : 'Record class'}
      onClose={() => onClose(false)}
      footer={
        <div className="flex gap-2">
          {existing && (
            <button className={btn.danger} onClick={remove} disabled={busy}>
              Delete
            </button>
          )}
          <button className={`${btn.primary} flex-1`} onClick={save} disabled={busy || check.errors.length > 0}>
            {hasWarn ? 'Save anyway' : 'Save'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Activity">
          <select
            className={inputCls}
            value={draft.activityId}
            onChange={(e) => set({ activityId: e.target.value, makeupForSessionId: null, ...(existing ? {} : { startTime: activity(e.target.value)?.startTime ?? draft.startTime }) })}
          >
            {state.activities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <input type="date" className={inputCls} value={draft.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="Start time">
            <input type="time" className={inputCls} value={draft.startTime} onChange={(e) => set({ startTime: e.target.value })} />
          </Field>
        </div>
        <p className="-mt-2 text-sm text-slate-500">{draft.date && formatDate(draft.date)}</p>

        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">Status</span>
          <div className="grid grid-cols-2 gap-2">
            {OPTIONS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={draft.status === s}
                onClick={() => set({ status: s })}
                className={`min-h-14 rounded-xl border-2 px-3 text-base font-semibold ${
                  draft.status === s ? `${statusColors[s]} border-indigo-600 ring-2 ring-indigo-300` : 'border-slate-200 bg-white text-slate-700'
                } ${s === 'attended' || s === 'missed' ? '' : 'text-sm'}`}
              >
                <span aria-hidden>{STATUS_META[s].icon}</span> {STATUS_META[s].label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {draft.status === 'attended' && 'Uses 1 prepaid class.'}
            {draft.status === 'missed' && 'Uses 1 prepaid class and creates 1 make-up owed.'}
            {draft.status === 'makeup' && 'Uses 0 prepaid classes and clears 1 pending make-up.'}
            {(draft.status === 'cancelled' || draft.status === 'holiday') && 'Uses 0 prepaid classes, no make-up owed.'}
          </p>
        </div>

        {draft.status === 'makeup' && (
          <Field label="Make-up for (original missed class)">
            <select className={inputCls} value={draft.makeupForSessionId ?? ''} onChange={(e) => set({ makeupForSessionId: e.target.value || null })}>
              <option value="">— none selected —</option>
              {outstanding.map((s) => (
                <option key={s.id} value={s.id}>
                  Missed {formatDate(s.date)} {s.startTime}
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label="Notes (optional)">
          <textarea className={inputCls} rows={2} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>

        <Warnings items={check.errors} tone="error" />
        <Warnings items={check.warnings} />
      </div>
    </Modal>
  );
}

