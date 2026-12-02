import { describe, expect, it } from 'vitest';
import {
  computeDeterministicBucket,
  evaluateFlag
} from '../../src/modules/evaluation/engine';
import { FeatureFlagRecord } from '../../src/modules/flags/flags.types';

function makeFlag(overrides: Partial<FeatureFlagRecord> = {}): FeatureFlagRecord {
  const now = new Date().toISOString();
  return {
    id: 1,
    organizationId: 1,
    projectId: 1,
    environmentId: 1,
    flagKey: 'new_checkout',
    name: 'New Checkout',
    description: null,
    flagType: 'BOOLEAN',
    defaultValue: false,
    enabledValue: true,
    isEnabled: true,
    rolloutPercentage: 100,
    rolloutSalt: 'v1',
    targetingRules: null,
    prerequisiteFlagId: null,
    isPermanent: false,
    staleAfterDays: 30,
    isStale: false,
    configVersion: 1,
    archivedAt: null,
    createdBy: 1,
    updatedBy: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

describe('Evaluation Engine (deterministic & rule semantics)', () => {
  it('handles missing, archived, and disabled flags safely', () => {
    const disabled = makeFlag({ id: 1, flagKey: 'disabled_flag', isEnabled: false });
    const archived = makeFlag({
      id: 2,
      flagKey: 'archived_flag',
      archivedAt: new Date().toISOString()
    });
    const flagsByKey = new Map([
      [disabled.flagKey, disabled],
      [archived.flagKey, archived]
    ]);

    const missingRes = evaluateFlag({
      flagKey: 'unknown_flag',
      flagsByKey,
      context: { userId: 'u1' },
      fallbackValue: 'safe_fallback'
    });
    expect(missingRes.value).toBe('safe_fallback');
    expect(missingRes.reason).toBe('FLAG_NOT_FOUND');

    const archivedRes = evaluateFlag({
      flagKey: 'archived_flag',
      flagsByKey,
      context: { userId: 'u1' },
      fallbackValue: 'safe_fallback'
    });
    expect(archivedRes.value).toBe('safe_fallback');
    expect(archivedRes.reason).toBe('FLAG_ARCHIVED');

    const disabledRes = evaluateFlag({
      flagKey: 'disabled_flag',
      flagsByKey,
      context: { userId: 'u1' },
      fallbackValue: true
    });
    expect(disabledRes.value).toBe(false);
    expect(disabledRes.reason).toBe('FLAG_DISABLED');
  });

  it('evaluates targeting operators strictly and rejects missing/mismatched attributes', () => {
    const flag = makeFlag({
      targetingRules: {
        operator: 'AND',
        rules: [
          { attribute: 'plan', operator: 'EQUALS', value: 'premium' },
          { attribute: 'country', operator: 'IN', value: ['India', 'Singapore'] },
          { attribute: 'tier', operator: 'NOT_EQUALS', value: 'blocked' },
          { attribute: 'email', operator: 'CONTAINS', value: '@shopsphere.' },
          { attribute: 'orders', operator: 'GREATER_THAN', value: 2 },
          { attribute: 'group', operator: 'IN_GROUP', value: 'beta_testers' }
        ]
      }
    });
    const flagsByKey = new Map([[flag.flagKey, flag]]);

    const matched = evaluateFlag({
      flagKey: 'new_checkout',
      flagsByKey,
      context: {
        userId: 'customer_1001',
        attributes: {
          plan: 'premium',
          country: 'India',
          tier: 'gold',
          email: 'asha@shopsphere.dev',
          orders: 5
        },
        groupKeys: ['beta_testers']
      },
      fallbackValue: false
    });
    expect(matched.value).toBe(true);
    expect(matched.reason).toBe('TARGETING_MATCH_AND_ROLLOUT_INCLUDED');

    // Missing 'tier' attribute must NOT match NOT_EQUALS
    const missingAttr = evaluateFlag({
      flagKey: 'new_checkout',
      flagsByKey,
      context: {
        userId: 'customer_1001',
        attributes: {
          plan: 'premium',
          country: 'India',
          email: 'asha@shopsphere.dev',
          orders: 5
        },
        groupKeys: ['beta_testers']
      },
      fallbackValue: false
    });
    expect(missingAttr.value).toBe(false);
    expect(missingAttr.reason).toBe('TARGETING_NO_MATCH');

    // Mismatched type (string orders instead of number) must NOT match GREATER_THAN
    const badType = evaluateFlag({
      flagKey: 'new_checkout',
      flagsByKey,
      context: {
        userId: 'customer_1001',
        attributes: {
          plan: 'premium',
          country: 'India',
          tier: 'gold',
          email: 'asha@shopsphere.dev',
          orders: '5'
        },
        groupKeys: ['beta_testers']
      },
      fallbackValue: false
    });
    expect(badType.value).toBe(false);
    expect(badType.reason).toBe('TARGETING_NO_MATCH');
  });

  it('enforces prerequisite flags and protects against circular prerequisite graphs', () => {
    const baseFlag = makeFlag({
      id: 10,
      flagKey: 'new_checkout',
      isEnabled: false
    });
    const dependentFlag = makeFlag({
      id: 11,
      flagKey: 'one_click_checkout',
      prerequisiteFlagId: 10,
      isEnabled: true
    });
    const flagsByKey = new Map([
      [baseFlag.flagKey, baseFlag],
      [dependentFlag.flagKey, dependentFlag]
    ]);

    const blocked = evaluateFlag({
      flagKey: 'one_click_checkout',
      flagsByKey,
      context: { userId: 'u1' },
      fallbackValue: false
    });
    expect(blocked.value).toBe(false);
    expect(blocked.reason).toBe('PREREQUISITE_NOT_MET');

    baseFlag.isEnabled = true;
    const allowed = evaluateFlag({
      flagKey: 'one_click_checkout',
      flagsByKey,
      context: { userId: 'u1' },
      fallbackValue: false
    });
    expect(allowed.value).toBe(true);
    expect(allowed.reason).toBe('ROLLOUT_INCLUDED');

    // Circular reference check
    baseFlag.prerequisiteFlagId = 11;
    const cycleRes = evaluateFlag({
      flagKey: 'one_click_checkout',
      flagsByKey,
      context: { userId: 'u1' },
      fallbackValue: false
    });
    expect(cycleRes.value).toBe(false);
    expect(cycleRes.reason).toBe('PREREQUISITE_NOT_MET');
  });

  it('produces deterministic percentage rollouts and handles 0%, 100%, and missing userId', () => {
    const flag = makeFlag({ rolloutPercentage: 25 });
    const flagsByKey = new Map([[flag.flagKey, flag]]);

    // Missing userId for partial rollout returns MISSING_USER_CONTEXT
    const noUser = evaluateFlag({
      flagKey: 'new_checkout',
      flagsByKey,
      context: {},
      fallbackValue: false
    });
    expect(noUser.value).toBe(false);
    expect(noUser.reason).toBe('MISSING_USER_CONTEXT');

    // Same user evaluates identically across repeated runs
    const bucket = computeDeterministicBucket('new_checkout', 'v1', 'customer_1001');
    const first = evaluateFlag({
      flagKey: 'new_checkout',
      flagsByKey,
      context: { userId: 'customer_1001' },
      fallbackValue: false
    });
    const second = evaluateFlag({
      flagKey: 'new_checkout',
      flagsByKey,
      context: { userId: 'customer_1001' },
      fallbackValue: false
    });
    expect(first.bucket).toBe(bucket);
    expect(first.value).toBe(second.value);
    expect(first.reason).toBe(second.reason);

    // Distribution over 1000 users for 25% should stay close to 25%
    let enabledCount = 0;
    for (let i = 0; i < 1000; i += 1) {
      const r = evaluateFlag({
        flagKey: 'new_checkout',
        flagsByKey,
        context: { userId: `user_${i}` },
        fallbackValue: false
      });
      if (r.value === true) enabledCount += 1;
    }
    expect(enabledCount).toBeGreaterThan(200);
    expect(enabledCount).toBeLessThan(300);

    // 0% always excluded
    flag.rolloutPercentage = 0;
    expect(
      evaluateFlag({
        flagKey: 'new_checkout',
        flagsByKey,
        context: { userId: 'customer_1001' },
        fallbackValue: false
      }).reason
    ).toBe('ROLLOUT_EXCLUDED');
  });
});
