import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Play, Plus, Save, Trash2, XCircle } from 'lucide-react';
import { Badge, Card, ErrorBanner, LoadingState } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import {
  EvaluationTraceResult,
  FeatureFlagItem,
  FlagRolloutItem,
  TargetingOperator,
  TargetingRule,
  UserGroupItem
} from '../types/api';

const OPERATORS: TargetingOperator[] = [
  'EQUALS',
  'NOT_EQUALS',
  'IN',
  'NOT_IN',
  'CONTAINS',
  'GREATER_THAN',
  'LESS_THAN',
  'IN_GROUP'
];

export function FlagDetailPage() {
  const { flagId } = useParams();
  const { activeOrg, activeProject, activeEnv, refreshWorkspace } = useWorkspace();
  const queryClient = useQueryClient();
  const canWrite = activeOrg?.role === 'ADMIN' || activeOrg?.role === 'DEVELOPER';

  const [isEnabled, setIsEnabled] = useState(false);
  const [rolloutPct, setRolloutPct] = useState(0);
  const [combOperator, setCombOperator] = useState<'AND' | 'OR'>('AND');
  const [rules, setRules] = useState<Array<{ attribute: string; operator: TargetingOperator; rawValue: string }>>([]);
  const [prereqId, setPrereqId] = useState<string>('');
  const [isPermanent, setIsPermanent] = useState(false);
  const [changeReason, setChangeReason] = useState('');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Evaluation Playground state
  const [testUserId, setTestUserId] = useState('customer_1001');
  const [testAttrsRaw, setTestAttrsRaw] = useState('{\n  "plan": "premium",\n  "country": "India"\n}');
  const [testGroupsRaw, setTestGroupsRaw] = useState('');
  const [evalResult, setEvalResult] = useState<EvaluationTraceResult | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const flagQuery = useQuery({
    queryKey: ['flag-detail', activeOrg?.id, flagId],
    enabled: Boolean(activeOrg && flagId),
    queryFn: () =>
      apiRequest<{ flag: FeatureFlagItem }>(`/organizations/${activeOrg!.id}/flags/${flagId}`)
  });

  const rolloutsQuery = useQuery({
    queryKey: ['flag-rollouts', activeOrg?.id, flagId],
    enabled: Boolean(activeOrg && flagId),
    queryFn: () =>
      apiRequest<{ rollouts: FlagRolloutItem[] }>(
        `/organizations/${activeOrg!.id}/flags/${flagId}/rollouts`
      )
  });

  const envFlagsQuery = useQuery({
    queryKey: ['flags', activeOrg?.id, activeEnv?.id, false],
    enabled: Boolean(activeOrg && activeEnv),
    queryFn: () =>
      apiRequest<{ flags: FeatureFlagItem[] }>(
        `/organizations/${activeOrg!.id}/environments/${activeEnv!.id}/flags`
      )
  });

  const groupsQuery = useQuery({
    queryKey: ['groups', activeOrg?.id, activeProject?.id],
    enabled: Boolean(activeOrg && activeProject),
    queryFn: () =>
      apiRequest<{ groups: UserGroupItem[] }>(
        `/organizations/${activeOrg!.id}/projects/${activeProject!.id}/groups`
      )
  });

  useEffect(() => {
    const f = flagQuery.data?.flag;
    if (!f) return;
    setIsEnabled(f.isEnabled);
    setRolloutPct(f.rolloutPercentage);
    setPrereqId(f.prerequisiteFlagId ? String(f.prerequisiteFlagId) : '');
    setIsPermanent(f.isPermanent);
    if (f.targetingRules) {
      setCombOperator(f.targetingRules.operator);
      setRules(
        f.targetingRules.rules.map((r) => ({
          attribute: r.attribute,
          operator: r.operator,
          rawValue: Array.isArray(r.value) ? r.value.join(', ') : String(r.value)
        }))
      );
    } else {
      setCombOperator('AND');
      setRules([]);
    }
  }, [flagQuery.data?.flag]);

  const parseRuleValue = (op: TargetingOperator, raw: string): TargetingRule['value'] => {
    if (op === 'IN' || op === 'NOT_IN') {
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (op === 'GREATER_THAN' || op === 'LESS_THAN') {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`Operator ${op} requires a number`);
      return n;
    }
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return raw;
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const builtRules: TargetingRule[] = rules.map((r) => ({
        attribute: r.operator === 'IN_GROUP' ? 'group' : r.attribute.trim(),
        operator: r.operator,
        value: parseRuleValue(r.operator, r.rawValue)
      }));

      return apiRequest<{ flag: FeatureFlagItem }>(
        `/organizations/${activeOrg!.id}/flags/${flagId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            isEnabled,
            rolloutPercentage: rolloutPct,
            prerequisiteFlagId: prereqId ? Number(prereqId) : null,
            isPermanent,
            targetingRules: builtRules.length > 0 ? { operator: combOperator, rules: builtRules } : null,
            changeReason: changeReason.trim() || undefined
          })
        }
      );
    },
    onSuccess: async () => {
      setSaveError(null);
      setSaveMessage('Configuration saved and version incremented.');
      setChangeReason('');
      await queryClient.invalidateQueries({ queryKey: ['flag-detail'] });
      await queryClient.invalidateQueries({ queryKey: ['flag-rollouts'] });
      await refreshWorkspace();
    },
    onError: (err) => {
      setSaveMessage(null);
      setSaveError(err instanceof Error ? err.message : 'Failed to update flag');
    }
  });

  const playgroundMutation = useMutation({
    mutationFn: async () => {
      const attrs = testAttrsRaw.trim() ? JSON.parse(testAttrsRaw) : {};
      const groupKeys = testGroupsRaw
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);

      return apiRequest<EvaluationTraceResult>(
        `/organizations/${activeOrg!.id}/flags/${flagId}/evaluate`,
        {
          method: 'POST',
          body: JSON.stringify({
            dryRun: true,
            context: {
              userId: testUserId.trim() || undefined,
              attributes: attrs,
              groupKeys: groupKeys.length > 0 ? groupKeys : undefined
            }
          })
        }
      );
    },
    onSuccess: (res) => {
      setEvalError(null);
      setEvalResult(res);
    },
    onError: (err) => {
      setEvalError(err instanceof Error ? err.message : 'Invalid evaluation context');
    }
  });

  if (flagQuery.isLoading) return <LoadingState label="Loading flag configuration..." />;
  if (flagQuery.isError || !flagQuery.data) {
    return (
      <ErrorBanner
        message={flagQuery.error instanceof Error ? flagQuery.error.message : 'Flag not found'}
      />
    );
  }

  const flag = flagQuery.data.flag;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/flags"
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Feature Flags
          </Link>
          <div className="mt-1 flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">{flag.name}</h1>
            <Badge variant="sky">{flag.flagType}</Badge>
            <Badge variant={flag.isEnabled ? 'emerald' : 'slate'}>
              {flag.isEnabled ? 'Enabled' : 'Disabled'}
            </Badge>
            <span className="text-xs font-mono text-slate-500">v{flag.configVersion}</span>
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-500">{flag.flagKey}</div>
        </div>
      </div>

      {saveError && <ErrorBanner message={saveError} onDismiss={() => setSaveError(null)} />}
      {saveMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {saveMessage}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left: Rule Builder & Rollout Config */}
        <div className="space-y-6 lg:col-span-3">
          <Card className="p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">Rollout &amp; Targeting Rules</h2>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-slate-50 p-3.5 border border-slate-200">
              <div>
                <div className="text-sm font-medium text-slate-800">Flag State</div>
                <div className="text-xs text-slate-500">
                  Off returns <code className="font-mono">{JSON.stringify(flag.defaultValue)}</code>;
                  On evaluates targeting &amp; rollout toward{' '}
                  <code className="font-mono">{JSON.stringify(flag.enabledValue)}</code>.
                </div>
              </div>
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => setIsEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  isEnabled ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    isEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between text-sm">
                <label className="font-medium text-slate-700">Percentage Rollout</label>
                <span className="font-mono font-semibold text-indigo-700 tabular-nums">
                  {rolloutPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={!canWrite}
                value={rolloutPct}
                onChange={(e) => setRolloutPct(Number(e.target.value))}
                className="mt-2 w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700">Prerequisite Flag</label>
                <select
                  disabled={!canWrite}
                  value={prereqId}
                  onChange={(e) => setPrereqId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">None</option>
                  {(envFlagsQuery.data?.flags ?? [])
                    .filter((f) => f.id !== flag.id)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.flagKey}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={isPermanent}
                    onChange={(e) => setIsPermanent(e.target.checked)}
                  />
                  Permanent flag (exempt from stale alerts)
                </label>
              </div>
            </div>

            {/* Targeting Rule Builder */}
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-800">Targeting Rules</span>
                  <select
                    disabled={!canWrite}
                    value={combOperator}
                    onChange={(e) => setCombOperator(e.target.value as 'AND' | 'OR')}
                    className="rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold"
                  >
                    <option value="AND">Match ALL (AND)</option>
                    <option value="OR">Match ANY (OR)</option>
                  </select>
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() =>
                      setRules((prev) => [
                        ...prev,
                        { attribute: 'plan', operator: 'EQUALS', rawValue: 'premium' }
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Rule
                  </button>
                )}
              </div>

              {rules.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No targeting rules — rollout applies to all evaluated users.
                </p>
              ) : (
                <div className="space-y-2">
                  {rules.map((rule, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        disabled={!canWrite || rule.operator === 'IN_GROUP'}
                        value={rule.operator === 'IN_GROUP' ? 'group' : rule.attribute}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx].attribute = e.target.value;
                          setRules(next);
                        }}
                        placeholder="attribute"
                        className="col-span-4 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                      />
                      <select
                        disabled={!canWrite}
                        value={rule.operator}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx].operator = e.target.value as TargetingOperator;
                          setRules(next);
                        }}
                        className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                      >
                        {OPERATORS.map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>

                      {rule.operator === 'IN_GROUP' && (groupsQuery.data?.groups.length ?? 0) > 0 ? (
                        <select
                          disabled={!canWrite}
                          value={rule.rawValue}
                          onChange={(e) => {
                            const next = [...rules];
                            next[idx].rawValue = e.target.value;
                            setRules(next);
                          }}
                          className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs"
                        >
                          <option value="">Select group...</option>
                          {groupsQuery.data?.groups.map((g) => (
                            <option key={g.id} value={g.groupKey}>
                              {g.groupKey}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          disabled={!canWrite}
                          value={rule.rawValue}
                          onChange={(e) => {
                            const next = [...rules];
                            next[idx].rawValue = e.target.value;
                            setRules(next);
                          }}
                          placeholder={
                            rule.operator === 'IN' || rule.operator === 'NOT_IN'
                              ? 'India, Singapore'
                              : 'value'
                          }
                          className="col-span-4 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                        />
                      )}

                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                          className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canWrite && (
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                <input
                  type="text"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder="Change reason (required when disabling in Production)"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={saveMutation.isPending}
                  onClick={() => saveMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {saveMutation.isPending ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            )}
          </Card>

          {/* Rollout History */}
          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900">Rollout &amp; Version History</h2>
            <div className="mt-3 space-y-2.5">
              {(rolloutsQuery.data?.rollouts ?? []).length === 0 ? (
                <p className="text-sm text-slate-500">No rollout history recorded yet.</p>
              ) : (
                rolloutsQuery.data!.rollouts.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-indigo-700">
                        v{r.configVersion}
                      </span>{' '}
                      · {r.previousEnabled ? 'On' : 'Off'} ({r.previousPercentage}%) →{' '}
                      <strong>
                        {r.newEnabled ? 'On' : 'Off'} ({r.newPercentage}%)
                      </strong>
                      {r.changeReason && (
                        <div className="mt-0.5 text-slate-600">Reason: {r.changeReason}</div>
                      )}
                    </div>
                    <span className="text-slate-400">
                      {new Date(r.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        {/* Right: Evaluation Debug Playground */}
        <div className="lg:col-span-2">
          <Card className="p-5 space-y-4 sticky top-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Evaluation Playground</h2>
              <p className="text-xs text-slate-500">
                Dry-run test how this flag evaluates for any user context (does not affect live
                metrics).
              </p>
            </div>

            {evalError && <ErrorBanner message={evalError} onDismiss={() => setEvalError(null)} />}

            <div>
              <label className="block text-xs font-medium text-slate-700">User ID</label>
              <input
                type="text"
                value={testUserId}
                onChange={(e) => setTestUserId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Attributes (JSON)
              </label>
              <textarea
                rows={4}
                value={testAttrsRaw}
                onChange={(e) => setTestAttrsRaw(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Group Keys Override (comma-separated)
              </label>
              <input
                type="text"
                value={testGroupsRaw}
                onChange={(e) => setTestGroupsRaw(e.target.value)}
                placeholder="beta_testers"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs"
              />
            </div>

            <button
              type="button"
              onClick={() => playgroundMutation.mutate()}
              disabled={playgroundMutation.isPending}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Play className="h-4 w-4" /> Test Evaluate
            </button>

            {evalResult && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">Returned Value</span>
                  <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono font-bold text-indigo-800">
                    {JSON.stringify(evalResult.value)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600">Reason</span>
                  <Badge variant="sky">{evalResult.reason}</Badge>
                </div>
                {evalResult.trace.rollout && (
                  <div className="flex items-center justify-between tabular-nums">
                    <span className="font-medium text-slate-600">Hash Bucket</span>
                    <span className="font-mono text-slate-800">
                      {evalResult.trace.rollout.bucket ?? '—'} / 10000 (threshold{' '}
                      {evalResult.trace.rollout.threshold})
                    </span>
                  </div>
                )}

                {evalResult.trace.targetingEvaluated && (
                  <div className="border-t border-slate-200 pt-2 space-y-1.5">
                    <div className="font-semibold text-slate-700">
                      Targeting ({evalResult.trace.targetingEvaluated.operator}):
                    </div>
                    {evalResult.trace.targetingEvaluated.ruleResults.map((rr, i) => (
                      <div key={i} className="flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-700">
                          {rr.attribute} {rr.operator} {JSON.stringify(rr.expected)}
                        </span>
                        {rr.matched ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
