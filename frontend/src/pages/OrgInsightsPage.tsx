import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Flag,
  FolderGit2,
  GitCommitHorizontal,
  ShieldAlert,
  Users
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { Badge, Card, EmptyState, ErrorBanner, LoadingState } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { OrganizationInsights } from '../types/api';

export function OrgInsightsPage() {
  const { activeOrg, setActiveProjectId } = useWorkspace();
  const navigate = useNavigate();
  const [days, setDays] = useState(30);

  const query = useQuery({
    queryKey: ['org-insights', activeOrg?.id, days],
    enabled: Boolean(activeOrg),
    queryFn: () =>
      apiRequest<OrganizationInsights>(`/organizations/${activeOrg!.id}/insights?days=${days}`)
  });

  if (!activeOrg) {
    return (
      <EmptyState
        title="No organization selected"
        description="Create or join an organization to inspect intelligence metrics."
      />
    );
  }

  if (query.isLoading) return <LoadingState label="Loading organization intelligence..." />;
  if (query.isError) {
    return (
      <ErrorBanner
        message={query.error instanceof Error ? query.error.message : 'Failed to load insights'}
      />
    );
  }

  const data = query.data!;
  const flagTypeChart = [
    { name: 'Boolean', count: data.portfolio.flagTypes.BOOLEAN },
    { name: 'String', count: data.portfolio.flagTypes.STRING },
    { name: 'Number', count: data.portfolio.flagTypes.NUMBER },
    { name: 'JSON', count: data.portfolio.flagTypes.JSON }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Organization Intelligence</h1>
          <p className="text-sm text-slate-500">
            Workforce activity, feature portfolio health, release velocity, and traffic across{' '}
            <span className="font-medium text-slate-700">{activeOrg.name}</span>.
          </p>
        </div>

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

      {/* Top KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>TEAM WORKFORCE</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
            {data.workforce.totalMembers}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-slate-500">
            <Badge variant="indigo">{data.workforce.roles.ADMIN} Admin</Badge>
            <Badge variant="sky">{data.workforce.roles.DEVELOPER} Dev</Badge>
            <Badge variant="slate">{data.workforce.roles.VIEWER} Viewer</Badge>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ACTIVE PORTFOLIO</span>
            <Flag className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
            {data.portfolio.flags.totalActive} <span className="text-sm font-normal text-slate-500">flags</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {data.portfolio.totalProjects} projects · {data.portfolio.totalEnvironments} envs ·{' '}
            <span className="text-emerald-600 font-medium">{data.portfolio.flags.enabled} enabled</span>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>RELEASE VELOCITY</span>
            <GitCommitHorizontal className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
            {data.releaseVelocity.rolloutChanges}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>{data.releaseVelocity.promotionsCount} promotions</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-rose-600 font-medium">
              <ShieldAlert className="h-3.5 w-3.5" />
              {data.releaseVelocity.killSwitchesTriggered} kill switches
            </span>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>END-USER REACH</span>
            <Activity className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
            {data.reachAndTraffic.totalEvaluations.toLocaleString()}
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {data.reachAndTraffic.knownApplicationUsers} known users ·{' '}
            {data.reachAndTraffic.totalExposures} exposures ·{' '}
            {data.reachAndTraffic.totalConversions} conversions
          </div>
        </Card>
      </div>

      {/* Middle Section: Flag Type Breakdown + Top Contributors */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Flag Types Across Organization</h2>
              <p className="text-xs text-slate-500">
                Distribution of active Boolean, String, Number, and JSON flags.
              </p>
            </div>
            {data.portfolio.flags.stale > 0 && (
              <Badge variant="amber">
                <AlertTriangle className="mr-1 h-3 w-3" /> {data.portfolio.flags.stale} Stale Flags
              </Badge>
            )}
          </div>
          <div className="mt-4 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flagTypeChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#4f46e5" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-semibold text-slate-900">Top Contributors</h2>
          <p className="text-xs text-slate-500">
            Active team members in last 7 days: {data.workforce.activeMembersLast7Days}
          </p>
          <div className="mt-4 space-y-3">
            {data.workforce.topContributors.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No audited changes in the selected window yet.
              </p>
            ) : (
              data.workforce.topContributors.map((c) => (
                <div
                  key={c.userId}
                  className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900">{c.fullName}</div>
                    <div className="truncate text-xs text-slate-500">{c.email}</div>
                  </div>
                  <Badge variant="indigo">{c.changesCount} actions</Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Projects Portfolio Matrix */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Projects Health Breakdown</h2>
          <p className="text-xs text-slate-500">
            Click any project to inspect its app traffic, SDK clients, and flag conversion funnel.
          </p>
        </div>
        {data.projects.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No projects in this organization yet. Use "+ New" in the sidebar to create one!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Project</th>
                  <th className="px-4 py-3">Envs</th>
                  <th className="px-4 py-3">Flags (Enabled)</th>
                  <th className="px-4 py-3">Stale</th>
                  <th className="px-4 py-3">Evaluations</th>
                  <th className="px-4 py-3">Exposures</th>
                  <th className="px-4 py-3">Conversions</th>
                  <th className="px-4 py-3">Avg Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.projects.map((p) => (
                  <tr
                    key={p.projectId}
                    onClick={() => {
                      setActiveProjectId(p.projectId);
                      navigate('/projects/insights');
                    }}
                    className="cursor-pointer hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2 font-medium text-slate-900">
                        <FolderGit2 className="h-4 w-4 text-indigo-600" />
                        {p.name}
                      </div>
                      <div className="text-xs font-mono text-slate-400">{p.projectKey}</div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{p.environmentCount}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {p.activeFlags} <span className="text-emerald-600">({p.enabledFlags})</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {p.staleFlags > 0 ? (
                        <Badge variant="amber">{p.staleFlags}</Badge>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{p.evaluations.toLocaleString()}</td>
                    <td className="px-4 py-3 tabular-nums">{p.exposures.toLocaleString()}</td>
                    <td className="px-4 py-3 tabular-nums">{p.conversions.toLocaleString()}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      {p.avgLatencyMs !== null ? `${p.avgLatencyMs} ms` : '—'}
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
