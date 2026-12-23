import { useState } from 'react';
import { useStore } from '../store';
import { redeemLicense } from '../lib/cloud';
import { Card, btn, inputCls } from './ui';

const PAYHIP_URL = import.meta.env.VITE_PAYHIP_PRO_URL as string | undefined;

/** Pro benefits, a Payhip checkout link and a license-key box. */
export default function UpgradeCard({ reason }: { reason?: string }) {
  const { refreshPlan, toast } = useStore();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const redeem = async () => {
    if (!key.trim()) return setErr('Paste the license key from your Payhip receipt email.');
    setBusy(true);
    setErr(null);
    try {
      await redeemLicense(key.trim());
      await refreshPlan();
      toast('Pro unlocked. Thank you! 🎉');
      setKey('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3 border-indigo-200 bg-indigo-50">
      <h2 className="text-lg font-bold text-indigo-900">⭐ SkillTrail Pro – S$2 / month</h2>
      {reason && <p className="text-sm font-medium text-indigo-900">{reason}</p>}
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
        <li>Unlimited activities (Free includes 1)</li>
        <li>Everything stays synced across your phone and computer</li>
        <li>Cancel any time</li>
      </ul>
      {PAYHIP_URL ? (
        <a href={PAYHIP_URL} target="_blank" rel="noopener noreferrer" className={`${btn.primary} w-full`}>
          Get Pro on Payhip
        </a>
      ) : (
        <p className="text-sm text-slate-500">Pro checkout is not set up yet.</p>
      )}
      <div className="space-y-2 pt-1">
        <label className="block text-sm font-medium text-slate-700" htmlFor="license">
          Already bought Pro? Enter your license key
        </label>
        <input id="license" className={inputCls} value={key} onChange={(e) => setKey(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" />
        {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{err}</p>}
        <button className={`${btn.secondary} w-full`} disabled={busy} onClick={redeem}>
          {busy ? 'Checking…' : 'Unlock Pro'}
        </button>
      </div>
    </Card>
  );
}
