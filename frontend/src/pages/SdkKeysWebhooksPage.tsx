import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Plus, RefreshCw, Trash2, Webhook } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorBanner, LoadingState } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { SdkKeyItem, WebhookItem } from '../types/api';

export function SdkKeysWebhooksPage() {
  const { activeOrg, activeProject, activeEnv } = useWorkspace();
  const queryClient = useQueryClient();
  const canWrite = activeOrg?.role === 'ADMIN' || activeOrg?.role === 'DEVELOPER';

  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'SERVER' | 'CLIENT'>('SERVER');
  const [revealedSecret, setRevealedSecret] = useState<{ label: string; value: string } | null>(null);
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const keysQuery = useQuery({
    queryKey: ['sdk-keys', activeOrg?.id, activeProject?.id, activeEnv?.id],
    enabled: Boolean(activeOrg && activeProject && activeEnv && canWrite),
    queryFn: () =>
      apiRequest<{ sdkKeys: SdkKeyItem[] }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/sdk-keys`
      )
  });

  const webhooksQuery = useQuery({
    queryKey: ['webhooks', activeOrg?.id, activeProject?.id, activeEnv?.id],
    enabled: Boolean(activeOrg && activeProject && activeEnv && canWrite),
    queryFn: () =>
      apiRequest<{ webhooks: WebhookItem[] }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/webhooks`
      )
  });

  const createKeyMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ sdkKey: SdkKeyItem }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/sdk-keys`,
        { method: 'POST', body: JSON.stringify({ name: keyName, keyType }) }
      ),
    onSuccess: async (res) => {
      setKeyName('');
      if (res.sdkKey.plaintextKey) {
        setRevealedSecret({ label: 'New SDK Key (copy now — shown once)', value: res.sdkKey.plaintextKey });
      }
      await queryClient.invalidateQueries({ queryKey: ['sdk-keys'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to create SDK key')
  });

  const rotateKeyMutation = useMutation({
    mutationFn: (keyId: number) =>
      apiRequest<{ sdkKey: SdkKeyItem }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/sdk-keys/${keyId}/rotate`,
        { method: 'POST', body: JSON.stringify({ gracePeriodHours: 24 }) }
      ),
    onSuccess: async (res) => {
      if (res.sdkKey.plaintextKey) {
        setRevealedSecret({
          label: 'Rotated SDK Key (old key remains valid for 24h)',
          value: res.sdkKey.plaintextKey
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['sdk-keys'] });
    }
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (keyId: number) =>
      apiRequest(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/sdk-keys/${keyId}`,
        { method: 'DELETE' }
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sdk-keys'] })
  });

  const createWebhookMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ webhook: WebhookItem; signingSecret: string }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/webhooks`,
        { method: 'POST', body: JSON.stringify({ name: whName, targetUrl: whUrl }) }
      ),
    onSuccess: async (res) => {
      setWhName('');
      setWhUrl('');
      setRevealedSecret({ label: 'Webhook Signing Secret', value: res.signingSecret });
      await queryClient.invalidateQueries({ queryKey: ['webhooks'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to create webhook')
  });

  const deleteWebhookMutation = useMutation({
    mutationFn: (webhookId: number) =>
      apiRequest(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/environments/${activeEnv!.id}/webhooks/${webhookId}`,
        { method: 'DELETE' }
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['webhooks'] })
  });

  if (!activeOrg || !activeProject || !activeEnv) {
    return (
      <EmptyState
        title="Select a Project & Environment"
        description="Choose an environment to manage scoped SDK keys and webhooks."
      />
    );
  }

  if (!canWrite) {
    return (
      <EmptyState
        title="Developer or Admin Role Required"
        description="Viewer accounts cannot view or manage scoped SDK keys and webhook secrets."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">SDK Keys &amp; Webhooks</h1>
        <p className="text-sm text-slate-500">
          Environment-scoped credentials and change notifications for{' '}
          <span className="font-medium text-slate-700">
            {activeProject.name} / {activeEnv.name}
          </span>
          .
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}

      {revealedSecret && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div>
            <div className="font-semibold">{revealedSecret.label}</div>
            <code className="mt-1 block font-mono text-xs break-all">{revealedSecret.value}</code>
          </div>
          <button
            onClick={() => void navigator.clipboard?.writeText(revealedSecret.value)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
        </div>
      )}

      {/* SDK Keys */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-indigo-600" />
          <h2 className="text-base font-semibold text-slate-900">Scoped SDK Keys</h2>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createKeyMutation.mutate();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            required
            minLength={2}
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="e.g. Production Checkout Service"
            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={keyType}
            onChange={(e) => setKeyType(e.target.value as 'SERVER' | 'CLIENT')}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="SERVER">SERVER (ff_srv_)</option>
            <option value="CLIENT">CLIENT (ff_cli_)</option>
          </select>
          <button
            type="submit"
            disabled={createKeyMutation.isPending}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Generate Key
          </button>
        </form>

        {keysQuery.isLoading ? (
          <LoadingState label="Loading SDK keys..." />
        ) : (keysQuery.data?.sdkKeys ?? []).length === 0 ? (
          <p className="text-sm text-slate-400">No SDK keys generated for this environment yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 border rounded-lg">
            {keysQuery.data!.sdkKeys.map((k) => (
              <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <div className="flex items-center gap-2 font-medium text-slate-900">
                    {k.name}
                    <Badge variant={k.keyType === 'SERVER' ? 'indigo' : 'sky'}>{k.keyType}</Badge>
                    <Badge variant={k.isActive ? 'emerald' : 'rose'}>
                      {k.isActive ? 'Active' : 'Revoked'}
                    </Badge>
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500">
                    {k.keyPrefix}••••••••
                    {k.expiresAt && ` · expires ${new Date(k.expiresAt).toLocaleString()}`}
                  </div>
                </div>
                {k.isActive && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => rotateKeyMutation.mutate(k.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Rotate (24h grace)
                    </button>
                    <button
                      onClick={() => revokeKeyMutation.mutate(k.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Revoke
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Environment Webhooks */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Webhook className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-semibold text-slate-900">Environment Change Webhooks</h2>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createWebhookMutation.mutate();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            required
            value={whName}
            onChange={(e) => setWhName(e.target.value)}
            placeholder="Slack Release Channel"
            className="w-52 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="url"
            required
            value={whUrl}
            onChange={(e) => setWhUrl(e.target.value)}
            placeholder="https://hooks.example.com/services/..."
            className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
          />
          <button
            type="submit"
            disabled={createWebhookMutation.isPending}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Add Webhook
          </button>
        </form>

        {(webhooksQuery.data?.webhooks ?? []).length === 0 ? (
          <p className="text-sm text-slate-400">No webhooks configured for {activeEnv.name}.</p>
        ) : (
          <div className="divide-y divide-slate-100 border rounded-lg">
            {webhooksQuery.data!.webhooks.map((w) => (
              <div key={w.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <div className="font-medium text-slate-900">{w.name}</div>
                  <div className="font-mono text-xs text-slate-500">{w.targetUrl}</div>
                </div>
                <button
                  onClick={() => deleteWebhookMutation.mutate(w.id)}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
