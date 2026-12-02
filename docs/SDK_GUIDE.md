# JavaScript / TypeScript SDK Guide

The `@ff-platform/sdk-js` package lets Node.js and browser TypeScript/JavaScript applications evaluate feature flags safely with typed fallbacks.

## Installation (Workspace)

Inside this monorepo, the SDK lives at `sdk/javascript` (`@ff-platform/sdk-js`).

## Quick Start

```ts
import { FeatureFlagClient } from '@ff-platform/sdk-js';

const client = new FeatureFlagClient({
  sdkKey: process.env.FEATURE_FLAG_SDK_KEY!,
  baseUrl: 'http://localhost:3000',
  mode: 'local', // 'remote' evaluates via POST /api/v1/evaluate; 'local' caches GET /api/v1/sdk/config
  refreshIntervalMs: 30_000, // Conditional polling using ETag / sinceVersion (304 Not Modified when unchanged)
  stream: true // Optional SSE listener (/api/v1/sdk/stream) for near-instant config updates
});

await client.initialize();

const useNewCheckout = await client.getBooleanValue('new_checkout', false, {
  userId: 'customer_1001',
  attributes: {
    plan: 'premium',
    country: 'India'
  }
});

if (useNewCheckout) {
  // Run redesigned checkout flow
} else {
  // Run existing checkout flow
}
```

## Typed Methods

- `getBooleanValue(flagKey, fallbackValue, context?)`
- `getStringValue(flagKey, fallbackValue, context?)`
- `getNumberValue(flagKey, fallbackValue, context?)`
- `getJsonValue<T>(flagKey, fallbackValue, context?)`
- `getEvaluationDetails(flagKey, fallbackValue, context?)` -> returns `{ flagKey, value, reason, configVersion }`
- `evaluateBatch(flags, context?)`
- `trackExposure(flagKey, value, context?, sessionId?)` — sends separated exposure events
- `trackConversion(eventName, context?, properties?, flagKey?, sessionId?)` — sends conversion events
- `flushTelemetry()` — flushes buffered telemetry events to `/api/v1/telemetry/events`

## Resilience & Security

- **Safe fallbacks:** If the platform API is unreachable, times out (`timeoutMs`, default `2000ms`), or the flag type mismatches the requested accessor, the SDK returns `fallbackValue` without throwing.
- **Key scoping:** Use `SERVER` keys (`ff_srv_...`) only on backend servers. Use `CLIENT` keys (`ff_cli_...`) in browser apps. Never log SDK keys.
- **Graceful shutdown:** Call `client.close()` on application shutdown to stop background refresh timers.
