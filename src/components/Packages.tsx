import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { activityBalance, packageUsage, ValidationError } from '../lib/accounting';
import type { Package, PackageDraft } from '../lib/types';
import { STATUS_META } from '../lib/types';
import { formatDate } from '../lib/dates';
import { Card, Field, Modal, Warnings, btn, inputCls } from './ui';

export function PackageFormModal({ pkg, defaultActivityId, onClose }: { pkg?: Package | null; defaultActivityId?: string; onClose: () => void }) {
  const { state, today, savePackage, toast } = useStore();
  const [d, setD] = useState({
    activityId: pkg?.activityId ?? defaultActivityId ?? state.activities[0]?.id ?? '',
    paymentDate: pkg?.paymentDate ?? today,
    amount: pkg ? String(pkg.amount) : '',
    classes: pkg ? String(pkg.classesPurchased) : '',
    startDate: pkg?.startDate ?? today,
    expiryDate: pkg?.expiryDate ?? '',
    notes: pkg?.notes ?? '',
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const bal = useMemo(() => activityBalance(state, d.activityId, today), [state, d.activityId, today]);
  const n = parseInt(d.classes, 10);

  const submit = async () => {
    const draft: PackageDraft = {
      id: pkg?.id,
      activityId: d.activityId,
      paymentDate: d.paymentDate,
      amount: d.amount === '' ? NaN : Number(d.amount),
      classesPurchased: d.classes === '' ? NaN : Number(d.classes),
      startDate: d.startDate,
      expiryDate: d.expiryDate || null,
      notes: d.notes,
    };
    setBusy(true);
    try {
      const r = await savePackage(draft);
      toast(pkg ? 'Package updated' : 'Payment added as a new package', 'success');
      r.warnings.forEach((w) => toast(w, 'warning'));
      onClose();
    } catch (e) {
      setErrors(e instanceof ValidationError ? e.errors : [`Could not save: ${(e as Error).message}`]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={pkg ? 'Edit package' : 'Add Payment / Top Up'}
      onClose={onClose}
      footer={
        <button className={`${btn.primary} w-full`} onClick={submit} disabled={busy}>
          {pkg ? 'Save changes' : 'Add package'}
        </button>
      }
    >
      <div className="space-y-4">
        <Field label="Activity">
          <select className={inputCls} value={d.activityId} onChange={(e) => set({ activityId: e.target.value })} disabled={!!pkg}>
            {state.activities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        {!pkg && (
          <p className="rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            Current balance: <b>{bal.remaining}</b> remaining ({bal.purchased} purchased, {bal.consumed} used).
            {Number.isInteger(n) && n > 0 && (
              <>
                {' '}
                After this top-up: <b>{bal.purchased + n}</b> purchased, <b>{bal.remaining + n}</b> remaining.
              </>
            )}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Payment date">
            <input type="date" className={inputCls} value={d.paymentDate} onChange={(e) => set({ paymentDate: e.target.value })} />
          </Field>
          <Field label="Amount paid">
            <input type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={d.amount} onChange={(e) => set({ amount: e.target.value })} />
          </Field>
          <Field label="Classes purchased">
            <input type="number" inputMode="numeric" min="1" step="1" className={inputCls} value={d.classes} onChange={(e) => set({ classes: e.target.value })} />
          </Field>
          <Field label="Package start date">
            <input type="date" className={inputCls} value={d.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </Field>
        </div>
        <Field label="Expiry date (optional)" hint="Leave empty if the package never expires. Classes on the expiry date are still covered.">
          <input type="date" className={inputCls} value={d.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} />
        </Field>
        <Field label="Notes / payment reference">
          <textarea className={inputCls} rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <Warnings items={errors} tone="error" />
      </div>
    </Modal>
  );
}

const STATUS_LABEL = { upcoming: 'Not started', active: 'Active', expired: 'Expired', exhausted: 'Used up' } as const;
const STATUS_CLS = {
  upcoming: 'bg-indigo-100 text-indigo-800',
  active: 'bg-emerald-100 text-emerald-800',
  expired: 'bg-red-100 text-red-800',
  exhausted: 'bg-slate-200 text-slate-700',
} as const;

export function PackageCard({ pkg, showActivity, onEdit }: { pkg: Package; showActivity?: boolean; onEdit: (p: Package) => void }) {
  const { state, today, deletePackage, toast } = useStore();
  const [open, setOpen] = useState(false);
  const u = packageUsage(state, pkg, today);
  const act = state.activities.find((a) => a.id === pkg.activityId);
  const used = state.sessions
    .filter((s) => s.packageId === pkg.id)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const expiredUnused = u.status === 'expired' ? u.free : 0;

  const remove = async () => {
    if (!window.confirm('Delete this package?')) return;
    try {
      await deletePackage(pkg.id);
      toast('Package deleted');
    } catch (e) {
      toast(e instanceof ValidationError ? e.errors.join(' ') : (e as Error).message, 'error');
    }
  };

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          {showActivity && (
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <span className="size-3 rounded-full" style={{ background: act?.color }} />
              {act?.name}
            </div>
          )}
          <div className="text-lg font-bold">
            {pkg.classesPurchased} classes · {pkg.amount.toFixed(2)}
            {pkg.isSample && <span className="ml-2 rounded bg-fuchsia-100 px-1.5 py-0.5 align-middle text-xs font-semibold text-fuchsia-700">SAMPLE</span>}
          </div>
          <div className="text-sm text-slate-600">Paid {formatDate(pkg.paymentDate)}</div>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_CLS[u.status]}`}>{STATUS_LABEL[u.status]}</span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-slate-500">Valid from</dt>
        <dd>{formatDate(pkg.startDate)}</dd>
        <dt className="text-slate-500">Expires</dt>
        <dd>{pkg.expiryDate ? formatDate(pkg.expiryDate) : 'Never'}</dd>
        <dt className="text-slate-500">Used</dt>
        <dd>
          {u.used} / {pkg.classesPurchased}
        </dd>
        <dt className="text-slate-500">{u.status === 'expired' ? 'Expired unused' : 'Left'}</dt>
        <dd className={expiredUnused ? 'font-semibold text-red-600' : ''}>{u.free}</dd>
      </dl>
      {pkg.notes && <p className="mt-2 text-sm text-slate-600">{pkg.notes}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={`${btn.secondary} !min-h-10 text-sm`} onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide' : 'Show'} usage ({used.length})
        </button>
        <button className={`${btn.secondary} !min-h-10 text-sm`} onClick={() => onEdit(pkg)}>
          Edit
        </button>
        <button className={`${btn.danger} !min-h-10 text-sm`} onClick={remove}>
          Delete
        </button>
      </div>
      {open && (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {used.length === 0 && <li className="py-1 text-slate-500">No classes consumed from this package yet.</li>}
          {used.map((s) => (
            <li key={s.id} className="flex justify-between py-1">
              <span>{formatDate(s.date)}</span>
              <span>
                {STATUS_META[s.status].icon} {STATUS_META[s.status].label}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

