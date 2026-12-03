# Distributed Feature Flag & Telemetry Platform

A multi-tenant feature flag management, deterministic evaluation, and separated telemetry platform designed to decouple software deployments from feature releases.

## Implemented Capabilities
- **Control Plane (React + TypeScript + Vite + Tailwind + Recharts):**
  - Multi-tenant authentication (JWT + rotated refresh tokens) and RBAC (`ADMIN`, `DEVELOPER`, `VIEWER`).
  - **Organization Intelligence & Project App Health** dashboards (workforce, release velocity, SDK client tracking, stale-flag detector, and separated Evaluations/Exposures/Conversions funnel charts).
  - Typed flags (`BOOLEAN`, `STRING`, `NUMBER`, `JSON`), visual targeting rule builder (`AND`/`OR`, 8 operators, user cohorts), prerequisites, production kill-switch audit prompts, and environment-to-environment promotion diffs.
  - **In-Dashboard Evaluation Playground** showing rule-by-rule pass/fail traces and SHA-256 hash buckets.
- **Evaluation & Distribution Plane (Node.js + TypeScript + Express + MySQL 8 + Redis 7):**
  - Deterministic SHA-256 percentage bucketing (`0..9999`), scoped `SERVER`/`CLIENT` SDK keys with 24h rotation grace windows, Redis snapshot caching with MySQL fallback, `ETag`/`304` conditional polling, and real-time SSE (`/api/v1/sdk/stream`).
- **JavaScript/TypeScript SDK (`@ff-platform/sdk-js`):**
  - Zero-dependency SDK supporting both remote and local evaluation modes, SSE updates, safe fallbacks, and `trackExposure` / `trackConversion` telemetry.
- **Telemetry, Observability & Guardrails:**
  - Idempotent `EVALUATION`, `EXPOSURE`, and `CONVERSION` ingestion with optional **Kafka** (`kafkajs`) pipeline and signed outbound webhooks.
  - Prometheus `/metrics`, W3C `traceparent` tracing, and safeguarded rollout health/rollback APIs.
  - Full-stack **Docker Compose** and **GitHub Actions CI**.

## Quick Start (Local Dev)
1. Copy `.env.example` to `.env` and fill in your local MySQL credentials.
2. Run `npm install`, `npm run db:migrate`, and `npm run db:seed`.
3. Start backend & frontend:
   ```powershell
   npm run dev:backend
   npm run dev:frontend
   ```
4. Open the dashboard at `http://localhost:5173` and Swagger API docs at `http://localhost:3000/api/v1/docs`.

### ShopSphere storefront demo

With the backend running and database seeded, start the standalone storefront:

```powershell
npm run dev:shopsphere
```

Open `http://localhost:5174`, paste a development SDK key, and switch between
the preset or custom ShopSphere users. Flag changes are picked up through the
SDK configuration stream and re-evaluated for the active user. The demo is
described in [demo-shopsphere/README.md](demo-shopsphere/README.md).

## Full-Stack Docker Compose
```powershell
docker compose up --build -d
```
Then open `http://localhost:8080`.

See [Roadmap](ROADMAP.md), [Architecture](docs/ARCHITECTURE.md), [Development Setup](docs/DEVELOPMENT_SETUP.md), [SDK Guide](docs/SDK_GUIDE.md), and [Deployment Guide](docs/DEPLOYMENT.md).
