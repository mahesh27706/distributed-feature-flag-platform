import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { FeatureFlagClient, computeDeterministicBucket, sha256Hex } from '../src';

describe('SDK SHA-256 & deterministic bucketing parity', () => {
  it('matches Node crypto sha256 identically for empty, ASCII, and UTF-8 inputs', () => {
    const inputs = [
      '',
      'new_checkout:v1:customer_1001',
      'checkout_banner:salt_2:user_with_unicode_🚀_भारत',
      'a'.repeat(200)
    ];

    for (const input of inputs) {
      const expected = crypto.createHash('sha256').update(input).digest('hex');
      expect(sha256Hex(input)).toBe(expected);
    }

    const bucket = computeDeterministicBucket('new_checkout', 'v1', 'customer_1001');
    expect(bucket).toBeGreaterThanOrEqual(0);
    expect(bucket).toBeLessThan(10000);
  });
});

describe('FeatureFlagClient (remote & local modes)', () => {
  it('evaluates typed flags remotely and merges defaultContext', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect((init?.headers as Record<string, string>)['X-SDK-Key']).toBe('ff_srv_test_123');

      if (url.endsWith('/api/v1/evaluate')) {
        const body = JSON.parse(String(init?.body));
        if (body.flagKey === 'new_checkout') {
          expect(body.context.userId).toBe('customer_1001');
          expect(body.context.attributes).toEqual({ appVersion: '2.5.0', plan: 'premium' });
          return new Response(
            JSON.stringify({
              flagKey: 'new_checkout',
              value: true,
              reason: 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED',
              configVersion: 4
            }),
            { status: 200 }
          );
        }
        if (body.flagKey === 'banner_text') {
          return new Response(
            JSON.stringify({
              flagKey: 'banner_text',
              value: 'Express Checkout',
              reason: 'ROLLOUT_INCLUDED',
              configVersion: 4
            }),
            { status: 200 }
          );
        }
        if (body.flagKey === 'max_retries') {
          return new Response(
            JSON.stringify({
              flagKey: 'max_retries',
              value: 3,
              reason: 'ROLLOUT_INCLUDED',
              configVersion: 4
            }),
            { status: 200 }
          );
        }
        if (body.flagKey === 'ui_theme') {
          return new Response(
            JSON.stringify({
              flagKey: 'ui_theme',
              value: { accent: 'emerald', compact: true },
              reason: 'ROLLOUT_INCLUDED',
              configVersion: 4
            }),
            { status: 200 }
          );
        }
      }

      if (url.endsWith('/api/v1/evaluate/batch')) {
        return new Response(
          JSON.stringify({
            results: [
              { flagKey: 'new_checkout', value: true, reason: 'ROLLOUT_INCLUDED', configVersion: 4 }
            ]
          }),
          { status: 200 }
        );
      }

      return new Response('Not found', { status: 404 });
    });

    const client = new FeatureFlagClient({
      sdkKey: 'ff_srv_test_123',
      baseUrl: 'http://localhost:3000',
      mode: 'remote',
      defaultContext: { attributes: { appVersion: '2.5.0' } },
      fetchImpl: mockFetch as unknown as typeof fetch
    });

    await client.initialize();

    expect(
      await client.getBooleanValue('new_checkout', false, {
        userId: 'customer_1001',
        attributes: { plan: 'premium' }
      })
    ).toBe(true);
    expect(await client.getStringValue('banner_text', 'Standard')).toBe('Express Checkout');
    expect(await client.getNumberValue('max_retries', 1)).toBe(3);
    expect(await client.getJsonValue('ui_theme', { accent: 'blue' })).toEqual({
      accent: 'emerald',
      compact: true
    });
    // Type mismatch returns safe fallback
    expect(await client.getBooleanValue('banner_text', false)).toBe(false);

    const batch = await client.evaluateBatch([{ flagKey: 'new_checkout', fallbackValue: false }]);
    expect(batch).toHaveLength(1);
    expect(batch[0].value).toBe(true);
  });

  it('returns fallback safely on network failure or HTTP 500 without throwing', async () => {
    const warnings: Array<{ message: string; meta?: Record<string, unknown> }> = [];
    const failingFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });

    const client = new FeatureFlagClient({
      sdkKey: 'ff_srv_secret_should_not_log',
      mode: 'remote',
      logger: {
        warn: (message, meta) => warnings.push({ message, meta })
      },
      fetchImpl: failingFetch as unknown as typeof fetch
    });

    const details = await client.getEvaluationDetails('new_checkout', false, {
      userId: 'customer_1001'
    });
    expect(details.value).toBe(false);
    expect(details.reason).toBe('ERROR_FALLBACK');
    expect(warnings.length).toBeGreaterThan(0);
    expect(JSON.stringify(warnings)).not.toContain('ff_srv_secret_should_not_log');
  });

  it('initializes local snapshot, evaluates locally without extra requests, and rejects stale versions', async () => {
    let snapshotVersion = 5;
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/sdk/config')) {
        return new Response(
          JSON.stringify({
            environmentKey: 'production',
            projectKey: 'shopsphere-web',
            configVersion: snapshotVersion,
            generatedAt: new Date().toISOString(),
            flags: [
              {
                id: 1,
                flagKey: 'new_checkout',
                flagType: 'BOOLEAN',
                defaultValue: false,
                enabledValue: true,
                isEnabled: true,
                rolloutPercentage: 100,
                rolloutSalt: 'v1',
                targetingRules: {
                  operator: 'AND',
                  rules: [
                    { attribute: 'plan', operator: 'EQUALS', value: 'premium' },
                    { attribute: 'group', operator: 'IN_GROUP', value: 'beta_testers' }
                  ]
                },
                prerequisiteFlagId: null,
                configVersion: 5
              },
              {
                id: 2,
                flagKey: 'one_click_checkout',
                flagType: 'BOOLEAN',
                defaultValue: false,
                enabledValue: true,
                isEnabled: true,
                rolloutPercentage: 100,
                rolloutSalt: 'v1',
                targetingRules: null,
                prerequisiteFlagId: 1,
                configVersion: 5
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response('Unexpected call', { status: 500 });
    });

    const client = new FeatureFlagClient({
      sdkKey: 'ff_srv_local_123',
      mode: 'local',
      fetchImpl: mockFetch as unknown as typeof fetch
    });

    await client.initialize();
    expect(client.getConfigVersion()).toBe(5);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Local evaluation succeeds with zero extra HTTP requests
    const eligible = await client.getEvaluationDetails('one_click_checkout', false, {
      userId: 'customer_1001',
      attributes: { plan: 'premium' },
      groupKeys: ['beta_testers']
    });
    expect(eligible.value).toBe(true);
    expect(eligible.reason).toBe('ROLLOUT_INCLUDED');

    const ineligible = await client.getEvaluationDetails('one_click_checkout', false, {
      userId: 'customer_1002',
      attributes: { plan: 'free' }
    });
    expect(ineligible.value).toBe(false);
    expect(ineligible.reason).toBe('PREREQUISITE_NOT_MET');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Older version snapshot is ignored
    snapshotVersion = 3;
    const updated = await client.refreshConfig();
    expect(updated).toBe(false);
    expect(client.getConfigVersion()).toBe(5);
    client.close();
  });

  it('handles 304 Not Modified responses and SSE config_updated stream refreshes', async () => {
    let serverVersion = 1;
    let callCount = 0;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes('/api/v1/sdk/config')) {
        callCount += 1;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        if (headers['If-None-Match'] === `"v${serverVersion}"`) {
          return new Response(null, { status: 304, headers: { ETag: `"v${serverVersion}"` } });
        }

        return new Response(
          JSON.stringify({
            environmentKey: 'production',
            projectKey: 'shopsphere-web',
            configVersion: serverVersion,
            generatedAt: new Date().toISOString(),
            flags: [
              {
                id: 1,
                flagKey: 'new_checkout',
                flagType: 'BOOLEAN',
                defaultValue: false,
                enabledValue: true,
                isEnabled: serverVersion >= 2,
                rolloutPercentage: 100,
                rolloutSalt: 'v1',
                targetingRules: null,
                prerequisiteFlagId: null,
                configVersion: serverVersion
              }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.endsWith('/api/v1/sdk/stream')) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const enc = new TextEncoder();
            controller.enqueue(enc.encode('event: connected\ndata: {"configVersion":1}\n\n'));
            setTimeout(() => {
              serverVersion = 2;
              controller.enqueue(enc.encode('event: config_updated\ndata: {"configVersion":2}\n\n'));
              controller.close();
            }, 20);
          }
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        });
      }

      return new Response('Not found', { status: 404 });
    });

    const client = new FeatureFlagClient({
      sdkKey: 'ff_srv_stream_123',
      mode: 'local',
      stream: true,
      fetchImpl: mockFetch as unknown as typeof fetch
    });

    await client.initialize();
    expect(client.getConfigVersion()).toBe(1);
    expect(await client.getBooleanValue('new_checkout', false)).toBe(false);

    // Polling while unchanged returns false (304 Not Modified)
    expect(await client.refreshConfig()).toBe(false);
    expect(callCount).toBe(2);

    // Wait briefly for SSE config_updated event to trigger refresh to v2
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(client.getConfigVersion()).toBe(2);
    expect(await client.getBooleanValue('new_checkout', false)).toBe(true);

    client.close();
  });

  it('tracks separated EXPOSURE and CONVERSION events and flushes them safely', async () => {
    const sentBatches: Array<Array<Record<string, unknown>>> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/telemetry/events')) {
        const body = JSON.parse(String(init?.body)) as { events: Array<Record<string, unknown>> };
        sentBatches.push(body.events);
        return new Response(JSON.stringify({ accepted: body.events.length, deduplicated: 0 }), {
          status: 202
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new FeatureFlagClient({
      sdkKey: 'ff_srv_tel_123',
      mode: 'remote',
      defaultContext: { userId: 'customer_1001' },
      fetchImpl: mockFetch as unknown as typeof fetch
    });

    client.trackExposure('new_checkout', true, undefined, 'sess_01');
    client.trackConversion('checkout_completed', undefined, { orderTotal: 1499 }, 'new_checkout', 'sess_01');

    const flushed = await client.flushTelemetry();
    expect(flushed).toBe(true);
    expect(sentBatches).toHaveLength(1);
    expect(sentBatches[0]).toHaveLength(2);
    expect(sentBatches[0][0].eventType).toBe('EXPOSURE');
    expect(sentBatches[0][0].sdkName).toBe('@ff-platform/sdk-js');
    expect(sentBatches[0][1].eventType).toBe('CONVERSION');
    expect(sentBatches[0][1].eventName).toBe('checkout_completed');

    client.close();
  });
});
