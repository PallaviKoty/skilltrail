import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { cloudEnabled, supabase } from '../lib/cloud';
import { btn } from './ui';

/** Requires a login when cloud storage is configured; otherwise renders children directly. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!cloudEnabled);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!cloudEnabled) return <>{children}</>;
  if (!ready) return <div className="p-6 text-center text-slate-500">Loading…</div>;
  if (!session) return <SignIn />;
  return <>{children}</>;
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(mode: 'in' | 'up', form: HTMLFormElement) {
    const fd = new FormData(form);
    const em = String(fd.get('email') ?? '').trim();
    const pw = String(fd.get('password') ?? '');
    if (!supabase) return;
    if (!em) return setMsg('Please enter your email.');
    if (pw.length < 6) return setMsg(`Password must be at least 6 characters (you entered ${pw.length}).`);
    setBusy(true);
    setMsg(mode === 'up' ? 'Creating account…' : 'Signing in…');
    try {
      const { data, error } =
        mode === 'in'
          ? await supabase.auth.signInWithPassword({ email: em, password: pw })
          : await supabase.auth.signUp({ email: em, password: pw });
      if (error) setMsg(error.message);
      else if (mode === 'up' && !data.session) setMsg('Account created. Check your email and click the confirmation link, then sign in.');
      else setMsg(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="mx-auto mt-16 max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow"
      onSubmit={(e) => {
        e.preventDefault();
        void submit('in', e.currentTarget);
      }}
    >
      <h1 className="text-xl font-bold text-slate-800">SkillTrail</h1>
      <p className="text-sm text-slate-500">Sign in to see your classes on any device.</p>
      <label className="block text-sm font-medium text-slate-700">
        Email
        <input
          type="email"
          name="email"
          autoComplete="email"
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Password
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
        />
      </label>
      {msg && (
        <p role="alert" className="text-sm text-slate-700">
          {msg}
        </p>
      )}
      <button type="submit" className={`${btn.primary} w-full`} disabled={busy}>
        Sign in
      </button>
      <button type="button" className="w-full text-sm font-semibold text-indigo-700" disabled={busy} onClick={(e) => void submit('up', e.currentTarget.form!)}>
        Create account
      </button>
    </form>
  );
}
