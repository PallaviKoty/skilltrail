import { useEffect, type ReactNode } from 'react';
import { STATUS_META, type SessionStatus } from '../lib/types';

export const btn = {
  primary:
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white active:bg-indigo-800 hover:bg-indigo-700 disabled:opacity-50',
  secondary:
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 active:bg-slate-100 hover:bg-slate-50 disabled:opacity-50',
  danger:
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-red-300 bg-white px-4 py-2 font-semibold text-red-700 active:bg-red-50 hover:bg-red-50 disabled:opacity-50',
};

export const inputCls =
  'block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex size-11 items-center justify-center rounded-full text-2xl text-slate-500 hover:bg-slate-100">
            ×
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="pb-safe border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export const statusColors: Record<SessionStatus, string> = {
  attended: 'bg-emerald-100 text-emerald-800',
  missed: 'bg-red-100 text-red-800',
  makeup: 'bg-amber-100 text-amber-800',
  cancelled: 'bg-sky-100 text-sky-800',
  holiday: 'bg-slate-200 text-slate-700',
  scheduled: 'bg-indigo-50 text-indigo-700',
};

export function StatusBadge({ status }: { status: SessionStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${statusColors[status]}`}>
      <span aria-hidden>{m.icon}</span> {m.label}
    </span>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'warn' | 'bad' | 'good' }) {
  const t = tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : tone === 'good' ? 'text-emerald-600' : 'text-slate-900';
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <div className={`text-xl font-bold leading-tight ${t}`}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>{children}</div>;
}

export function Chip({ active, onClick, children, color }: { active: boolean; onClick: () => void; children: ReactNode; color?: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      style={active && color ? { backgroundColor: color, borderColor: color } : undefined}
      className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold ${
        active ? (color ? 'text-white' : 'border-indigo-600 bg-indigo-600 text-white') : 'border-slate-300 bg-white text-slate-700'
      }`}
    >
      {children}
    </button>
  );
}

export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{children}</h1>
      {action}
    </div>
  );
}

export function Warnings({ items, tone = 'warn' }: { items: string[]; tone?: 'warn' | 'error' }) {
  if (!items.length) return null;
  const cls = tone === 'error' ? 'border-red-300 bg-red-50 text-red-800' : 'border-amber-300 bg-amber-50 text-amber-900';
  return (
    <div className={`rounded-xl border px-3 py-2 text-sm ${cls}`} role={tone === 'error' ? 'alert' : undefined}>
      {items.map((w, i) => (
        <p key={i} className={i ? 'mt-1' : ''}>
          {tone === 'error' ? '⛔ ' : '⚠️ '}
          {w}
        </p>
      ))}
    </div>
  );
}

