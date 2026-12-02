import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Cpu, Gauge, Info, MousePointerClick, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { Badge, Card, EmptyState, ErrorBanner, LoadingState } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { ProjectInsights } from '../types/api';

export function ProjectInsightsPage() {
  const { activeOrg, activeProject, activeEnv } = useWorkspace();
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [scopeEnv, setScopeEnv] = useState<'all' | 'active'>('all');

  const query = useQuery({
    queryKey: [
      'project-insights',
      activeOrg?.id,
      activeProject?.id,
      days,
      scopeEnv === 'active' ? activeEnv?.id : 'all'
    ],
    enabled: Boolean(activeOrg && activeProject),
    queryFn: () => {
      const envParam =
        scopeEnv === 'active' && activeEnv ? `&environmentId=${activeEnv.id}` : '';
      return apiRequest<ProjectInsights>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/insights?days=${days}${envParam}`
      );
    }
  });

  if (!activeOrg || !activeProject) {
    return (
      <EmptyState
        title="No project selected"
        description="Select or create a project to view app traffic, SDK clients, and feature funnel analytics."
      />
    );
  }

  if (query.isLoading) return <LoadingState label="Loading project & app health..." />;
  if (query.isError) {
    return (
      <ErrorBanner
        message={query.error instanceof Error ? query.error.message : 'Failed to load project insights'}
      />
    );
  }

  const data = query.data!;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">App &amp; Project Health</h1>
          <p className="text-sm text-slate-500">
            Real-time evaluation volume, SDK versions, stale flags, and separated exposure/conversion
            metrics for <span className="font-medium text-slate-700">{data.project.name}</span>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={scopeEnv}
            onChange={(e) => setScopeEnv(e.target.value as 'all' | 'active')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
          >
            <option value="all">All Environments</option>
            {activeEnv && <option value="active">{activeEnv.name} Only</option>}
          </select>

          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>
      </div>

      {/* Metric Definition Note */}
      <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <span>
          <strong>Metric separation:</strong> <em>Evaluations</em> count backend/SDK flag checks.{' '}
          <em>Unique Exposed Users</em> count distinct users who actually rendered/entered the
          feature. <em>Cohort Conversion Rate</em> = converted users / unique exposed users.
        </span>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>TOTAL EVALUATIONS</span>
            <Gauge className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">
            {data.summary.totalEvaluations.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {data.summary.uniqueEvaluatedUsers} unique users · avg{' '}
            {data.summary.avgEvaluationLatencyMs !== null
              ? `${data.summary.avgEvaluationLatencyMs} ms`
              : '—'}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>EXPOSED USERS</span>
            <MousePointerClick className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">
            {data.summary.uniqueExposedUsers.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">Distinct users reached in UI</div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>CONVERSIONS</span>
            <TrendingUp className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">
            {data.summary.totalConversions.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">Downstream outcome events</div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>STALE FLAG ALERTS</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">
            {data.summary.staleFlagsCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Out of {data.summary.activeFlags} active flags ({data.summary.enabledFlags} enabled)
          </div>
        </Card>
      </div>

      {/* Telemetry Funnel Timeseries + Connected SDKs */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900">
            Telemetry Trend (Evaluations vs Exposures vs Conversions)
          </h2>
          <div className="mt-4 h-64">
            {data.timeseries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                No telemetry events recorded in this time window yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.timeseries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="evaluations"
                    stroke="#4f46e5"
                    fill="#eef2ff"
                    name="Evaluations"
                  />
                  <Area
                    type="monotone"
                    dataKey="exposures"
                    stroke="#10b981"
                    fill="#ecfdf5"
                    name="Exposures"
                  />
                  <Area
                    type="monotone"
                    dataKey="conversions"
                    stroke="#0284c7"
                    fill="#f0f9ff"
                    name="Conversions"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">Connected App SDKs</h2>
          </div>
          <p className="text-xs text-slate-500">SDK packages reporting telemetry</p>
          <div className="mt-4 space-y-2.5">
            {data.sdkClients.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">
                No SDK telemetry received yet.
              </p>
            ) : (
              data.sdkClients.map((sdk) => (
                <div
                  key={`${sdk.sdkName}:${sdk.sdkVersion}`}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                >
                  <div>
                    <div className="text-sm font-mono font-medium text-slate-800">
                      {sdk.sdkName}
                    </div>
                    <div className="text-xs text-slate-500">
                      v{sdk.sdkVersion} · last seen {new Date(sdk.lastSeenAt).toLocaleDateString()}
                    </div>
                  </div>
                  <Badge variant="sky">{sdk.eventsCount} events</Badge>
                </div>
              ))
            )}
          </div>

          {data.staleFlags.length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                Cleanup Candidates (Stale)
              </h3>
              <div className="mt-2 space-y-1.5">
                {data.staleFlags.map((sf) => (
                  <button
                    key={sf.flagId}
                    onClick={() => navigate(`/flags/${sf.flagId}`)}
                    className="flex w-full items-center justify-between rounded-md bg-amber-50 px-2.5 py-1.5 text-left text-xs hover:bg-amber-100"
                  >
                    <span className="font-mono font-medium text-amber-900">{sf.flagKey}</span>
                    <span className="text-amber-700">{sf.environmentKey}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Per-Flag Funnel Matrix */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Feature Adoption &amp; Funnel Matrix</h2>
        </div>
        {data.flagFunnelMatrix.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No flags created for this project yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Flag</th>
                  <th className="px-4 py-3">Env</th>
                  <th className="px-4 py-3">State</th>
                  <th className="px-4 py-3">Rollout</th>
                  <th className="px-4 py-3">Evaluations</th>
                  <th className="px-4 py-3">Exposures (Users)</th>
                  <th className="px-4 py-3">Conversions</th>
                  <th className="px-4 py-3">Conv. Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.flagFunnelMatrix.map((row) => (
                  <tr
                    key={row.flagId}
                    onClick={() => navigate(`/flags/${row.flagId}`)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-5 py-3 font-mono font-medium text-indigo-700">
                      {row.flagKey}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.environmentKey}</td>
                    <td className="px-4 py-3">
                      <Badge variant={row.isEnabled ? 'emerald' : 'slate'}>
                        {row.isEnabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{row.rolloutPercentage}%</td>
                    <td className="px-4 py-3 tabular-nums">{row.evaluations}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {row.exposures} ({row.uniqueExposedUsers})
                    </td>
                    <td className="px-4 py-3 tabular-nums">{row.conversions}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {row.cohortConversionRate !== null
                        ? `${(row.cohortConversionRate * 100).toFixed(1)}%`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
