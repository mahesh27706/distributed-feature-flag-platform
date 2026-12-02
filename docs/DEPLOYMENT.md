# Deployment & Operations Guide

## 1. Full-Stack Docker Compose (Recommended Reproducible Setup)

From the repository root, build and launch **MySQL 8**, **Redis 7**, **Backend API**, and **Nginx-served React Dashboard**:

```powershell
docker compose up --build -d
```

Check container status:
```powershell
docker compose ps
```

Open the running services:
- **Dashboard UI:** `http://localhost:8080`
- **Backend API & Swagger Docs:** `http://localhost:3000/api/v1/docs`
- **Readiness Probe:** `http://localhost:3000/api/v1/ready`
- **Prometheus Metrics:** `http://localhost:3000/metrics`

To also run **Prometheus** (`http://localhost:9090`):
```powershell
docker compose --profile monitoring up --build -d
```

To stop and clean up:
```powershell
docker compose down
```

*(Note: `docker-compose.yml` automatically mounts `./database/migrations/` into MySQL's initialization directory on first boot. Never commit production `.env` secrets to Git.)*

---

## 2. Production Security & Secret Checklist

- Set a strong random `JWT_ACCESS_SECRET` (at least 32 characters; backend refuses to start in `production` if left at the dev default).
- Use strong, unique `DB_PASSWORD` and least-privilege MySQL user credentials.
- Terminate TLS (HTTPS) in front of Nginx/load balancer in cloud deployments.
- Rotate `SERVER` SDK keys (`ff_srv_...`) using the 24h grace-period rotation endpoint (`POST .../sdk-keys/:keyId/rotate`).
- Keep `.env` out of Git (`.gitignore` and `.dockerignore` exclude `.env*`).

---

## 3. GitHub Actions CI

Every push and Pull Request to `main` automatically runs [ci.yml](../.github/workflows/ci.yml):
1. `npm ci`
2. `npm run typecheck`
3. `npm run build`
4. `npm test`

---

## 4. Load Testing (`k6`)

With the backend running and a valid `SERVER` SDK key:
```powershell
k6 run -e BASE_URL=http://localhost:3000 -e SDK_KEY=ff_srv_your_key infrastructure/load-test.k6.js
```
