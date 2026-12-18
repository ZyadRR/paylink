
# PayLink

![CI](https://github.com/ZyadRR/paylink/actions/workflows/ci.yml/badge.svg)

Bill-payment backend for the Year Work Project (electricity, water, mobile top-ups and internet bills in Egypt).

## Tech stack

- NestJS (TypeScript)
- PostgreSQL 16
- Docker and Docker Compose
- GitHub Actions for CI

## Run the project

You only need **Docker Desktop** and **Git**. Two commands:

```bash
git clone https://github.com/ZyadRR/paylink.git && cd paylink
docker compose up --build
```

This starts the app, applies the database migrations, and starts PostgreSQL and RabbitMQ. The mock billers are added by Student 3 and will start here too.

| What | Where |
|---|---|
| API | http://localhost:3000 |
| API documentation (OpenAPI) | http://localhost:3000/docs |
| Health check | http://localhost:3000/health |
| RabbitMQ management UI | http://localhost:15672 (user `paylink`, password `paylink`) |

Stop it with `Ctrl + C`, and remove the containers and database volume with:

```bash
docker compose down -v
```

To see a dead SMS provider (hard case #5): `SMS_PROVIDER_MODE=down docker compose up --build`.

Deploy, health check and rollback are described in `docs/deployment.md`. The load test is `perf/payments.k6.js`.

## Run tests and lint (without Docker)

Requires Node.js 22 or newer.

```bash
cd backend
npm ci
npm run lint
npm run test:cov
```

CI fails if line coverage drops below 70% (NFR-6).

## Project structure

```
backend/              NestJS application
docs/                 Requirements, diagrams and the AI prompt log
.github/workflows/    CI pipeline (lint, test with coverage, build, Docker build)
docker-compose.yml    App and PostgreSQL
```

## Environment variables

Copy `.env.example` to `.env` for local settings. Never commit `.env`.

## Team workflow

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: no direct pushes to `main`, every change goes through a pull request with one approval and a passing CI check.

## Student 3 integration

See [Student 3 billers and reconciliation](docs/student3-billers-reconciliation.md) and [Adapter/Factory and deployment comparison](docs/patterns/student3-adapter-factory.md).
