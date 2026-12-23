# Fashion Twin (`Fashion-kar`) — Deployment Runbook

**Targets:**
- **Frontend (`web/`):** Vercel (Next.js App Router PWA)
- **API (`api/`):** Google Cloud Run (`fashion-twin-api`)
- **Worker (`api/`):** Google Cloud Run (`fashion-twin-worker`, second service polling `public.jobs`)
- **Database / Auth / Storage:** Supabase project `ixpgejgeccymdlmzoktp` (`eu-west-1` for Closed Beta per `D-021`)

---

## 1. Security & Secrets Rules (`D-017`, `D-022`)

1. **Never** place `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET`, or vendor API keys in `web/.env*`, Vercel client env vars, or git.
2. Run `.\api\.venv\Scripts\python.exe .\scripts\verify_d017.py --mode local-audit` before every release.
3. Confirm Supabase project ref is `ixpgejgeccymdlmzoktp` before applying any migration.

---

## 2. Frontend Deployment — Vercel (`web/`)

1. Import repository with **Root Directory** = `web`.
2. **Build Command:** `npm run build` (runs `next build && node scripts/verify-three-isolation.mjs`, failing if Three.js enters the app shell or synchronous entry chunks, or if async 3D payload exceeds `1.5 MB` gzipped).
3. **Environment Variables (Production & Preview):**
   - `NEXT_PUBLIC_SUPABASE_URL=https://ixpgejgeccymdlmzoktp.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>`
   - `NEXT_PUBLIC_API_BASE_URL=https://<cloud-run-api-url>`
   - `NEXT_PUBLIC_SHOW_NUMERIC_SCORES=false` *(keep `false` until 200-outfit calibration gate passes)*
   - `NEXT_PUBLIC_SITE_URL=https://<your-vercel-domain>`
   - `NEXT_PUBLIC_SENTRY_DSN=<optional>`
   - `NEXT_PUBLIC_POSTHOG_KEY=<optional>` *(strictly allowlisted events per `docs/events.md`, no photos/PII)*
4. Add the Vercel production domain to **Supabase → Authentication → URL Configuration → Redirect URLs** (`https://<your-vercel-domain>/auth/callback` and `/profile`).

---

## 3. Backend API — Google Cloud Run (`fashion-twin-api`)

1. Build & push the container. Run this from the **repo root**: `api/Dockerfile` copies `taxonomy/` in beside `api/`, and `api/cloudbuild.yaml` passes the right Dockerfile and context:
   ```bash
   gcloud builds submit --config api/cloudbuild.yaml --substitutions _IMAGE=gcr.io/<GCP_PROJECT>/fashion-twin-api:latest .
   gcloud run deploy fashion-twin-api \
     --image gcr.io/<GCP_PROJECT>/fashion-twin-api:latest \
     --region asia-south1 \
     --allow-unauthenticated \
     --port 8000 \
     --max-instances 1 \
     --set-env-vars "^@^FASHION_TWIN_PROVIDER_MODE=fake@FASHION_TWIN_MONTHLY_SPEND_CAP_USD=10.00@NEXT_PUBLIC_SUPABASE_URL=https://ixpgejgeccymdlmzoktp.supabase.co@CORS_ALLOW_ORIGINS=https://<your-vercel-domain>" \
     --set-secrets "SUPABASE_SECRET_KEY=ft-supabase-secret:latest,SUPABASE_JWT_SECRET=ft-supabase-jwt:latest,SENTRY_DSN=ft-sentry-dsn:latest"
   ```
   `--max-instances 1` matters for now: jobs and results live in memory (`app/store.py`), so a second instance would not see the first one's jobs. `CORS_ALLOW_ORIGINS` lets the Vercel site call the API. The `^@^` prefix makes `@` the separator between variables, so `CORS_ALLOW_ORIGINS` can itself list several domains separated by commas.
   To try the image locally: `docker build -f api/Dockerfile -t fashion-twin-api .` then `docker run -p 8000:8000 fashion-twin-api`.
2. Verify health probe: `curl https://<cloud-run-api-url>/v1/health` → `{"status":"ok",...}`.

---

## 4. Background Worker — Google Cloud Run (`fashion-twin-worker`)

1. Deploy a second Cloud Run service from the same `api` image with `--min-instances 1 --no-allow-unauthenticated` running the `public.jobs` polling loop (`status in ('queued','running')`, max 3 retries with backoff, enforces `D-013` `$0.50/day` product circuit breaker and `D-020` Storage API deletion + unreachability checks).
2. Bind the same Secret Manager secrets (`SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET`, `SENTRY_DSN`, and post-R0 chosen vendor key(s)).

---

## 5. Post-Deploy Verification & Rollback

1. Run `.\api\.venv\Scripts\python.exe .\scripts\verify_d017.py --mode live-anon-check` against `ixpgejgeccymdlmzoktp`.
2. **Rollback:**
   - **Web:** Promote previous Vercel deployment (`vercel rollback`).
   - **API / Worker:** Route 100% traffic back to the prior Cloud Run revision (`gcloud run services update-traffic fashion-twin-api --to-revisions=<PREV>=100`).
