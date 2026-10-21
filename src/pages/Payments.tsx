import { useState } from 'react';
import { useStore } from '../store';
import type { Package } from '../lib/types';
import { Chip, PageTitle, btn } from '../components/ui';
import { PackageCard, PackageFormModal } from '../components/Packages';

export default function Payments() {
  const { state } = useStore();
  const [filter, setFilter] = useState<string | null>(null);
  const [form, setForm] = useState<{ pkg: Package | null } | null>(null);
  const pkgs = state.packages
    .filter((p) => !filter || p.activityId === filter)
    .sort((a, b) => (a.paymentDate === b.paymentDate ? (a.createdAt < b.createdAt ? 1 : -1) : a.paymentDate < b.paymentDate ? 1 : -1));
  const total = pkgs.reduce((n, p) => n + p.amount, 0);

  return (
    <div>
      <PageTitle action={<button className={btn.primary} onClick={() => setForm({ pkg: null })}>＋ Add Payment / Top Up</button>}>Payments</PageTitle>
      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={filter === null} onClick={() => setFilter(null)}>All</Chip>
        {state.activities.map((a) => (
          <Chip key={a.id} active={filter === a.id} color={a.color} onClick={() => setFilter(a.id)}>{a.name}</Chip>
        ))}
      </div>
      <p className="mb-3 text-sm text-slate-600">
        {pkgs.length} package(s) · {pkgs.reduce((n, p) => n + p.classesPurchased, 0)} classes · total paid {total.toFixed(2)}
      </p>
      {pkgs.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-slate-500">No payments yet. Tap “Add Payment / Top Up”.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pkgs.map((p) => (
            <PackageCard key={p.id} pkg={p} showActivity onEdit={(x) => setForm({ pkg: x })} />
          ))}
        </div>
      )}
      {form && <PackageFormModal pkg={form.pkg} defaultActivityId={filter ?? undefined} onClose={() => setForm(null)} />}
    </div>
  );
}

