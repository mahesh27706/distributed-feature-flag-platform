import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, UserPlus, Users } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorBanner, LoadingState, Modal } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { GroupMemberItem, UserGroupItem } from '../types/api';

export function GroupsPage() {
  const { activeOrg, activeProject } = useWorkspace();
  const queryClient = useQueryClient();
  const canWrite = activeOrg?.role === 'ADMIN' || activeOrg?.role === 'DEVELOPER';

  const [selectedGroup, setSelectedGroup] = useState<UserGroupItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [groupKey, setGroupKey] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [extUserId, setExtUserId] = useState('');
  const [attrsRaw, setAttrsRaw] = useState('{"plan":"premium"}');
  const [error, setError] = useState<string | null>(null);

  const groupsQuery = useQuery({
    queryKey: ['groups', activeOrg?.id, activeProject?.id],
    enabled: Boolean(activeOrg && activeProject),
    queryFn: () =>
      apiRequest<{ groups: UserGroupItem[] }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/groups`
      )
  });

  const membersQuery = useQuery({
    queryKey: ['group-members', activeOrg?.id, activeProject?.id, selectedGroup?.id],
    enabled: Boolean(activeOrg && activeProject && selectedGroup),
    queryFn: () =>
      apiRequest<{ members: GroupMemberItem[] }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/groups/${selectedGroup!.id}/members`
      )
  });

  const createGroupMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/organizations/${activeOrg!.id}/projects/${activeProject!.id}/groups`, {
        method: 'POST',
        body: JSON.stringify({ groupKey, name: groupName, description: groupDesc || undefined })
      }),
    onSuccess: async () => {
      setCreateOpen(false);
      setGroupKey('');
      setGroupName('');
      setGroupDesc('');
      await queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to create group')
  });

  const addMemberMutation = useMutation({
    mutationFn: () =>
      apiRequest(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/groups/${selectedGroup!.id}/members`,
        {
          method: 'POST',
          body: JSON.stringify({
            externalUserId: extUserId,
            attributes: attrsRaw.trim() ? JSON.parse(attrsRaw) : {}
          })
        }
      ),
    onSuccess: async () => {
      setExtUserId('');
      await queryClient.invalidateQueries({ queryKey: ['group-members'] });
      await queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to add member')
  });

  const removeMemberMutation = useMutation({
    mutationFn: (externalUserId: string) =>
      apiRequest(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/groups/${selectedGroup!.id}/members/${encodeURIComponent(externalUserId)}`,
        { method: 'DELETE' }
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['group-members'] });
      await queryClient.invalidateQueries({ queryKey: ['groups'] });
    }
  });

  if (!activeOrg || !activeProject) {
    return (
      <EmptyState
        title="No project selected"
        description="Select a project to manage reusable targeting cohorts."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">User Groups</h1>
          <p className="text-sm text-slate-500">
            Reusable targeting cohorts (e.g. <code className="font-mono">beta_testers</code>) for{' '}
            {activeProject.name}.
          </p>
        </div>
        {canWrite && (
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Create Group
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-2 space-y-2">
          <h2 className="px-1 text-sm font-semibold text-slate-700">Cohorts</h2>
          {groupsQuery.isLoading ? (
            <LoadingState label="Loading groups..." />
          ) : (groupsQuery.data?.groups ?? []).length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No groups created yet.</p>
          ) : (
            groupsQuery.data!.groups.map((g) => (
              <button
                key={g.id}
                onClick={() => setSelectedGroup(g)}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  selectedGroup?.id === g.id
                    ? 'border-indigo-500 bg-indigo-50'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <Users className="h-4 w-4 text-indigo-600" />
                    {g.name}
                  </div>
                  <div className="font-mono text-xs text-slate-500">{g.groupKey}</div>
                </div>
                <Badge variant="slate">{g.memberCount} users</Badge>
              </button>
            ))
          )}
        </Card>

        <Card className="p-5 lg:col-span-3 space-y-4">
          {!selectedGroup ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Select a group on the left to inspect or add end-user members.
            </div>
          ) : (
            <>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {selectedGroup.name} (<code className="font-mono text-sm">{selectedGroup.groupKey}</code>)
                </h2>
                {selectedGroup.description && (
                  <p className="text-xs text-slate-500">{selectedGroup.description}</p>
                )}
              </div>

              {canWrite && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addMemberMutation.mutate();
                  }}
                  className="grid gap-2 sm:grid-cols-12 items-end rounded-lg bg-slate-50 p-3 border border-slate-200"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-600">External User ID</label>
                    <input
                      type="text"
                      required
                      value={extUserId}
                      onChange={(e) => setExtUserId(e.target.value)}
                      placeholder="customer_1001"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-slate-600">Attributes JSON</label>
                    <input
                      type="text"
                      value={attrsRaw}
                      onChange={(e) => setAttrsRaw(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={addMemberMutation.isPending}
                    className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 py-1.5 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add User
                  </button>
                </form>
              )}

              {membersQuery.isLoading ? (
                <LoadingState label="Loading members..." />
              ) : (membersQuery.data?.members ?? []).length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">No members in this group yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 border rounded-lg">
                  {membersQuery.data!.members.map((m) => (
                    <div key={m.applicationUserId} className="flex items-center justify-between px-3 py-2.5 text-sm">
                      <div>
                        <div className="font-mono font-medium text-slate-900">{m.externalUserId}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {JSON.stringify(m.attributes)}
                        </div>
                      </div>
                      {canWrite && (
                        <button
                          onClick={() => removeMemberMutation.mutate(m.externalUserId)}
                          className="text-slate-400 hover:text-rose-600"
                          title="Remove from group"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <Modal open={createOpen} title="Create User Group" onClose={() => setCreateOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createGroupMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700">Group Key</label>
            <input
              type="text"
              required
              value={groupKey}
              onChange={(e) => setGroupKey(e.target.value)}
              placeholder="beta_testers"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Name</label>
            <input
              type="text"
              required
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Beta Testers"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <input
              type="text"
              value={groupDesc}
              onChange={(e) => setGroupDesc(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
