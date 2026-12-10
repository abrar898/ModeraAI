import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../utils/api';
import PasswordField from '../components/shared/PasswordField';

const DEMO_PASSWORD = 'demo1234';
const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@moderaai.dev', blurb: 'Review queue, appeals, policy, analytics' },
  { label: 'User', email: 'demo@moderaai.dev', blurb: 'Upload images, see verdicts, file appeals' },
];

/** Only allow in-app redirects after sign-in. */
function safeNext(next) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(null); // null | 'form' | email of demo account
  const [slow, setSlow] = useState(false);
  const slowTimer = useRef();

  useEffect(() => () => clearTimeout(slowTimer.current), []);

  const signIn = async (email, password, source) => {
    setError('');
    setLoading(source);
    setSlow(false);
    // Free hosting sleeps when idle; tell people why the first sign-in is slow.
    slowTimer.current = setTimeout(() => setSlow(true), 4000);
    try {
      const user = await login(email, password);
      const fallback = user.role === 'admin' ? '/admin/dashboard' : '/dashboard';
      navigate(safeNext(params.get('next')) || fallback, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Login failed'));
    } finally {
      clearTimeout(slowTimer.current);
      setLoading(null);
      setSlow(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    signIn(form.email, form.password, 'form');
  };

  return (
    <div className="min-h-[100dvh] flex items-center justify-center px-4 py-10 sm:p-6 bg-paper dark:bg-dusk grain relative">
      <div className="w-full max-w-sm bg-white dark:bg-dusk-raised border border-mist dark:border-dusk-line rounded-xl2 p-6 sm:p-10 shadow-card dark:shadow-card-dark relative z-10">
        <div className="text-center mb-7">
          <Link to="/" aria-label="ModeraAI home" className="inline-flex w-14 h-14 rounded-full border-2 border-signal items-center justify-center text-signal font-display font-bold text-xl rotate-[-6deg] mb-4">
            M
          </Link>
          <h1 className="text-xl font-display font-semibold text-ink dark:text-paper">Welcome back</h1>
          <p className="text-sm text-ink/45 dark:text-paper/40 mt-1">Sign in to ModeraAI</p>
        </div>

        {error && (
          <div role="alert" className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-sm mb-5">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="form-label" htmlFor="login-email">Email address</label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              className="form-input"
              placeholder="you@example.com"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="form-label" htmlFor="login-password">Password</label>
            <PasswordField
              id="login-password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required
            />
          </div>
          <button type="submit" className="btn-primary btn-lg w-full justify-center" disabled={!!loading}>
            {loading === 'form' ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {slow && (
          <p className="mt-3 text-center text-xs text-ink/50 dark:text-paper/45" aria-live="polite">
            Waking up the server — the first request can take up to a minute.
          </p>
        )}

        <div className="mt-7">
          <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-wider text-ink/35 dark:text-paper/35">
            <span className="h-px flex-1 bg-mist dark:bg-dusk-line" />
            Try the demo
            <span className="h-px flex-1 bg-mist dark:bg-dusk-line" />
          </div>
          <div className="mt-3 space-y-2">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={!!loading}
                onClick={() => signIn(acct.email, DEMO_PASSWORD, acct.email)}
                className="w-full text-left rounded-xl border border-mist dark:border-dusk-line px-4 py-3 hover:border-signal/60 hover:bg-signal/[0.04] transition-colors disabled:opacity-60"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink dark:text-paper">
                    {loading === acct.email ? 'Signing in…' : `Continue as ${acct.label}`}
                  </span>
                  <span aria-hidden="true" className="text-signal">→</span>
                </span>
                <span className="block text-xs text-ink/45 dark:text-paper/40 mt-0.5">{acct.blurb}</span>
              </button>
            ))}
          </div>
        </div>

        <p className="text-center text-sm text-ink/45 dark:text-paper/40 mt-6">
          Don't have an account?{' '}
          <Link to="/register" className="text-signal font-semibold hover:underline">
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}
