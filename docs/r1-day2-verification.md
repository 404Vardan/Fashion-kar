# R1 Day 2 Verification Report (Mobile 360 px, E2E & Lighthouse)

**Measured Date:** 2026-12-16  
**Target:** Fashion Twin (`Fashion-kar`) R1 PWA (`next build` + `verify-three-isolation.mjs` + `uvicorn app.main:app` + `@supabase/ssr`)

---

## 1. Lighthouse Mobile Audit (Production `next start` against `ixpgejgeccymdlmzoktp` `.env.local`)

| Route | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `/home` | **91** | **100** | **100** | **100** | `0.8 s` | `0.8 s` | `230 ms` | `0.132` |
| `/wardrobe` | **95** | **100** | **100** | **100** | `0.8 s` | `2.3 s` | `200 ms` | `0` |

**Bundle Isolation (`verify-three-isolation.mjs`):** `0` Three.js chunks in app shell and all `(app)/` working routes; async 3D chunk payload = `85.7 KB` gzipped (`< 1,536 KB`).

---

## 2. Automated `360 px` Mobile E2E & Touch-Target Audit (`npm run shots:r1`)

Executed at `360 × 800` (`deviceScaleFactor: 2`) in headless Chrome through the real `@supabase/ssr` browser client and real FastAPI `SupabaseUserBridge` (`FASHION_TWIN_PROVIDER_MODE=fake`) against a local protocol-accurate Supabase Auth/PostgREST/Storage server enforcing per-user RLS (`0` console/page errors):

1. **Sign-in & Consents (`r1-360-signin-consents.png`):** User A signs in on `/profile` with email/password, grants `18+` and `ai_processing` consents (`v1-beta-2026-12`), persists to `privacy_consents` and `profiles`.
2. **Upload -> Analyze -> Cutout (`r1-360-wardrobe-grid.png`):** User A uploads PNG -> `originals` bucket -> `garment_images` + `wardrobe_items` -> `POST /v1/garments/analyze` -> `GET /v1/jobs/{id}` poll -> cutout uploaded to `cutouts`, `garment_embeddings` upserted, signed thumbnail & AI tags rendered.
3. **Tag Edit & Reload Persistence (`r1-360-item-detail.png`, `r1-360-tag-persisted-after-refresh.png`):** Editing `category` -> `kurta` and `fit` -> `slim` sets `source='user'` and `field_sources`; full browser reload (`page.reload()`) preserves edits.
4. **Outfit Builder & Recreate (`r1-360-outfit-builder.png`, `r1-360-recreate-result.png`):** Compatibility check & save to `outfits` / `outfit_items`; screenshot recreate renders detected garments & Option A/B/C flat-lay.
5. **UI States (`r1-360-states-429-503.png`):** Verified `loading` skeleton, `empty` states, `error` with `Retry`, `offline` banner, `429` daily limit banner, and `503` spend circuit-breaker pause banner.
6. **Cross-User RLS Isolation (`r1-360-user-b-isolated.png`):** User B signs in and sees `0 garments` (`No items in this category yet.`).
7. **Layout & Touch Targets:** All 8 app routes (`/home`, `/discover`, `/create`, `/create/outfit`, `/create/recreate`, `/create/stylist`, `/wardrobe`, `/profile`) passed `scrollWidth <= 360` (zero horizontal overflow) and `>= 44 px` touch-target checks.

---

## 3. Live Supabase (`ixpgejgeccymdlmzoktp`) Status

- `SELECT count(*)::int FROM auth.users;` on `ixpgejgeccymdlmzoktp` = `0`.
- Live two-user browser sign-in proof against `ixpgejgeccymdlmzoktp` is **blocked** until Tiger creates the two dedicated `D-022` test users in the Supabase Dashboard (`Authentication -> Users -> Add user`). Once created, run `web/scripts/verify-day2-live-e2e.mjs` with `VERIFY_ALLOWED_EMAILS`.
