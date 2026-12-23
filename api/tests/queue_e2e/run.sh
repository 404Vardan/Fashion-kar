#!/usr/bin/env bash
# Queue end-to-end test: real Postgres + PostgREST in Docker, the real jobs/ai_usage tables
# from the R1 migration, the job queue migration, then tests/test_queue_e2e.py.
# Usage (from the repo root): bash api/tests/queue_e2e/run.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
HERE="$ROOT/api/tests/queue_e2e"
SECRET="queue-e2e-jwt-secret-at-least-32-characters"
NET=ft-queue-e2e
PORT="${QUEUE_E2E_PORT:-3300}"

cleanup() { docker rm -f ft-queue-pg ft-queue-rest >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
docker network create "$NET" >/dev/null
docker run -d --name ft-queue-pg --network "$NET" -e POSTGRES_PASSWORD=postgres postgres:16-alpine >/dev/null
for _ in $(seq 1 30); do docker exec ft-queue-pg pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 2

{
  cat "$HERE/stub_supabase.sql"
  # jobs and ai_usage exactly as the R1 migration defines them
  awk '/^-- 11. jobs/{p=1} /^-- Attach updated_at/{p=0} p' "$ROOT/supabase/migrations/20261215000001_r1_core_schema.sql"
  echo "create trigger set_jobs_updated_at before update on public.jobs for each row execute function public.set_updated_at();"
  echo "alter table public.jobs enable row level security; alter table public.ai_usage enable row level security;"
  echo "grant usage on schema public to anon, authenticated, service_role; grant all on all tables in schema public to service_role;"
  cat "$ROOT"/supabase/migrations/*_job_queue_worker.sql
} | docker exec -i ft-queue-pg psql -q -v ON_ERROR_STOP=1 -U postgres

docker run -d --name ft-queue-rest --network "$NET" -p "$PORT:3000" \
  -e PGRST_DB_URI=postgres://authenticator:postgres@ft-queue-pg:5432/postgres \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$SECRET" \
  postgrest/postgrest:v12.2.3 >/dev/null
for _ in $(seq 1 30); do curl -fsS "localhost:$PORT/" >/dev/null 2>&1 && break; sleep 1; done

cd "$ROOT/api"
QUEUE_E2E_REST_URL="http://localhost:$PORT" QUEUE_E2E_JWT_SECRET="$SECRET" \
  "${PYTHON:-python}" -m pytest -q tests/test_queue_e2e.py
