# Development Setup

## Prerequisites
- Git
- Node.js 18+ LTS & npm
- MySQL 8 (local installation or Docker)

## 1. Install Dependencies
From the repository root:
```powershell
npm install
```

## 2. Configure Environment
Copy `.env.example` to `.env` in the repository root and set your local MySQL credentials:
```powershell
Copy-Item .env.example .env
```
Never commit `.env`.

## 3. Initialize & Seed Database
Create the database once in MySQL:
```sql
CREATE DATABASE IF NOT EXISTS feature_flag_platform
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```
Then run migrations and local seed data from the repository root:
```powershell
npm run db:migrate
npm run db:seed
```

## 4. Run Backend & Tests
```powershell
npm run typecheck
npm test
npm run dev:backend
```
Once running, open:
- Health check: `http://localhost:3000/api/v1/health`
- Readiness check (MySQL): `http://localhost:3000/api/v1/ready`
- Swagger API Docs: `http://localhost:3000/api/v1/docs`
