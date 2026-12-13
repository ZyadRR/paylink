# Local deployment, health check and rollback

Everything runs with Docker Compose: app, migration job, PostgreSQL, RabbitMQ.

## Automatic deploy (push to `main`)

The `deploy` job in `.github/workflows/ci.yml` runs only on `main`, after build-test, integration and images pass. It runs on a **self-hosted runner** installed on the deploy machine (Docker and curl required):

1. `docker compose build app migrate`, images tagged with the git short SHA.
2. `docker compose up -d`: the `migrate` job applies database migrations first, then the app starts.
3. Health check: `GET http://localhost:3000/health` every 2 s for up to 60 s. It must return 200 (`ok` or `degraded`).
4. If it passes, the SHA is recorded in `.deploy/current` and the old one in `.deploy/previous`.
5. If it fails, the script prints the app logs and **rolls back automatically** to `.deploy/previous` (no rebuild, the old image is still local) and the job fails.

## Manual rollback

```bash
./scripts/deploy.sh rollback
```

This starts the image in `.deploy/previous` and waits for a healthy `/health`.

## Database migrations and rollback

Migrations only move forward during a deploy. They must be additive (new tables or columns) so the previous app version still works on the new schema. If a migration itself must be undone, do it by hand after rolling back the app:

```bash
docker compose run --rm migrate npm run migration:revert
```

## Setting up the runner (once)

On the deploy machine: install Docker, then in GitHub go to Settings, Actions, Runners, New self-hosted runner and follow the commands. Set `JWT_SECRET` in the environment of the runner service so the compose file does not use its default.

## Demo: show a rollback

Push a commit that breaks startup (for example a wrong `DATABASE_URL`). The deploy job fails at the health check, logs the rollback, and `curl localhost:3000/health` still answers from the previous release.
