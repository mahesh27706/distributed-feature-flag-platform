import React, { useState } from 'react';
import { Flag, ShieldCheck, Sparkles } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { ErrorBanner } from '../components/ui';

export function AuthPage() {
  const { login, register } = useWorkspace();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register({ email, password, fullName, organizationName });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-900">
      {/* Left hero */}
      <div className="hidden lg:flex lg:w-1/2 flex-col justify-between p-12 text-white bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 border-r border-slate-800">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 font-bold text-lg">
            FP
          </div>
          <span className="text-xl font-semibold tracking-tight">FlagPulse</span>
        </div>

        <div className="space-y-6 max-w-lg">
          <h1 className="text-4xl font-bold leading-tight">
            Decouple deployments from feature releases.
          </h1>
          <p className="text-slate-300 text-base leading-relaxed">
            Manage typed feature flags across Development, Staging, and Production with
            deterministic percentage rollouts, targeting cohorts, instant kill switches, and
            separated evaluation-to-conversion telemetry.
          </p>
          <div className="grid grid-cols-2 gap-4 pt-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <Sparkles className="h-5 w-5 text-indigo-400" />
              <div className="mt-2 text-sm font-semibold">Deterministic Rollouts</div>
              <div className="mt-1 text-xs text-slate-400">
                SHA-256 bucketing ensures consistent user cohorts across services.
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <div className="mt-2 text-sm font-semibold">Tenant-Isolated RBAC</div>
              <div className="mt-1 text-xs text-slate-400">
                Organization-scoped access, scoped SDK keys, and production audit trails.
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Flag className="h-4 w-4 text-indigo-400" />
          Distributed Feature Flag &amp; Telemetry Platform
        </div>
      </div>

      {/* Right form */}
      <div className="flex flex-1 items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold text-slate-900">
              {mode === 'login' ? 'Sign in to FlagPulse' : 'Create your workspace'}
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {mode === 'login'
              ? 'Access your organizations, flags, and telemetry insights.'
              : 'Provision an organization and your ADMIN account in seconds.'}
          </p>

          <div className="mt-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-1.5 transition-all ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-1.5 transition-all ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Full Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Asha Patel"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Organization Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    placeholder="ShopSphere Commerce"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="founder@acme.dev"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">Password</label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Workspace'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
