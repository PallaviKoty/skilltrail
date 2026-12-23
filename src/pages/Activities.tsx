import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { ValidationError } from '../lib/accounting';
import { newId } from '../lib/accounting';
import type { Activity, DayOfWeek } from '../lib/types';
import { DAY_NAMES, formatTime, monthStart } from '../lib/dates';
import { Card, Field, Modal, PageTitle, Warnings, btn, inputCls } from '../components/ui';
import UpgradeCard from '../components/Upgrade';

function ActivityForm({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const { saveActivity, toast } = useStore();
  const [a, setA] = useState(activity);
  const [errors, setErrors] = useState<string[]>([]);
  const set = (p: Partial<Activity>) => setA((x) => ({ ...x, ...p }));
  const submit = async () => {
    try {
      await saveActivity(a);
      toast('Activity saved');
      onClose();
    } catch (e) {
      setErrors(e instanceof ValidationError ? e.errors : [`Could not save: ${(e as Error).message}`]);
    }
  };
  return (
    <Modal title="Edit activity" onClose={onClose} footer={<button className={`${btn.primary} w-full`} onClick={submit}>Save</button>}>
      <div className="space-y-4">
        <Field label="Name"><input className={inputCls} value={a.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Weekly day">
          <select className={inputCls} value={a.dayOfWeek} onChange={(e) => set({ dayOfWeek: Number(e.target.value) as DayOfWeek })}>
            {DAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start time"><input type="time" className={inputCls} value={a.startTime} onChange={(e) => set({ startTime: e.target.value })} /></Field>
          <Field label="End time"><input type="time" className={inputCls} value={a.endTime} onChange={(e) => set({ endTime: e.target.value })} /></Field>
        </div>
        <Field label="Venue"><input className={inputCls} value={a.venue} onChange={(e) => set({ venue: e.target.value })} /></Field>
        <Field label="Colour"><input type="color" className={`${inputCls} p-1`} value={a.color} onChange={(e) => set({ color: e.target.value })} /></Field>
        <Field label="Generate weekly classes from" hint="Changing the day/time only affects unrecorded classes; recorded history is never moved.">
          <input type="date" className={inputCls} value={a.scheduleStart} onChange={(e) => set({ scheduleStart: e.target.value })} />
        </Field>
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" className="size-6" checked={a.active} onChange={(e) => set({ active: e.target.checked })} />
          <span>Active (show in calendar and dashboard)</span>
        </label>
        <Warnings items={errors} tone="error" />
      </div>
    </Modal>
  );
}

export default function Activities() {
  const { state, today, canAddActivity } = useStore();
  const [edit, setEdit] = useState<Activity | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const create = (): Activity => {
    const now = new Date().toISOString();
    return { id: newId('act'), name: '', dayOfWeek: 1, startTime: '17:00', endTime: '18:00', venue: '', color: '#10b981', active: true, scheduleStart: monthStart(today), createdAt: now, updatedAt: now };
  };
  return (
    <div>
      <PageTitle action={<button className={btn.secondary} onClick={() => (canAddActivity ? setEdit(create()) : setUpgrade(true))}>＋ New</button>}>Activities</PageTitle>
      {state.activities.length === 0 && (
        <Card className="mb-3 text-center text-slate-600">
          <p className="font-semibold">No activities yet</p>
          <p className="mt-1 text-sm">Tap “＋ New” to add your child’s first class, such as swimming or piano.</p>
        </Card>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {state.activities.map((a) => (
          <Card key={a.id} className={a.active ? '' : 'opacity-60'}>
            <div className="flex items-center gap-3">
              <span className="size-10 shrink-0 rounded-full" style={{ background: a.color }} />
              <div className="min-w-0 flex-1">
                <div className="text-lg font-bold">{a.name}{!a.active && ' (inactive)'}</div>
                <div className="text-sm text-slate-600">
                  Every {DAY_NAMES[a.dayOfWeek]} · {formatTime(a.startTime)}–{formatTime(a.endTime)}
                  {a.venue && ` · ${a.venue}`}
                </div>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <Link to={`/activities/${a.id}`} className={`${btn.primary} flex-1`}>Details</Link>
              <button className={btn.secondary} onClick={() => setEdit(a)}>Edit</button>
            </div>
          </Card>
        ))}
      </div>
      {edit && <ActivityForm activity={edit} onClose={() => setEdit(null)} />}
      {upgrade && (
        <Modal title="Upgrade to add more" onClose={() => setUpgrade(false)}>
          <UpgradeCard reason="The free plan includes 1 activity. Upgrade to add as many as you like." />
        </Modal>
      )}
    </div>
  );
}

