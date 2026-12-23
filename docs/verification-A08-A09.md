# Live Supabase Verification Report (`D-017`: `A-08`, `A-09`)

- **Project Name:** `Fashion-kar`
- **Project Ref:** `ixpgejgeccymdlmzoktp`
- **Organization ID:** `omqdpxqvgqwrsjwxmkre`
- **Region:** `eu-west-1`
- **Postgres Engine:** `17.12.0.002`
- **Verified At:** `2026-12-15T17:42:54Z` (`2026-12-15T23:12:54+05:30`)

---

## 1. Applied Migrations (`list_migrations`)

```json
{
  "migrations": [
    { "version": "20261215173523", "name": "r1_core_schema" },
    { "version": "20261215173733", "name": "r1_storage_quota_and_deletion" }
  ]
}
```

All 12 LOCKED tables in `public` have `rls_enabled: true`:
`profiles`, `privacy_consents`, `wardrobe_items`, `garment_images`, `garment_embeddings`, `outfits`, `outfit_items`, `inspiration_uploads`, `extracted_garments`, `inspiration_matches`, `jobs`, `ai_usage`.

---

## 2. Raw Output — `supabase/tests/verify_rls_and_deletion.sql`

Executed via Supabase MCP `execute_sql` on `ixpgejgeccymdlmzoktp` using real role switching (`SET LOCAL ROLE authenticated` and `SET LOCAL ROLE service_role`):

```json
{
  "status": "PASS",
  "rls_enabled_tables": 12,
  "private_storage_buckets": 3,
  "a01_d012_consent_gate": "PASS",
  "woc4_jobs_ai_usage_write_lock": "PASS",
  "a08_cross_user_isolation_12_tables_3_buckets": "PASS",
  "a09_purge_user_fashion_data": {
    "purged_user_id": "11111111-1111-1111-1111-111111111111",
    "storage_objects_to_delete": [
      {
        "path": "11111111-1111-1111-1111-111111111111/kurta.jpg",
        "bucket": "originals"
      },
      {
        "path": "11111111-1111-1111-1111-111111111111/insp.jpg",
        "bucket": "inspirations"
      }
    ]
  },
  "d015_spike_breaker_excluded": {
    "used": 0,
    "allowed": true,
    "remaining": 50,
    "daily_limit": 50,
    "monthly_spend_usd": 0.810000,
    "circuit_breaker_open": false,
    "daily_spend_limit_usd": 0.499999999999999999995,
    "daily_product_spend_usd": 0.010000
  },
  "d013_product_breaker_tripped": {
    "used": 1,
    "allowed": false,
    "remaining": 49,
    "daily_limit": 50,
    "monthly_spend_usd": 1.410000,
    "circuit_breaker_open": true,
    "daily_spend_limit_usd": 0.499999999999999999995,
    "daily_product_spend_usd": 0.610000
  }
}
```

### Post-Rollback Zero-Rows Check

```json
[
  {
    "auth_users_count": 0,
    "profiles_count": 0,
    "wardrobe_count": 0,
    "jobs_count": 0,
    "ai_usage_count": 0
  }
]
```

---

## 3. Raw Output — Live Web-Client-Key & Secret/Bundle Audit (`scripts/verify_d017.py`)

```text
  [OK] profiles: HTTP 401 (blocked/empty for publishable key)
  [OK] privacy_consents: HTTP 401 (blocked/empty for publishable key)
  [OK] wardrobe_items: HTTP 401 (blocked/empty for publishable key)
  [OK] garment_images: HTTP 401 (blocked/empty for publishable key)
  [OK] garment_embeddings: HTTP 401 (blocked/empty for publishable key)
  [OK] outfits: HTTP 401 (blocked/empty for publishable key)
  [OK] outfit_items: HTTP 401 (blocked/empty for publishable key)
  [OK] inspiration_uploads: HTTP 401 (blocked/empty for publishable key)
  [OK] extracted_garments: HTTP 401 (blocked/empty for publishable key)
  [OK] inspiration_matches: HTTP 401 (blocked/empty for publishable key)
  [OK] jobs: HTTP 401 (blocked/empty for publishable key)
  [OK] ai_usage: HTTP 401 (blocked/empty for publishable key)
  [OK] bucket:originals: HTTP 200 (cannot list objects)
  [OK] bucket:cutouts: HTTP 200 (cannot list objects)
  [OK] bucket:inspirations: HTTP 200 (cannot list objects)
PASS (D-017 live-anon-check): Publishable key on ixpgejgeccymdlmzoktp cannot read protected tables or private buckets.
PASS (D-017 local-audit): Zero service-role, sb_secret_, or vendor API keys found in git, web/.env.local, or web/.next/static.
```

---

## 4. Supabase Advisors Summary (`get_advisors`)

- **Security Advisors:** Zero findings on any of our 12 tables, RLS policies, storage policies, or custom functions (`private.handle_new_auth_user`, `public.has_active_18_plus_consent`, `public.has_required_beta_consents`, `public.check_daily_ai_quota`, `public.purge_user_fashion_data`). *(Only Supabase's default built-in `public.rls_auto_enable` template function was flagged as `WARN`.)*
- **Performance Advisors:** Zero missing FK indexes and zero unindexed RLS columns (`INFO: unused_index` only, as expected on a fresh 0-row database).
