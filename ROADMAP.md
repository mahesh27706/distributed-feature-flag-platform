# Roadmap

Work in dependency order. Each phase should have a demonstrable, tested deliverable before expanding.

## Phase 0 — Project foundation
- [x] Architecture, security, schema, evaluation, and telemetry docs
- [x] Contributors/workflow and GitHub Issue/PR templates
- [x] Connect local folder to GitHub repository and push `main`
**Deliverable:** team can clone, understand, and coordinate.

## Phase 1 — Database
- [x] Organization, platform users, memberships, projects
- [x] Environments, SDK keys, and application users
- [x] Feature flags (typed values, prerequisites, staleness), groups, memberships
- [x] Rollout history, evaluation records, telemetry events, audit logs, and webhooks
- [x] Ordered SQL migrations (`000`–`003`), synthetic ShopSphere seed script, and constraint verification queries
- [x] ER diagram, composite-FK tenant isolation, indexes, and constraints
**Deliverable:** reproducible schema and seed data.

## Phase 2 — Backend foundation
- [x] Node + TypeScript + Express
- [x] Config validation and MySQL connection pool
- [x] Logging, error handling, request validation
- [x] Health/readiness endpoints, API versioning
- [x] OpenAPI documentation and unit tests
**Deliverable:** running API connected to MySQL.

## Phase 3 — Authentication and tenancy
- [x] Registration/provisioning and login
- [x] Password hashing (bcrypt) and short-lived JWT + rotated refresh token strategy
- [x] RBAC (`ADMIN` / `DEVELOPER` / `VIEWER`) and organization-scoped access guards
- [x] Auth, RBAC, and cross-tenant isolation tests
**Deliverable:** protected tenant-safe API.

## Phase 4 — Flag management
- [x] Project/environment APIs & env-to-env promotion diff
- [x] Flag CRUD, typed values, prerequisites, and staleness settings
- [x] Enable/disable kill switch with audit reason prompt
- [x] Configuration versioning and audit history
- [x] Scoped SDK keys & safe key rotation
**Deliverable:** flags managed through API.

## Phase 5 — Evaluation engine
- [x] Evaluation contract and fallback behavior
- [x] Attribute targeting operators & prerequisite checks
- [x] Group targeting
- [x] Deterministic percentage rollout
- [x] Rule precedence, reason codes, and debug evaluation playground API
- [x] Edge-case tests
**Deliverable:** repeatable evaluation decisions.

## Phase 6 — JavaScript/TypeScript SDK
- [x] Initialization and context
- [x] Typed evaluation API
- [x] Config fetching and local evaluation
- [x] Fallback behavior and examples
**Deliverable:** app integrates flags through SDK.

## Phase 7 — Distribution and caching
- [x] Redis cache and version strategy
- [x] Config snapshots and conditional polling (`ETag` / `sinceVersion` `304`)
- [x] SSE updates (`GET /api/v1/sdk/stream` + SDK `stream: true`)
- [x] Invalidation, outage, stale-cache behavior
- [x] Consistency and outage tests
**Deliverable:** efficient config propagation.

## Phase 8 — Telemetry & Org/Project Intelligence
- [x] Evaluation event contract
- [x] Separate evaluation, exposure, conversion
- [x] Ingestion endpoint & SDK metadata tracking
- [x] Org & Project Insights APIs (active users, flag adoption, stale flag detector, team velocity, app traffic)
- [x] Kafka producer/consumer & production change webhooks
- [x] Aggregation, storage, retention
- [x] Failure/backpressure handling
**Deliverable:** reliable event pipeline and analytics APIs.

## Phase 9 — Frontend
- [x] React/TypeScript setup (Vite + Tailwind + TanStack Query + Recharts)
- [x] Auth and organization/project navigation
- [x] Organization Intelligence & Project App Health dashboards
- [x] Environments, flag list/detail, and env promotion diff
- [x] Flag creation/editing, targeting & rollout UI, kill-switch confirmation
- [x] Debug evaluation playground (rule & hash bucket trace)
- [x] Groups, funnel charts, SDK keys, webhooks, audit history
- [x] UI tests
**Deliverable:** platform managed through dashboard.

## Phase 10 — Monitoring and release safety
- [x] Metrics, logs, tracing (Prometheus `/metrics`, Pino, W3C `traceparent`)
- [x] Evaluation latency/error monitoring
- [x] Rollout health indicators and alerts (`GET /flags/:flagId/health`)
- [x] Rollback recommendations
- [x] Automated rollback only with safeguards/tests (`POST /flags/:flagId/rollback`)
**Deliverable:** visibility into release health.

## Phase 11 — Testing and deployment
- [x] Unit, integration/API, UI, and k6 load test scripts
- [x] Dockerfiles (`backend`, `frontend`) and full-stack `docker-compose.yml`
- [x] GitHub Actions CI pipeline (`.github/workflows/ci.yml`)
- [x] Deployment and secret management guide (`docs/DEPLOYMENT.md`)
- [x] Security review and migration process
- [x] Documentation/demo (`README.md`, `shopsphere-checkout.ts`)
**Deliverable:** reproducible, deployable end-to-end project.

## Definition of done
Merged code, relevant tests passing, documentation updated, and feature demonstrable. Planned infrastructure is not claimed as implemented.
