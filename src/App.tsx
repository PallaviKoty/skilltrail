import { useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { cloudEnabled } from './lib/cloud';
import { useStore } from './store';
import Dashboard from './pages/Dashboard';
import CalendarPage from './pages/CalendarPage';
import Payments from './pages/Payments';
import Activities from './pages/Activities';
import ActivityDetail from './pages/ActivityDetail';
import Settings from './pages/Settings';
import { btn } from './components/ui';

const NAV = [
  { to: '/', label: 'Dashboard', icon: '🏠', end: true },
  { to: '/calendar', label: 'Calendar', icon: '📅' },
  { to: '/payments', label: 'Payments', icon: '💳' },
  { to: '/activities', label: 'Activities', icon: '🎯' },
  { to: '/settings', label: 'Settings', icon: '⚙️' },
];

export default function App() {
  const { loading, loadError, reload, deviceData, importDeviceData, dismissDeviceData, toast } = useStore();
  const [importing, setImporting] = useState(false);
  const doImport = async () => {
    setImporting(true);
    try {
      await importDeviceData();
      toast('Imported into your account');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setImporting(false);
    }
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-md p-6">
        <h1 className="mb-2 text-xl font-bold text-red-700">{cloudEnabled ? 'Could not load your data' : 'Could not open local storage'}</h1>
        <p className="mb-4 text-slate-700">{loadError}</p>
        <p className="mb-4 text-sm text-slate-500">
          {cloudEnabled
            ? 'Check your internet connection and try again.'
            : "The app stores everything in this browser's IndexedDB. Private/incognito windows or blocked site data can prevent that."}
        </p>
        <button className={btn.primary} onClick={reload}>
          Retry
        </button>
      </div>
    );
  }
  if (loading) return <div className="p-6 text-center text-slate-500">Loading…</div>;

  return (
    <div className="mx-auto min-h-dvh max-w-5xl pb-40">
      <main className="px-4 pt-4">
        {deviceData && (
          <div className="mb-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
            <p className="font-semibold">Found class records saved on this device.</p>
            <p className="mt-1">
              {deviceData.activities.length} activities, {deviceData.packages.length} packages and {deviceData.sessions.length} class records. Import them into this account so they sync across your devices?
            </p>
            <div className="mt-3 flex gap-2">
              <button className={`${btn.primary} flex-1`} disabled={importing} onClick={doImport}>{importing ? 'Importing…' : 'Import'}</button>
              <button className={`${btn.secondary} flex-1`} disabled={importing} onClick={dismissDeviceData}>No thanks</button>
            </div>
          </div>
        )}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="/activities" element={<Activities />} />
          <Route path="/activities/:id" element={<ActivityDetail />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur" aria-label="Main">
        <div className="mx-auto flex max-w-5xl">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold sm:text-sm ${isActive ? 'text-indigo-700' : 'text-slate-500'}`
              }
            >
              <span className="text-xl" aria-hidden>
                {n.icon}
              </span>
              {n.label}
            </NavLink>
          ))}
        </div>
        {/* Reserves room so Netlify's free-plan "Powered by Netlify" badge sits below the icons, not on top of them */}
        <div className="h-12" aria-hidden />
      </nav>
    </div>
  );
}

