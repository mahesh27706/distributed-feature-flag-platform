# JavaScript/TypeScript SDK (`@ff-platform/sdk-js`)

Zero-dependency TypeScript/JavaScript SDK supporting both **remote evaluation** (`POST /api/v1/evaluate`) and **local snapshot evaluation** (`GET /api/v1/sdk/config`).

## Features
- `FeatureFlagClient` initialization, timeout guards, and background config refresh
- Typed flag accessors: `getBooleanValue`, `getStringValue`, `getNumberValue`, `getJsonValue`, `getEvaluationDetails`, `evaluateBatch`
- Deterministic SHA-256 percentage bucketing & targeting rules identical to the backend evaluation engine
- Safe fallback handling on network outages, timeouts, or type mismatches

## Commands
```powershell
npm run build --workspace=@ff-platform/sdk-js
npm run test --workspace=@ff-platform/sdk-js
```

## Run the ShopSphere Example App
1. Start the backend (`npm run dev:backend`).
2. Set your environment's `SERVER` SDK key and run:
```powershell
$env:FEATURE_FLAG_SDK_KEY="ff_srv_..."
npm run example:shopsphere --workspace=@ff-platform/sdk-js
```

See [docs/SDK_GUIDE.md](../../docs/SDK_GUIDE.md) for full documentation.
