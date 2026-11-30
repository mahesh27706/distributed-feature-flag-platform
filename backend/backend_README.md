# Backend

Node.js + TypeScript + Express modular monolith for the Distributed Feature Flag Platform.

## Structure
- `src/config/` — Zod-validated environment configuration (`env.ts`) and MySQL2 connection pool (`database.ts`).
- `src/common/` — Typed `AppError` hierarchy, Pino structured logger (with secret redaction), `X-Request-Id` tracing, Zod `validate` middleware, and centralized error handling.
- `src/docs/` — OpenAPI 3.0 specification (`openapi.ts`), served via Swagger UI at `/api/v1/docs`.
- `src/modules/` — Feature modules (`health/` in Phase 2; `auth/`, `organizations/`, `projects/`, `flags/`, `evaluation/`, `telemetry/` in upcoming phases).
- `src/scripts/` — Migration and seed runners (`migrate.ts`, `seed.ts`).

## Commands (from repository root)
```powershell
npm install
npm run typecheck
npm test
npm run dev:backend
```

## Endpoints (Phase 2)
- `GET /api/v1/health` — Liveness probe.
- `GET /api/v1/ready` — Readiness probe (verifies MySQL 8 connectivity & migration count).
- `GET /api/v1/docs` — Interactive Swagger UI documentation.
- `GET /api/v1/openapi.json` — Raw OpenAPI JSON specification.
