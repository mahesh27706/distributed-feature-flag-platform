import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRightLeft,
  Flag,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal
} from 'lucide-react';
import { Badge, Card, EmptyState, ErrorBanner, LoadingState, Modal } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { FeatureFlagItem, FlagType, PromotionDiffItem } from '../types/api';

type FlagPreset = 'release' | 'kill_switch' | 'ab_string' | 'json_config';

export function FlagsPage() {
  const { activeOrg, activeProject, activeEnv, refreshWorkspace } = useWorkspace();
  const queryClient = useQueryClient();
  const canWrite = activeOrg?.role === 'ADMIN' || activeOrg?.role === 'DEVELOPER';

  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [killSwitchTarget, setKillSwitchTarget] = useState<FeatureFlagItem | null>(null);
  const [killReason, setKillReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  // Create flag form
  const [flagKey, setFlagKey] = useState('');
  const [flagName, setFlagName] = useState('');
  const [flagDesc, setFlagDesc] = useState('');
  const [flagType, setFlagType] = useState<FlagType>('BOOLEAN');
  const [defaultValueRaw, setDefaultValueRaw] = useState('false');
  const [enabledValueRaw, setEnabledValueRaw] = useState('true');
  const [rolloutPct, setRolloutPct] = useState(0);
  const [isEnabled, setIsEnabled] = useState(false);
  const [isPermanent, setIsPermanent] = useState(false);

  // Promotion modal state
  const [sourceEnvId, setSourceEnvId] = useState<number | ''>('');
  const [targetEnvId, setTargetEnvId] = useState<number | ''>('');
  const [promoReason, setPromoReason] = useState('');
  const [promoDiffs, setPromoDiffs] = useState<PromotionDiffItem[] | null>(null);

  const flagsQuery = useQuery({
    queryKey: ['flags', activeOrg?.id, activeEnv?.id, includeArchived],
    enabled: Boolean(activeOrg && activeEnv),
    queryFn: () =>
      apiRequest<{ flags: FeatureFlagItem[] }>(
        `/organizations/${activeOrg!.id}/environments/${activeEnv!.id}/flags?includeArchived=${includeArchived}`
      )
  });

  const applyPreset = (preset: FlagPreset) => {
    if (preset === 'release') {
      setFlagType('BOOLEAN');
      setDefaultValueRaw('false');
      setEnabledValueRaw('true');
      setRolloutPct(10);
      setIsEnabled(true);
      setIsPermanent(false);
    } else if (preset === 'kill_switch') {
      setFlagType('BOOLEAN');
      setDefaultValueRaw('false');
      setEnabledValueRaw('true');
      setRolloutPct(100);
      setIsEnabled(true);
      setIsPermanent(true);
    } else if (preset === 'ab_string') {
      setFlagType('STRING');
      setDefaultValueRaw('control');
      setEnabledValueRaw('variant_a');
      setRolloutPct(50);
      setIsEnabled(true);
      setIsPermanent(false);
    } else {
      setFlagType('JSON');
      setDefaultValueRaw('{"theme":"classic"}');
      setEnabledValueRaw('{"theme":"modern","badge":true}');
      setRolloutPct(25);
      setIsEnabled(true);
      setIsPermanent(false);
    }
  };

  const parseTypedInput = (type: FlagType, raw: string): unknown => {
    if (type === 'BOOLEAN') return raw.trim() === 'true';
    if (type === 'NUMBER') {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error('Number flag values must be finite numbers');
      return n;
    }
    if (type === 'JSON') return JSON.parse(raw);
    return raw;
  };

  const createFlagMutation = useMutation({
    mutationFn: async () => {
      const defaultValue = parseTypedInput(flagType, defaultValueRaw);
      const enabledValue = parseTypedInput(flagType, enabledValueRaw);
      return apiRequest(
        `/organizations/${activeOrg!.id}/environments/${activeEnv!.id}/flags`,
        {
          method: 'POST',
          body: JSON.stringify({
            flagKey,
            name: flagName,
            description: flagDesc || undefined,
            flagType,
            defaultValue,
            enabledValue,
            isEnabled,
            rolloutPercentage: rolloutPct,
            isPermanent
          })
        }
      );
    },
    onSuccess: async () => {
      setCreateOpen(false);
      setFlagKey('');
      setFlagName('');
      setFlagDesc('');
      await queryClient.invalidateQueries({ queryKey: ['flags'] });
      await refreshWorkspace();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to create flag');
    }
  });

  const toggleFlagMutation = useMutation({
    mutationFn: async (input: { flagId: number; isEnabled: boolean; changeReason?: string }) => {
      return apiRequest(`/organizations/${activeOrg!.id}/flags/${input.flagId}/toggle`, {
        method: 'POST',
        body: JSON.stringify({
          isEnabled: input.isEnabled,
          changeReason: input.changeReason
        })
      });
    },
    onSuccess: async () => {
      setKillSwitchTarget(null);
      setKillReason('');
      await queryClient.invalidateQueries({ queryKey: ['flags'] });
      await refreshWorkspace();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Failed to toggle flag');
    }
  });

  const previewPromoMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ diffs: PromotionDiffItem[] }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/promote/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            sourceEnvironmentId: Number(sourceEnvId),
            targetEnvironmentId: Number(targetEnvId)
          })
        }
      ),
    onSuccess: (res) => setPromoDiffs(res.diffs),
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Preview failed')
  });

  const applyPromoMutation = useMutation({
    mutationFn: () =>
      apiRequest(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/promote/apply`,
        {
          method: 'POST',
          body: JSON.stringify({
            sourceEnvironmentId: Number(sourceEnvId),
            targetEnvironmentId: Number(targetEnvId),
            changeReason: promoReason
          })
        }
      ),
    onSuccess: async () => {
      setPromoteOpen(false);
      setPromoDiffs(null);
      setPromoReason('');
      await queryClient.invalidateQueries({ queryKey: ['flags'] });
      await refreshWorkspace();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Promotion failed')
  });

  if (!activeOrg || !activeProject || !activeEnv) {
    return (
      <EmptyState
        title="Select a Project & Environment"
        description="Create a project from the sidebar to start configuring feature flags."
      />
    );
  }

  const handleQuickToggle = (flag: FeatureFlagItem) => {
    setActionError(null);
    if (activeEnv.isProduction && flag.isEnabled) {
      setKillSwitchTarget(flag);
      setKillReason('');
      return;
    }
    toggleFlagMutation.mutate({
      flagId: flag.id,
      isEnabled: !flag.isEnabled,
      changeReason: flag.isEnabled ? 'Disabled via dashboard' : 'Enabled via dashboard'
    });
  };

  const filteredFlags = (flagsQuery.data?.flags ?? []).filter(
    (f) =>
      f.flagKey.toLowerCase().includes(search.toLowerCase()) ||
      f.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Feature Flags</h1>
          <p className="text-sm text-slate-500">
            Managing <span className="font-medium text-slate-700">{activeProject.name}</span> ·{' '}
            <span className="font-medium text-slate-700">{activeEnv.name}</span>
          </p>
        </div>

        {canWrite && (
          <div className="flex items-center gap-2">
            {activeProject.environments.length >= 2 && (
              <button
                onClick={() => {
                  const envs = activeProject.environments;
                  setSourceEnvId(envs[0]?.id ?? '');
                  setTargetEnvId(activeEnv.id !== envs[0]?.id ? activeEnv.id : envs[1]?.id ?? '');
                  setPromoDiffs(null);
                  setPromoteOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowRightLeft className="h-4 w-4" /> Promote Env
              </button>
            )}
            <button
              onClick={() => {
                applyPreset('release');
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" /> Create Flag
            </button>
          </div>
        )}
      </div>

      {actionError && <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search flags by key or name..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600"
          />
          Show archived flags
        </label>
      </div>

      {/* Flags Table */}
      {flagsQuery.isLoading ? (
        <LoadingState label="Loading flags..." />
      ) : flagsQuery.isError ? (
        <ErrorBanner
          message={flagsQuery.error instanceof Error ? flagsQuery.error.message : 'Failed to load flags'}
        />
      ) : filteredFlags.length === 0 ? (
        <EmptyState
          title="No feature flags found"
          description={`Create your first feature flag in ${activeEnv.name} to control releases dynamically.`}
          action={
            canWrite && (
              <button
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" /> Create Flag
              </button>
            )
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Flag</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Rollout</th>
                  <th className="px-4 py-3">Targeting</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3 text-right">State / Kill Switch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFlags.map((flag) => (
                  <tr key={flag.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <Flag className="h-4 w-4 text-indigo-500" />
                        <Link
                          to={`/flags/${flag.id}`}
                          className="font-semibold text-slate-900 hover:text-indigo-600"
                        >
                          {flag.name}
                        </Link>
                        {flag.isStale && (
                          <Badge variant="amber">
                            <AlertTriangle className="mr-1 h-3 w-3" /> Stale
                          </Badge>
                        )}
                        {flag.archivedAt && <Badge variant="slate">Archived</Badge>}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-slate-500">{flag.flagKey}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant="sky">{flag.flagType}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full bg-indigo-600"
                            style={{ width: `${flag.rolloutPercentage}%` }}
                          />
                        </div>
                        <span className="tabular-nums text-xs font-medium text-slate-700">
                          {flag.rolloutPercentage}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {flag.targetingRules
                        ? `${flag.targetingRules.rules.length} rule(s) (${flag.targetingRules.operator})`
                        : 'All contexts'}
                    </td>
                    <td className="px-4 py-3.5 tabular-nums text-xs text-slate-500">
                      v{flag.configVersion}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-3">
                        <Link
                          to={`/flags/${flag.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" /> Configure
                        </Link>
                        <button
                          type="button"
                          disabled={!canWrite || Boolean(flag.archivedAt) || toggleFlagMutation.isPending}
                          onClick={() => handleQuickToggle(flag)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-40 ${
                            flag.isEnabled ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                          aria-label={`Toggle ${flag.flagKey}`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              flag.isEnabled ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Flag Modal */}
      <Modal
        open={createOpen}
        title={`Create Flag in ${activeEnv.name}`}
        onClose={() => setCreateOpen(false)}
        maxWidth="max-w-xl"
      >
        <div className="mb-4 flex flex-wrap gap-2">
          <span className="text-xs font-medium text-slate-500 self-center">Presets:</span>
          {(
            [
              ['release', 'Release Toggle'],
              ['kill_switch', 'Kill Switch'],
              ['ab_string', 'String Variant'],
              ['json_config', 'JSON Config']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyPreset(id)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
            >
              {label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createFlagMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Flag Key</label>
              <input
                type="text"
                required
                pattern="[a-z0-9][a-z0-9_-]{1,99}"
                value={flagKey}
                onChange={(e) => setFlagKey(e.target.value)}
                placeholder="new_checkout"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Display Name</label>
              <input
                type="text"
                required
                value={flagName}
                onChange={(e) => setFlagName(e.target.value)}
                placeholder="Redesigned Checkout"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Type</label>
              <select
                value={flagType}
                onChange={(e) => setFlagType(e.target.value as FlagType)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="BOOLEAN">BOOLEAN</option>
                <option value="STRING">STRING</option>
                <option value="NUMBER">NUMBER</option>
                <option value="JSON">JSON</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Default Value (Off)</label>
              <input
                type="text"
                required
                value={defaultValueRaw}
                onChange={(e) => setDefaultValueRaw(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Enabled Value (On)</label>
              <input
                type="text"
                required
                value={enabledValueRaw}
                onChange={(e) => setEnabledValueRaw(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Initial Rollout: {rolloutPct}%
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={rolloutPct}
                onChange={(e) => setRolloutPct(Number(e.target.value))}
                className="mt-2 w-full"
              />
            </div>
            <div className="space-y-2 pt-3">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                />
                Enable immediately
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isPermanent}
                  onChange={(e) => setIsPermanent(e.target.checked)}
                />
                Permanent flag (never mark stale)
              </label>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <input
              type="text"
              value={flagDesc}
              onChange={(e) => setFlagDesc(e.target.value)}
              placeholder="Optional context for your team"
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
              disabled={createFlagMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              {createFlagMutation.isPending ? 'Creating...' : 'Create Flag'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Production Kill-Switch Reason Modal */}
      <Modal
        open={Boolean(killSwitchTarget)}
        title="Confirm Production Kill Switch"
        onClose={() => setKillSwitchTarget(null)}
      >
        {killSwitchTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              toggleFlagMutation.mutate({
                flagId: killSwitchTarget.id,
                isEnabled: false,
                changeReason: killReason
              });
            }}
            className="space-y-4"
          >
            <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                You are disabling{' '}
                <strong className="font-mono">{killSwitchTarget.flagKey}</strong> in{' '}
                <strong>{activeEnv.name}</strong>. Enter an audit reason for your team timeline.
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Change Reason (required, min 3 chars)
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={killReason}
                onChange={(e) => setKillReason(e.target.value)}
                placeholder="e.g. Checkout 500 error spike after v2.4 deploy"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKillSwitchTarget(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={toggleFlagMutation.isPending}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
              >
                Disable Flag Now
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Environment Promotion Diff Modal */}
      <Modal
        open={promoteOpen}
        title="Promote Flags Across Environments"
        onClose={() => setPromoteOpen(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Source Environment</label>
              <select
                value={sourceEnvId}
                onChange={(e) => {
                  setSourceEnvId(Number(e.target.value));
                  setPromoDiffs(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {activeProject.environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Target Environment</label>
              <select
                value={targetEnvId}
                onChange={(e) => {
                  setTargetEnvId(Number(e.target.value));
                  setPromoDiffs(null);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {activeProject.environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => previewPromoMutation.mutate()}
            disabled={!sourceEnvId || !targetEnvId || sourceEnvId === targetEnvId}
            className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            Preview Config Diff
          </button>

          {promoDiffs && (
            <div className="space-y-3">
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                {promoDiffs.length === 0 ? (
                  <div className="p-4 text-center text-sm text-slate-500">
                    No active flags in source environment.
                  </div>
                ) : (
                  promoDiffs.map((d) => (
                    <div key={d.flagKey} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="font-mono font-medium">{d.flagKey}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">
                          {d.source.isEnabled ? 'On' : 'Off'} ({d.source.rolloutPercentage}%)
                        </span>
                        <Badge
                          variant={
                            d.action === 'CREATE'
                              ? 'emerald'
                              : d.action === 'UPDATE'
                                ? 'amber'
                                : d.action === 'CONFLICT'
                                  ? 'rose'
                                  : 'slate'
                          }
                        >
                          {d.action}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Promotion Reason</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={promoReason}
                  onChange={(e) => setPromoReason(e.target.value)}
                  placeholder="Verified in staging; promoting to production"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPromoteOpen(false)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={promoReason.trim().length < 3 || applyPromoMutation.isPending}
                  onClick={() => applyPromoMutation.mutate()}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  Apply Promotion
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
