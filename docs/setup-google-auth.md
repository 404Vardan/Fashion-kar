# Setting Up Google Sign-In for Fashion Twin (`ixpgejgeccymdlmzoktp`)

Follow these steps to enable Google OAuth for **A-01** (`Register with Google`, auto-create `profiles` row, enforce 18+ consent gate) on Supabase project `ixpgejgeccymdlmzoktp`.

> **Security rule:** Never commit your Google OAuth Client Secret or Supabase Secret / Service Role key to git.

## 1. Create Google OAuth Credentials (Google Cloud Console)

1. Open [Google Cloud Console — Credentials](https://console.cloud.google.com/apis/credentials).
2. Create or select a project for Fashion Twin, then configure the **OAuth consent screen** (External, Beta/Testing users if unpublished).
3. Click **Create Credentials → OAuth client ID → Web application**.
4. Under **Authorized JavaScript origins**, add:
   - `http://localhost:3000`
   - *(When deployed)* your production Vercel URL (e.g. `https://fashion-twin.vercel.app`)
5. Under **Authorized redirect URIs**, add the Supabase callback URL for project `ixpgejgeccymdlmzoktp`:
   - `https://ixpgejgeccymdlmzoktp.supabase.co/auth/v1/callback`
6. Copy the generated **Client ID** and **Client Secret**.

## 2. Enable Google Provider in Supabase Dashboard

1. Open the Supabase Dashboard for project **`ixpgejgeccymdlmzoktp`** (verify the project ref in the URL!).
2. Go to **Authentication → Providers → Google**.
3. Toggle **Enable Sign in with Google** ON.
4. Paste your Google **Client ID** and **Client Secret**, then click **Save**.

## 3. Configure Redirect URLs in Supabase

1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to: `http://localhost:3000`
3. Under **Redirect URLs**, add:
   - `http://localhost:3000/auth/callback`
   - `http://localhost:3000/profile`

## 4. Verify Acceptance Test A-01

1. Start the local stack (`.\scripts\dev.ps1`).
2. Open `http://localhost:3000/profile` and click **Google Sign-In**.
3. Complete Google login; you should be redirected back to `/auth/callback` → `/profile`.
4. Confirm in Supabase Table Editor (`public.profiles`) that a row was automatically created for your `user_id` by `private.handle_new_auth_user()`, and that uploading to `wardrobe_items` is blocked until you check and save both the `[18+]` and `[Photo processing]` consents (`v1-beta-2026-12`).

## 5. Run Final Real-Token `A-08` & `A-09` Verification (`D-019` / `D-020` / `D-022`)

> **D-022 Safety Rule:** NEVER run live verification against your real Google account. Use two dedicated Email+Password test users only.

1. In Supabase Dashboard (`ixpgejgeccymdlmzoktp`) → **Authentication → Providers → Email**, temporarily toggle **Enable Email provider** ON.
2. Go to **Authentication → Users → Add user → Create new user** and create two dedicated test accounts (check **Auto Confirm User**), for example:
   - `test-a@fashiontwin.test`
   - `test-b@fashiontwin.test`
3. Run the `D-022` helper in PowerShell from `C:\dev\Fashion-kar` (prompts securely for credentials, holds tokens in memory only, prints zero tokens, and writes both `docs/verification-A08-live.md` and `docs/verification-A09-live.md`):
   ```powershell
   $env:VERIFY_ALLOWED_EMAILS = "test-a@fashiontwin.test,test-b@fashiontwin.test"
   .\api\.venv\Scripts\python.exe .\scripts\signin_test_users.py --out-a08 .\docs\verification-A08-live.md --out-a09 .\docs\verification-A09-live.md
   ```
4. Once both `docs/verification-A08-live.md` and `docs/verification-A09-live.md` report `PASS`, go back to **Authentication → Providers → Email** and turn the Email provider **OFF** again.
