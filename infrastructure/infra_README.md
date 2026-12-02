# Infrastructure

Docker Compose and deployment configuration for the Distributed Feature Flag Platform.

## Local Development Services (`docker-compose.dev.yml`)

Start Redis 7 locally for configuration snapshot caching & SSE pub/sub:
```powershell
docker compose -f infrastructure/docker-compose.dev.yml up -d redis
```

Start Redis + Kafka-compatible broker (for Phase 8 asynchronous telemetry streaming):
```powershell
docker compose -f infrastructure/docker-compose.dev.yml --profile kafka up -d
```

Check running containers:
```powershell
docker ps
```

Stop services:
```powershell
docker compose -f infrastructure/docker-compose.dev.yml --profile kafka stop
```

Full production Dockerfiles and CI/CD pipelines are added in Phase 11.
