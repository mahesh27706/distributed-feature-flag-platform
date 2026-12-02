# Infrastructure

Docker Compose and deployment configuration for the Distributed Feature Flag Platform.

## Local Development Services (`docker-compose.dev.yml`)

Start Redis 7 locally for configuration snapshot caching & SSE pub/sub:
```powershell
docker compose -f infrastructure/docker-compose.dev.yml up -d redis
```

Check running containers:
```powershell
docker ps
```

Stop Redis (to test MySQL-only fallback resilience, or clean up):
```powershell
docker compose -f infrastructure/docker-compose.dev.yml stop redis
```

Full production Dockerfiles and CI/CD pipelines are added in Phase 11.
