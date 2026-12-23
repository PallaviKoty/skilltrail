import { useRef, useState } from 'react';
import { useStore } from '../store';
import { attendanceCsv, backupAgeDays, downloadText, exportBackupJson, lastBackupAt, markBackup, parseBackup, paymentsCsv, shareBackup } from '../lib/backup';
import { cloudEnabled, deleteAccount, supabase } from '../lib/cloud';
import UpgradeCard from '../components/Upgrade';
import { hasSampleData } from '../lib/sample';
import type { DataState } from '../lib/types';
import { Card, Modal, PageTitle, Warnings, btn } from '../components/ui';

const stamp = () => new Date().toISOString().slice(0, 10);

export default function Settings() {
  const { state, restore, toast, loadSample, clearSample, eraseRecords, plan } = useStore();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const removeAccount = async () => {
    try {
      await deleteAccount();
      await supabase?.auth.signOut();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ data: DataState; name: string } | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const sample = hasSampleData(state);
  const [, bump] = useState(0);
  const last = lastBackupAt();
  const share = async () => {
    try {
      if (await shareBackup(state, `class-tracker-backup-${stamp()}.json`)) { markBackup(); bump((n) => n + 1); }
      else toast('Sharing is not supported here - use Export instead.', 'warning');
    } catch (e) { toast(`Could not share: ${(e as Error).message}`, 'error'); }
  };

  const onFile = async (f: File | undefined) => {
    setImportErrors([]);
    if (!f) return;
    try {
      const res = parseBackup(await f.text());
      if (res.ok) setPending({ data: res.state, name: f.name });
      else setImportErrors(res.errors);
    } catch (e) {
      setImportErrors([`Could not read file: ${(e as Error).message}`]);
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const confirmImport = async () => {
    if (!pending) return;
    try {
      await restore(pending.data);
      toast(`Backup restored: ${pending.data.packages.length} packages, ${pending.data.sessions.length} class records.`);
      setPending(null);
    } catch (e) {
      toast(`Restore failed, existing data was not changed: ${(e as Error).message}`, 'error');
    }
  };

  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      toast(ok);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageTitle>Settings</PageTitle>

      {cloudEnabled ? (
        <>
          <Card className="space-y-2 border-emerald-300 bg-emerald-50 text-sm text-emerald-900">
            <p className="font-semibold">☁️ Your data is saved to your account and syncs across devices.</p>
            <p>
              Plan: <strong>{plan.pro ? 'Pro ⭐' : 'Free (1 activity)'}</strong>
              {plan.pro && plan.proUntil && <span> · renews automatically while your subscription is active</span>}
            </p>
          </Card>
          {!plan.pro && <UpgradeCard />}
          <Card className="space-y-3">
            <h2 className="text-lg font-bold">Account</h2>
            <button className={`${btn.secondary} w-full`} onClick={() => void supabase?.auth.signOut()}>Sign out</button>
            <button className={`${btn.danger} w-full`} onClick={() => setConfirmDelete(true)}>Delete my account and all data</button>
          </Card>
          {confirmDelete && (
            <Modal
              title="Delete account?"
              onClose={() => setConfirmDelete(false)}
              footer={<button className={`${btn.danger} w-full`} onClick={removeAccount}>Yes, delete everything</button>}
            >
              <p className="text-slate-700">This permanently deletes your account, activities, packages and class records. It cannot be undone. Export a backup first if you may need it.</p>
            </Modal>
          )}
        </>
      ) : (
        <Card className="border-amber-300 bg-amber-50 text-sm text-amber-900">
          <p className="font-semibold">⚠️ Your data lives only in this browser on this device.</p>
          <p className="mt-1">
            Clearing browser/site data, uninstalling the browser or using private mode can delete it. Your laptop and phone have separate databases.
            Export a backup regularly, and use it to move data between devices.
          </p>
        </Card>
      )}

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">Backup &amp; restore</h2>
        <button className={`${btn.primary} w-full`} onClick={() => { downloadText(`class-tracker-backup-${stamp()}.json`, exportBackupJson(state), 'application/json'); markBackup(); bump((n) => n + 1); toast('Backup exported'); }}>
          ⬇ Export complete JSON backup
        </button>
        <button className={`${btn.secondary} w-full`} onClick={share}>📤 Share backup (Files / Drive / WhatsApp / email)</button>
        <p className="text-xs text-slate-500">{last ? `Last backup: ${new Date(last).toLocaleString()}${(backupAgeDays() ?? 0) > 14 ? ' - over 2 weeks ago!' : ''}` : 'No backup made on this device yet.'}</p>
        <button className={`${btn.secondary} w-full`} onClick={() => fileRef.current?.click()}>⬆ Import / restore JSON backup</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        <Warnings items={importErrors} tone="error" />
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">Export CSV</h2>
        <button className={`${btn.secondary} w-full`} onClick={() => downloadText(`attendance-${stamp()}.csv`, attendanceCsv(state), 'text/csv')}>Attendance history (CSV)</button>
        <button className={`${btn.secondary} w-full`} onClick={() => downloadText(`payments-${stamp()}.csv`, paymentsCsv(state), 'text/csv')}>Payment history (CSV)</button>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">Sample data</h2>
        <p className="text-sm text-slate-600">Adds demo packages (incl. an expired one and top-ups), attendance, missed and make-up classes. Everything is tagged SAMPLE; removing it never deletes real records.</p>
        {sample ? (
          <button className={`${btn.danger} w-full`} onClick={() => window.confirm('Remove all SAMPLE records? Real records are kept.') && run(clearSample, 'Sample data removed')}>Remove sample data only</button>
        ) : (
          <button className={`${btn.secondary} w-full`} onClick={() => run(loadSample, 'Sample data loaded')}>Load sample data</button>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-bold">Danger zone</h2>
        <p className="text-sm text-slate-600">Deletes all packages and class records (activities and schedules are kept). Export a backup first.</p>
        <button className={`${btn.danger} w-full`} onClick={() => window.confirm('Erase ALL payments and class records on this device? This cannot be undone.') && run(eraseRecords, 'All records erased')}>Erase all records</button>
      </Card>

      <p className="pb-4 text-center text-xs text-slate-400">Kids' Class Tracker · {state.activities.length} activities · {state.packages.length} packages · {state.sessions.length} class records</p>

      {pending && (
        <Modal
          title="Replace existing data?"
          onClose={() => setPending(null)}
          footer={
            <div className="flex gap-2">
              <button className={`${btn.secondary} flex-1`} onClick={() => setPending(null)}>Cancel</button>
              <button className={`${btn.danger} flex-1`} onClick={confirmImport}>Replace data</button>
            </div>
          }
        >
          <p className="text-sm">
            <b>{pending.name}</b> is a valid backup containing {pending.data.activities.length} activities, {pending.data.packages.length} packages and {pending.data.sessions.length} class records.
          </p>
          <p className="mt-2 text-sm text-red-700">
            This will replace everything currently stored on this device ({state.packages.length} packages, {state.sessions.length} class records).
          </p>
        </Modal>
      )}
    </div>
  );
}

