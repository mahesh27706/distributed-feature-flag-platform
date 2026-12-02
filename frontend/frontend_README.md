# Frontend (`@ff-platform/frontend`)

React + TypeScript + Vite + Tailwind CSS + Recharts control plane dashboard for the Distributed Feature Flag & Telemetry Platform.

## Pages & Capabilities
- **Authentication:** Sign in / workspace registration + automatic JWT refresh token rotation.
- **Org Intelligence (`/org/insights`):** Workforce breakdown, active/stale flag inventory, release velocity, end-user reach, top contributors, and per-project health table.
- **App & Project Health (`/projects/insights`):** Separated Evaluations vs Exposures vs Conversions timeseries chart, active SDK client versions, stale-flag cleanup candidates, and Flag Funnel Matrix.
- **Feature Flags (`/flags`, `/flags/:flagId`):** Presets, rollout slider, visual targeting rule builder (`AND`/`OR`, all 8 operators, `IN_GROUP`), prerequisite selector, **Production Kill-Switch confirmation modal**, **Environment Promotion diff preview/apply**, and **Evaluation Playground** with rule + hash-bucket trace.
- **User Groups (`/groups`):** Manage cohorts and end-user attributes.
- **SDK Keys & Webhooks (`/sdk-keys`):** Generate/rotate/revoke `SERVER` & `CLIENT` SDK keys and manage environment webhooks.
- **Team & Audit History (`/team-audit`):** RBAC member management (`ADMIN`/`DEVELOPER`/`VIEWER`) and filterable audit logs.

## Commands (from repository root)
```powershell
npm run dev:frontend
npm run typecheck --workspace=frontend
npm run test --workspace=frontend
npm run build --workspace=frontend
```
