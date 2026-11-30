import { describe, expect, it } from 'vitest';
import { computeIsStale } from '../../src/modules/flags/flags.repository';
import { targetingConfigSchema } from '../../src/modules/flags/flags.types';

describe('targetingConfigSchema & staleness helpers', () => {
  it('accepts valid AND/OR targeting rules', () => {
    const parsed = targetingConfigSchema.parse({
      operator: 'AND',
      rules: [
        { attribute: 'plan', operator: 'EQUALS', value: 'premium' },
        { attribute: 'country', operator: 'IN', value: ['India', 'Singapore'] },
        { attribute: 'age', operator: 'GREATER_THAN', value: 18 },
        { attribute: 'group', operator: 'IN_GROUP', value: 'beta_testers' }
      ]
    });

    expect(parsed.rules).toHaveLength(4);
  });

  it('rejects malformed operator/value combinations', () => {
    expect(() =>
      targetingConfigSchema.parse({
        operator: 'AND',
        rules: [{ attribute: 'country', operator: 'IN', value: 'India' }]
      })
    ).toThrow();

    expect(() =>
      targetingConfigSchema.parse({
        operator: 'AND',
        rules: [{ attribute: 'age', operator: 'GREATER_THAN', value: '18' }]
      })
    ).toThrow();

    expect(() =>
      targetingConfigSchema.parse({
        operator: 'AND',
        rules: [{ attribute: 'group', operator: 'IN_GROUP', value: '' }]
      })
    ).toThrow();
  });

  it('computes staleness accurately for permanent, archived, and aged flags', () => {
    const fortyDaysAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();

    expect(computeIsStale(false, null, fortyDaysAgo, 30)).toBe(true);
    expect(computeIsStale(false, null, fiveDaysAgo, 30)).toBe(false);
    expect(computeIsStale(true, null, fortyDaysAgo, 30)).toBe(false);
    expect(computeIsStale(false, fiveDaysAgo, fortyDaysAgo, 30)).toBe(false);
  });
});
