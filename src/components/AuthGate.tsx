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

type Msg = { kind: 'info' | 'ok' | 'error'; text: string };

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('not confirmed')) return 'Your email is not confirmed yet. Open the confirmation email we sent you, click the link, then sign in here.';
  if (m.includes('invalid login')) return 'Wrong email or password. If you have not created an account yet, click "Create account".';
  if (m.includes('already registered')) return 'This email already has an account. Click "Sign in" instead.';
  if (m.includes('rate limit')) return 'Too many emails were sent. Please wait a few minutes and try again.';
  return message;
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);

  async function submit(mode: 'in' | 'up', form: HTMLFormElement) {
    const fd = new FormData(form);
    const em = String(fd.get('email') ?? '').trim();
    const pw = String(fd.get('password') ?? '');
    if (!supabase) return;
    if (!em) return setMsg({ kind: 'error', text: 'Please enter your email.' });
    if (pw.length < 6) return setMsg({ kind: 'error', text: `Password must be at least 6 characters (you entered ${pw.length}).` });
    setBusy(true);
    setMsg({ kind: 'info', text: mode === 'up' ? 'Creating your account…' : 'Signing in…' });
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: em, password: pw });
        setMsg(error ? { kind: 'error', text: friendly(error.message) } : null);
      } else {
        const { data, error } = await supabase.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: window.location.origin } });
        if (error) setMsg({ kind: 'error', text: friendly(error.message) });
        else if (data.user && data.user.identities?.length === 0) setMsg({ kind: 'error', text: friendly('already registered') });
        else if (!data.session) setMsg({ kind: 'ok', text: `✅ Account created! We sent a confirmation email to ${em}. Open it and click the link, then come back here and sign in.` });
        else setMsg(null);
      }
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Please try again.' });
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
        <p
          role="alert"
          className={`rounded-xl p-3 text-sm font-medium ${
            msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : msg.kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {msg.text}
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
