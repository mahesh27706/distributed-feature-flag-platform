# Backend

Node.js + TypeScript + Express modular monolith for the Distributed Feature Flag Platform.

## Structure
- `src/config/` — Zod-validated environment configuration (`env.ts`) and MySQL2 connection pool (`database.ts`).
- `src/common/` — Typed `AppError` hierarchy, Pino structured logger (with secret redaction), `X-Request-Id` tracing, Zod `validate` middleware, JWT/RBAC guards (`auth.ts`), and centralized error handling.
- `src/docs/` — OpenAPI 3.0 specification (`openapi.ts`), served via Swagger UI at `/api/v1/docs`.
- `src/modules/` — Feature modules:
  - `health/` — liveness and readiness probes
  - `auth/` — registration, login, bcrypt password hashing, JWT access tokens, refresh token rotation, logout
  - `organizations/` — multi-tenant organization management and RBAC membership APIs
- `src/scripts/` — Migration and seed runners (`migrate.ts`, `seed.ts`).

## Commands (from repository root)
```powershell
npm install
npm run typecheck
npm test
npm run dev:backend
```

## Implemented Endpoints
- `GET /api/v1/health`, `GET /api/v1/ready`, `GET /api/v1/docs`, `GET /api/v1/openapi.json`
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- `GET/POST /api/v1/organizations`, `GET /api/v1/organizations/:orgId`
- `GET/POST /api/v1/organizations/:orgId/members`, `PATCH/DELETE /api/v1/organizations/:orgId/members/:userId`
