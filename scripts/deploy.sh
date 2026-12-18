#!/usr/bin/env bash
# Local deploy with health check and automatic rollback.
#   ./scripts/deploy.sh            deploy the current checkout
#   ./scripts/deploy.sh rollback   go back to the previous release
# Releases are Docker images tagged with the git commit. The last good tag is
# kept in .deploy/current and the one before it in .deploy/previous.
set -euo pipefail
cd "$(dirname "$0")/.."

STATE_DIR=.deploy
HEALTH_URL="${HEALTH_URL:-http://localhost:3000/health}"
HEALTH_TRIES="${HEALTH_TRIES:-30}"
mkdir -p "$STATE_DIR"

wait_healthy() {
  for _ in $(seq 1 "$HEALTH_TRIES"); do
    if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

rollback() {
  local previous
  previous="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
  if [ -z "$previous" ]; then
    echo "No previous release recorded; nothing to roll back to." >&2
    return 1
  fi
  echo "Rolling back to $previous"
  APP_TAG="$previous" docker compose up -d --no-build app
  if wait_healthy; then
    echo "$previous" > "$STATE_DIR/current"
    echo "Rollback OK"
  else
    echo "Rollback target is also unhealthy" >&2
    return 1
  fi
}

if [ "${1:-}" = "rollback" ]; then rollback; exit $?; fi

NEW_TAG="$(git rev-parse --short HEAD)"
OLD_TAG="$(cat "$STATE_DIR/current" 2>/dev/null || true)"

echo "Building release $NEW_TAG"
APP_TAG="$NEW_TAG" docker compose build app migrate

echo "Starting release $NEW_TAG (migrations run first)"
APP_TAG="$NEW_TAG" docker compose up -d --no-build

if wait_healthy; then
  [ -n "$OLD_TAG" ] && echo "$OLD_TAG" > "$STATE_DIR/previous"
  echo "$NEW_TAG" > "$STATE_DIR/current"
  echo "Deployed $NEW_TAG: $(curl -fsS "$HEALTH_URL")"
else
  echo "Health check failed for $NEW_TAG" >&2
  docker compose logs --tail=50 app >&2 || true
  if [ -n "$OLD_TAG" ]; then
    echo "$OLD_TAG" > "$STATE_DIR/previous"
    rollback || true
  fi
  exit 1
fi
