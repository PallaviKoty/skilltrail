import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { cloudEnabled, supabase } from '../lib/cloud';
import { btn } from './ui';

/** Requires a login when cloud storage is configured; otherwise renders children directly. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!cloudEnabled);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!cloudEnabled) return <>{children}</>;
  if (!ready) return <div className="p-6 text-center text-slate-500">Loading…</div>;
  if (session && recovering) return <NewPassword onDone={() => setRecovering(false)} />;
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

function MessageBox({ msg }: { msg: Msg | null }) {
  if (!msg) return null;
  const tone = msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : msg.kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700';
  return (
    <p role="alert" className={`rounded-xl p-3 text-sm font-medium ${tone}`}>
      {msg.text}
    </p>
  );
}

const field = 'mt-1 w-full rounded-xl border border-slate-300 px-3 py-2';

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

  async function forgot(form: HTMLFormElement) {
    const em = String(new FormData(form).get('email') ?? '').trim();
    if (!supabase) return;
    if (!em) return setMsg({ kind: 'error', text: 'Enter your email above first, then click "Forgot password?".' });
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: window.location.origin });
      setMsg(error ? { kind: 'error', text: friendly(error.message) } : { kind: 'ok', text: `If ${em} has an account, we sent a link to reset your password.` });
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
      <p className="text-sm text-slate-500">Track your child’s classes, prepaid packages and attendance, on any device.</p>
      <label className="block text-sm font-medium text-slate-700">
        Email
        <input type="email" name="email" autoComplete="email" className={field} />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Password
        <input type="password" name="password" autoComplete="current-password" className={field} />
      </label>
      <MessageBox msg={msg} />
      <button type="submit" className={`${btn.primary} w-full`} disabled={busy}>
        Sign in
      </button>
      <button type="button" className={`${btn.secondary} w-full`} disabled={busy} onClick={(e) => void submit('up', e.currentTarget.form!)}>
        Create account
      </button>
      <button type="button" className="w-full text-sm font-semibold text-indigo-700" disabled={busy} onClick={(e) => void forgot(e.currentTarget.form!)}>
        Forgot password?
      </button>
      <p className="text-center text-xs text-slate-500">
        By creating an account you agree to our{' '}
        <a className="underline" href="/privacy.html" target="_blank" rel="noopener noreferrer">
          Privacy Policy
        </a>
        .
      </p>
    </form>
  );
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(form: HTMLFormElement) {
    const pw = String(new FormData(form).get('password') ?? '');
    if (!supabase) return;
    if (pw.length < 6) return setMsg({ kind: 'error', text: `Password must be at least 6 characters (you entered ${pw.length}).` });
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setMsg({ kind: 'error', text: error.message });
    else onDone();
  }

  return (
    <form
      className="mx-auto mt-16 max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow"
      onSubmit={(e) => {
        e.preventDefault();
        void save(e.currentTarget);
      }}
    >
      <h1 className="text-xl font-bold text-slate-800">Choose a new password</h1>
      <label className="block text-sm font-medium text-slate-700">
        New password
        <input type="password" name="password" autoComplete="new-password" className={field} />
      </label>
      <MessageBox msg={msg} />
      <button type="submit" className={`${btn.primary} w-full`} disabled={busy}>
        Save password
      </button>
    </form>
  );
}
