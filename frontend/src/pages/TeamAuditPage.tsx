import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorBanner, LoadingState } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { AuditLogItem, OrgMemberItem, OrgRole } from '../types/api';

export function TeamAuditPage() {
  const { activeOrg } = useWorkspace();
  const queryClient = useQueryClient();
  const isAdmin = activeOrg?.role === 'ADMIN';

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [role, setRole] = useState<OrgRole>('DEVELOPER');
  const [actionFilter, setActionFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['org-members', activeOrg?.id],
    enabled: Boolean(activeOrg),
    queryFn: () =>
      apiRequest<{ members: OrgMemberItem[] }>(`/organizations/${activeOrg!.id}/members`)
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs', activeOrg?.id, actionFilter],
    enabled: Boolean(activeOrg),
    queryFn: () => {
      const q = actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : '';
      return apiRequest<{ auditLogs: AuditLogItem[]; pagination: { total: number } }>(
        `/organizations/${activeOrg!.id}/audit-logs?limit=30${q}`
      );
    }
  });

  const addMemberMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/organizations/${activeOrg!.id}/members`, {
        method: 'POST',
        body: JSON.stringify({
          email,
          role,
          fullName: fullName || undefined,
          temporaryPassword: tempPassword || undefined
        })
      }),
    onSuccess: async () => {
      setEmail('');
      setFullName('');
      setTempPassword('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['org-members'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to add member')
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, nextRole }: { userId: number; nextRole: OrgRole }) =>
      apiRequest(`/organizations/${activeOrg!.id}/members/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole })
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['org-members'] }),
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to update role')
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: number) =>
      apiRequest(`/organizations/${activeOrg!.id}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['org-members'] }),
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to remove member')
  });

  if (!activeOrg) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization to manage team members and inspect audit logs."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Team &amp; Audit History</h1>
        <p className="text-sm text-slate-500">
          Role-based access control and immutable change records for {activeOrg.name}.
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {/* Team Members */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-indigo-600" />
          <h2 className="text-base font-semibold text-slate-900">Organization Members</h2>
        </div>

        {isAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addMemberMutation.mutate();
            }}
            className="grid gap-2 sm:grid-cols-12 rounded-lg bg-slate-50 p-3 border border-slate-200"
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name (if new)"
              className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              type="password"
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              placeholder="Temp password (8+ chars)"
              className="sm:col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as OrgRole)}
              className="sm:col-span-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
            >
              <option value="ADMIN">ADMIN</option>
              <option value="DEVELOPER">DEV</option>
              <option value="VIEWER">VIEWER</option>
            </select>
            <button
              type="submit"
              disabled={addMemberMutation.isPending}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <UserPlus className="h-3.5 w-3.5" /> Add
            </button>
          </form>
        )}

        {membersQuery.isLoading ? (
          <LoadingState label="Loading members..." />
        ) : (
          <div className="divide-y divide-slate-100 border rounded-lg">
            {(membersQuery.data?.members ?? []).map((m) => (
              <div key={m.userId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <div className="font-medium text-slate-900">{m.fullName}</div>
                  <div className="text-xs text-slate-500">{m.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  {isAdmin ? (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) =>
                          updateRoleMutation.mutate({
                            userId: m.userId,
                            nextRole: e.target.value as OrgRole
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="DEVELOPER">DEVELOPER</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                      <button
                        onClick={() => removeMemberMutation.mutate(m.userId)}
                        className="text-slate-400 hover:text-rose-600"
                        title="Remove member"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  ) : (
                    <Badge variant="indigo">{m.role}</Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Audit Logs */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-slate-600" />
            <h2 className="text-base font-semibold text-slate-900">Audit Timeline</h2>
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
          >
            <option value="">All Actions</option>
            <option value="FLAG_CREATED">FLAG_CREATED</option>
            <option value="FLAG_UPDATED">FLAG_UPDATED</option>
            <option value="FLAG_KILL_SWITCH_TRIGGERED">FLAG_KILL_SWITCH_TRIGGERED</option>
            <option value="FLAG_PROMOTED">FLAG_PROMOTED</option>
            <option value="SDK_KEY_CREATED">SDK_KEY_CREATED</option>
            <option value="SDK_KEY_ROTATED">SDK_KEY_ROTATED</option>
          </select>
        </div>

        {auditQuery.isLoading ? (
          <LoadingState label="Loading audit logs..." />
        ) : (auditQuery.data?.auditLogs ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">No audit records match filter.</p>
        ) : (
          <div className="divide-y divide-slate-100 border rounded-lg">
            {auditQuery.data!.auditLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                <div>
                  <Badge
                    variant={
                      log.action.includes('KILL_SWITCH')
                        ? 'rose'
                        : log.action.includes('CREATED')
                          ? 'emerald'
                          : 'indigo'
                    }
                  >
                    {log.action}
                  </Badge>{' '}
                  <span className="ml-1 font-medium text-slate-700">
                    {log.actorName ?? log.actorEmail ?? 'System'}
                  </span>
                  {log.reason && <div className="mt-1 text-slate-600">Reason: {log.reason}</div>}
                </div>
                <span className="text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
