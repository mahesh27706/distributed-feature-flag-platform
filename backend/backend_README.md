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
  - `projects/` — projects, environments, and scoped SDK keys with rotation grace windows
  - `groups/` — reusable targeting cohorts (`user_groups` & `group_memberships`)
  - `flags/` — typed feature flags, targeting rule schemas, prerequisites, staleness metadata, production kill-switch safety, rollout history, and environment promotion preview/apply
  - `evaluation/` — deterministic SHA-256 rollout & targeting engine, SDK `/evaluate` + `/evaluate/batch`, debug playground trace API, and evaluation history
  - `audit/` — paginated organization audit history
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
- `GET/POST /api/v1/organizations/:orgId/projects`, `GET/PATCH /api/v1/organizations/:orgId/projects/:projectId`
- `POST /api/v1/organizations/:orgId/projects/:projectId/environments`
- `GET/POST /api/v1/organizations/:orgId/projects/:projectId/environments/:environmentId/sdk-keys`, `POST .../rotate`, `DELETE .../:keyId`
- `GET/POST /api/v1/organizations/:orgId/projects/:projectId/groups`, `GET/POST/DELETE .../groups/:groupId/members`
- `GET/POST /api/v1/organizations/:orgId/environments/:environmentId/flags`
- `GET/PATCH/DELETE /api/v1/organizations/:orgId/flags/:flagId`, `POST .../toggle`, `GET .../rollouts`
- `POST /api/v1/organizations/:orgId/projects/:projectId/promote/preview`, `POST .../promote/apply`
- `POST /api/v1/evaluate`, `POST /api/v1/evaluate/batch` (SDK-key authenticated)
- `POST /api/v1/organizations/:orgId/flags/:flagId/evaluate`, `GET .../evaluations`
- `GET /api/v1/organizations/:orgId/audit-logs`
