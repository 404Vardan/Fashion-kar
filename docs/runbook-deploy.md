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
   - `NEXT_PUBLIC_SITE_URL=https://<your-vercel-domain>` (used by the sitemap, robots.txt and the share card; set it before launch)
   - Optional `NEXT_PUBLIC_POSTHOG_KEY` (and `NEXT_PUBLIC_POSTHOG_HOST` for an EU project): turns on the privacy-limited usage events listed in `docs/events.md`. Leave unset to send nothing.
   - `NEXT_PUBLIC_SENTRY_DSN=<optional>`
   - `NEXT_PUBLIC_POSTHOG_KEY=<optional>` *(strictly allowlisted events per `docs/events.md`, no photos/PII)*
4. Add the Vercel production domain to **Supabase → Authentication → URL Configuration → Redirect URLs** (`https://<your-vercel-domain>/auth/callback` and `/profile`).

### Option: web and API in one Vercel project (`vercel.json` services)

`vercel.json` at the repo root deploys both apps as one project on one domain: `web` (Next.js, `web/`) serves `/`, and `api` (FastAPI, `api/`, entrypoint `app.main:app`) serves `/api`. Vercel hands the API the full path, so the service strips `/api` before FastAPI sees it: `/api/v1/health` reaches the app as `/v1/health`. The services never call each other, so there are no bindings.

1. Import the repo with **Root Directory** = `./` (not `web`); Vercel reads `vercel.json` and builds both services.
2. Leave `NEXT_PUBLIC_API_BASE_URL` **unset**: on Vercel the browser calls the API on the same domain at `/api` (`web/src/lib/api/client.ts`), so no CORS setup is needed.
3. Environment variables are shared by both services. Add the web ones above plus the API's: `FASHION_TWIN_PROVIDER_MODE`, `FASHION_TWIN_MONTHLY_SPEND_CAP_USD`, and as **Sensitive** variables `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET` and (for real AI) `GEMINI_API_KEY`. Never give a secret a `NEXT_PUBLIC_` name. Set `ADMIN_USER_IDS` to the comma-separated Supabase user UUIDs (Authentication › Users) allowed to open the operator dashboard at `/admin`; with it unset, nobody can. For Pro payments see section 2b.
4. The worker still runs on Cloud Run (section 4); Vercel functions can't run its polling loop. Until it is deployed, signed-in users' AI jobs stay queued.
5. Demo jobs (no Supabase keys) live in one function instance's memory, so a later request can land on an instance that has never seen the job. Treat the Vercel API as a preview until Supabase keys and the worker are set up.
6. `taxonomy/taxonomy.json` is outside `api/`, so the API also ships a copy at `api/taxonomy/taxonomy.json` and falls back to it. After editing the taxonomy, run `cp taxonomy/taxonomy.json api/taxonomy/taxonomy.json`; `tests/test_taxonomy_copy.py` fails if they differ.

### 2b. Pro payments (Razorpay)

Pro is ₹199 a month (`pro_price_inr_monthly` and `pro_daily_limits` in `api/config/quotas.json`). Until the four Razorpay variables are set, the pricing page shows "Coming soon" and everyone is on Free.

1. Create a Razorpay account and finish KYC. Start in **Test mode**; switch to Live keys only after a full test.
2. **Subscriptions › Plans › Create plan**: monthly, every 1 month, ₹199. Copy the plan id (`plan_…`).
3. **Account & Settings › API keys**: generate a key pair.
4. **Account & Settings › Webhooks › Add**: URL `https://<your-domain>/api/v1/billing/webhook` (on Cloud Run: `<api-url>/v1/billing/webhook`). Choose a secret and tick `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `subscription.paused`, `subscription.resumed`.
5. Set on the API: `RAZORPAY_KEY_ID` and `RAZORPAY_PLAN_ID`, and as **Sensitive** variables `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. None of them get a `NEXT_PUBLIC_` name; the browser receives the key id from the API when someone presses Upgrade.
6. Test: on `/pricing` press **Go Pro**, pay with a Razorpay test card or UPI id, and check Profile shows Pro with a renewal date. Then **Cancel Pro** and check it says Pro stays on until that date.

The global monthly AI spend cap (`FASHION_TWIN_MONTHLY_SPEND_CAP_USD`) applies to Pro users too, so raise it as subscribers grow.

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
     --set-env-vars "^@^FASHION_TWIN_PROVIDER_MODE=fake@FASHION_TWIN_MONTHLY_SPEND_CAP_USD=10.00@NEXT_PUBLIC_SUPABASE_URL=https://ixpgejgeccymdlmzoktp.supabase.co@NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>@CORS_ALLOW_ORIGINS=https://<your-vercel-domain>" \
     --set-secrets "SUPABASE_SECRET_KEY=ft-supabase-secret:latest,SUPABASE_JWT_SECRET=ft-supabase-jwt:latest,SENTRY_DSN=ft-sentry-dsn:latest"
   ```
   The publishable key lets the API recognise signed-in users; without it their jobs would not go to the queue.
   `--max-instances 1` is only needed until the worker (section 4) is deployed: without Supabase settings, jobs and results live in this process's memory. `CORS_ALLOW_ORIGINS` lets the Vercel site call the API. The `^@^` prefix makes `@` the separator between variables, so `CORS_ALLOW_ORIGINS` can itself list several domains separated by commas.
   To try the image locally: `docker build -f api/Dockerfile -t fashion-twin-api .` then `docker run -p 8000:8000 fashion-twin-api`.
2. Verify health probe: `curl https://<cloud-run-api-url>/v1/health` → `{"status":"ok",...}`.

---

### Real AI (Gemini)

Set `FASHION_TWIN_PROVIDER_MODE=gemini` on **both** the API and the worker, and add the key as a secret: `--set-secrets "...,GEMINI_API_KEY=ft-gemini-key:latest"`. Optional: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`) and `GEMINI_THINKING_LEVEL`.

That one key now powers four things: garment recognition and explanations (`GEMINI_MODEL`), closet/screenshot matching embeddings (`GEMINI_EMBED_MODEL`, default `gemini-embedding-2`, 768 dimensions via `GEMINI_EMBED_DIM`), and virtual try-on (`GEMINI_IMAGE_MODEL`, default `gemini-nano-banana-3`). Try-on runs inside the API request (`POST /v1/tryon`), so it needs the key on the **API**, not only the worker; the user's photo is never stored. Daily per-user limits, including `tryon`, live in `api/config/quotas.json`, and the `/pricing` page reads the same file.

**Production checks built in:** every API response carries an `X-Request-ID`, and 5xx errors show its first 8 characters to the user as `(ref …)`, so a screenshot can be matched to the log line. Logs are one-line JSON on Cloud Run and Vercel. Set the `SENTRY_DSN` secret on the API and worker to get crash reports (no photos, tokens or emails are sent). Photos are checked and shrunk in the browser before upload (JPG, PNG, WebP or iPhone HEIC, up to 10 at a time).

Recreate results link every missing piece to store searches (Myntra, Ajio, Amazon.in, Google Shopping; `web/src/lib/shop.ts`). Set `NEXT_PUBLIC_AMAZON_AFFILIATE_TAG` on the web project to earn Amazon Associates commission on those clicks.

Before selling, replace every `[placeholder]` on `/privacy` and `/terms` (company name, address, contact email, grievance officer, city) with the real details.
- The key must come from a Google Cloud project **with billing enabled**. On the free tier Google may use what we send to improve its products, which the beta consent text does not allow.
- Gemini handles garment detection, attributes and outfit explanations. Background removal, embeddings and try-on remain simulated until their providers are chosen.
- Before switching production over, run the real-photo evaluation: `python -m app.spikes.vision_eval --dataset <labels.json> --mode gemini --max-spend-usd 0.50 --yes`.

## 4. Background Worker — Google Cloud Run (`fashion-twin-worker`)

Signed-in users' `garment_analyze` and `inspiration_recreate` jobs are queued in `public.jobs` and run by the worker (`python -m app.worker`). Demo users and local dev without Supabase keys still run jobs inside the API.

1. Apply the queue migration first: `supabase/migrations/20261223000005_job_queue_worker.sql` (adds `claim_jobs`, `ai_usage_summary` and `jobs.locked_by`).
   Then `supabase/migrations/20261229000006_admin_overview.sql`, which adds the `admin_overview` function behind the operator dashboard,
   and `supabase/migrations/20261229000007_pro_subscriptions.sql`, which adds `subscriptions` and `billing_events` for Pro,
   and `supabase/migrations/20261229000008_email.sql`, which adds `email_preferences` and `email_log`,
   and `supabase/migrations/20261231000009_outfit_plans.sql`, which adds `outfit_plans` for the outfit calendar (and clears it in “delete my data”).
2. Deploy the **same image** as a second service with the worker command:
   ```bash
   gcloud run deploy fashion-twin-worker \
     --image gcr.io/<GCP_PROJECT>/fashion-twin-api:latest \
     --region asia-south1 \
     --command python --args=-m,app.worker \
     --no-allow-unauthenticated \
     --min-instances 1 --max-instances 3 \
     --no-cpu-throttling \
     --memory 2Gi --cpu 2 \
     --set-env-vars "^@^FASHION_TWIN_PROVIDER_MODE=fake@FASHION_TWIN_MONTHLY_SPEND_CAP_USD=10.00@NEXT_PUBLIC_SUPABASE_URL=https://ixpgejgeccymdlmzoktp.supabase.co@NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>" \
     --set-secrets "SUPABASE_SECRET_KEY=ft-supabase-secret:latest,SUPABASE_JWT_SECRET=ft-supabase-jwt:latest,SENTRY_DSN=ft-sentry-dsn:latest"
   ```
   - `--no-cpu-throttling` keeps CPU on between requests; without it Cloud Run pauses the polling loop.
   - `--memory 2Gi --cpu 2`: the worker cuts the background out of every closet photo with a local model (ISNet via ONNX Runtime, about 1.5 s a photo on 2 CPUs, no per-image cost). The image bakes the model in. Set `FASHION_TWIN_BG_REMOVER=passthrough` to switch it off.
   - The worker answers `200 ok` on `$PORT`, which is all Cloud Run's startup check needs.
   - Several workers are safe: `claim_jobs` uses `FOR UPDATE SKIP LOCKED`, so each job runs once.
3. **How it stays inside each user's data:** for every job the worker signs a 5-minute token for that job's owner with `SUPABASE_JWT_SECRET` and does all wardrobe, storage and match work with it, under the same row-level security as the app. The secret key is used only for `jobs`, `ai_usage`, `subscriptions` and the email tables, and to look up an account's email address when sending one. This needs the project's legacy JWT secret to still be accepted (Supabase → Project Settings → JWT Keys); if the project moves to asymmetric signing keys only, the worker needs a different way to act as a user.
4. **Retries:** a running job holds a lease (`WORKER_LEASE_SECONDS`, default 120). If a worker dies, the job is picked up again after the lease, up to 3 times, then marked failed with `WORKER_LEASE_EXPIRED`. Provider errors keep the existing rules (retryable errors up to 3 times, malformed output once).
5. **Tuning:** `WORKER_POLL_SECONDS` (default 1) and `WORKER_BATCH` (default 1).
6. With the queue on, the API can scale past one instance: remove `--max-instances 1` from the API service once the worker is deployed.

### 4b. Emails (Resend)

What goes out: a welcome email after onboarding; Pro emails (welcome, renewal failed, cancelled, back on Free); "closet ready" after a background batch of 3+ photos (on by default); and a weekly outfit idea from the person's own closet (off until they turn it on). People switch the optional two in Profile, and every optional email has a one-click unsubscribe. Sign-in and password emails still come from Supabase Auth.

1. Create a Resend account, add your domain under **Domains** and add the DNS records it shows (SPF, DKIM). Wait for **Verified**.
2. Create an API key with **Sending access** only.
3. Set on the API **and** the worker: `EMAIL_FROM` (e.g. `Fashion Twin <hello@your-domain>`), `APP_URL` (the site, e.g. `https://your-domain`), and as secrets `RESEND_API_KEY` and `EMAIL_UNSUBSCRIBE_SECRET` (any long random string; without it the Supabase JWT secret signs unsubscribe links). On Cloud Run the API also needs `PUBLIC_API_URL` set to its own URL, for the one-click unsubscribe header.
4. **Weekly outfit email:** deploy the same image as a Cloud Run **job** and run it weekly:
   ```bash
   gcloud run jobs deploy fashion-twin-weekly-email \
     --image gcr.io/<GCP_PROJECT>/fashion-twin-api:latest --region asia-south1 \
     --command python --args=-m,app.weekly_email \
     --set-env-vars "^@^NEXT_PUBLIC_SUPABASE_URL=https://ixpgejgeccymdlmzoktp.supabase.co@NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>@EMAIL_FROM=Fashion Twin <hello@your-domain>@APP_URL=https://your-domain" \
     --set-secrets "SUPABASE_SECRET_KEY=ft-supabase-secret:latest,SUPABASE_JWT_SECRET=ft-supabase-jwt:latest,RESEND_API_KEY=ft-resend:latest,EMAIL_UNSUBSCRIBE_SECRET=ft-email-unsub:latest"
   gcloud scheduler jobs create http fashion-twin-weekly-email --location asia-south1 \
     --schedule "17 9 * * 0" --time-zone "Asia/Kolkata" \
     --uri "https://asia-south1-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/<GCP_PROJECT>/jobs/fashion-twin-weekly-email:run" \
     --http-method POST --oauth-service-account-email <scheduler-sa>@<GCP_PROJECT>.iam.gserviceaccount.com
   ```
   It uses no AI (the outfit comes from the scoring engine) and is safe to re-run: each person gets at most one per week.
5. Test: finish onboarding with a real address and check the welcome email arrives (and not in spam). Sending is skipped silently, never blocking anything, when the Resend variables are missing.

## 5. Post-Deploy Verification & Rollback

1. Run `.\api\.venv\Scripts\python.exe .\scripts\verify_d017.py --mode live-anon-check` against `ixpgejgeccymdlmzoktp`.
2. **Rollback:**
   - **Web:** Promote previous Vercel deployment (`vercel rollback`).
   - **API / Worker:** Route 100% traffic back to the prior Cloud Run revision (`gcloud run services update-traffic fashion-twin-api --to-revisions=<PREV>=100`).
