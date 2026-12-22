import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Activity, DataState, PackageDraft, SessionDraft } from './lib/types';
import { loadAll, persistDiff, replaceAll } from './lib/repo';
import {
  applyActivity,
  applyPackage,
  applySession,
  emptyState,
  removePackage,
  removeSession,
} from './lib/accounting';
import { addSampleData, removeSampleData } from './lib/sample';
import { todayISO } from './lib/dates';

export type ToastKind = 'success' | 'error' | 'warning';
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface Store {
  state: DataState;
  loading: boolean;
  loadError: string | null;
  today: string;
  reload: () => void;
  toast: (message: string, kind?: ToastKind) => void;
  saveSession: (d: SessionDraft) => Promise<{ id: string; warnings: string[] }>;
  deleteSession: (id: string) => Promise<void>;
  savePackage: (d: PackageDraft) => Promise<{ id: string; warnings: string[] }>;
  deletePackage: (id: string) => Promise<void>;
  saveActivity: (a: Activity) => Promise<void>;
  restore: (s: DataState) => Promise<void>;
  loadSample: () => Promise<void>;
  clearSample: () => Promise<void>;
  eraseRecords: () => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DataState>(emptyState());
  const ref = useRef<DataState>(state);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [today, setToday] = useState(todayISO());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [nonce, setNonce] = useState(0);
  // Serialise writes so persisted state never interleaves.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadAll()
      .then((s) => {
        if (cancelled) return;
        ref.current = s;
        setState(s);
        setLoadError(null);
      })
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    navigator.storage?.persist?.().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  useEffect(() => {
    const refresh = () => setToday(todayISO());
    document.addEventListener('visibilitychange', refresh);
    const t = setInterval(refresh, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(t);
    };
  }, []);

  const toast = useCallback((message: string, kind: ToastKind = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'success' ? 2500 : 6000);
  }, []);

  /** Compute next state from the latest one, persist it, THEN update the UI. Errors propagate. */
  const mutate = useCallback(<T,>(fn: (cur: DataState) => { next: DataState; result: T }): Promise<T> => {
    const job = queue.current.then(async () => {
      const cur = ref.current;
      const { next, result } = fn(cur);
      await persistDiff(cur, next);
      ref.current = next;
      setState(next);
      return result;
    });
    queue.current = job.catch(() => undefined);
    return job;
  }, []);

  const value = useMemo<Store>(
    () => ({
      state,
      loading,
      loadError,
      today,
      reload: () => setNonce((n) => n + 1),
      toast,
      saveSession: (d) =>
        mutate((cur) => {
          const r = applySession(cur, d);
          return { next: r.state, result: { id: r.id, warnings: r.warnings } };
        }),
      deleteSession: (id) => mutate((cur) => ({ next: removeSession(cur, id), result: undefined })),
      savePackage: (d) =>
        mutate((cur) => {
          const r = applyPackage(cur, d);
          return { next: r.state, result: { id: r.id, warnings: r.warnings } };
        }),
      deletePackage: (id) => mutate((cur) => ({ next: removePackage(cur, id), result: undefined })),
      saveActivity: (a) => mutate((cur) => ({ next: applyActivity(cur, a), result: undefined })),
      restore: (s) =>
        queue.current.then(async () => {
          await replaceAll(s);
          ref.current = s;
          setState(s);
        }),
      loadSample: () => mutate((cur) => ({ next: addSampleData(cur, todayISO()), result: undefined })),
      clearSample: () => mutate((cur) => ({ next: removeSampleData(cur), result: undefined })),
      eraseRecords: () => mutate((cur) => ({ next: { ...cur, packages: [], sessions: [] }, result: undefined })),
    }),
    [state, loading, loadError, today, toast, mutate],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-2 z-[100] flex flex-col items-center gap-2 px-3">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto max-w-md rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${
              t.kind === 'success' ? 'bg-emerald-600 text-white' : t.kind === 'warning' ? 'bg-amber-500 text-white' : 'bg-red-600 text-white'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

