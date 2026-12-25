# Fashion Twin (Fashion-kar) — Decisions Log

| ID | Summary | Status |
|---|---|---|
| D-001 | No feature parity race; features must feed the core loop or take under a week. | Active |
| D-002 | Screenshot-to-wardrobe matching in R1; virtual try-on generation in R2. | Active |
| D-003 | Fashion Twin v1 is 2D & identity-consistent; 3D deferred to R3 spike. | Active |
| D-004 | Social network deferred & conditional on R4 retention gate. | Active |
| D-005 | Launch market: India first, English UI, adults only (18+). | Active |
| D-006 | No custom model training in R1–R3; hosted models behind provider interfaces. | Active |
| D-007 | Next.js PWA + Supabase (CRUD under RLS) + FastAPI/worker (AI & jobs). | Active |
| D-008 | Deterministic rules decide compatibility scores; LLM explains only. | Active |
| D-009 | `ai_usage` cost ledger and server-side daily caps from day one. | Active |
| D-010 | Privacy defaults LOCKED (private buckets, signed URLs, explicit consents, purge). | LOCKED |
| D-011 | `taxonomy.json` LOCKED at `v1.0.0` (`LOCKED_D011`); 9 Wardrobe tabs approved. | CLOSED |
| D-012 | Untyped `vector` pre-S2; closed-beta consent copy & version `v1-beta-2026-12`. | Active |
| D-013 | Beta daily limits (`50/20/30`) + global `$0.50/day` product spend circuit breaker. | Active |
| D-014 | New Supabase project -> S1/S2 adapters & spike report before new features. | Active |
| D-015 | Spike runs use `--max-spend-usd`, projected cost + `--yes` gate, `feature='spike'` excluded from `$0.50/day` breaker (counts toward `$10` monthly cap); S3 blocked while cap `<= $10`. | Active |
| D-016 | Blank human labelling templates (`.xlsx` dropdowns + `.csv`) & validating converter. | Active |
| D-017 | Confirm `ixpgejgeccymdlmzoktp` before every apply; raw `A-08`/`A-09` report + secret/bundle audit + Google OAuth guide. | Active |
| D-018 | Additive `taxonomy.json` `v1.1.0` (`joggers`, `leggings`, `pyjama`, `tie`, `saree_set`, `sherwani_set`, `bandhgala_set`), config-driven slot rules, tag list separation, category/subcategory formality defaults. | Active |
| D-019 | `A-08` final sign-off requires real-user-token verification across all 12 tables and 3 buckets via PostgREST & Storage APIs (`docs/verification-A08-live.md`, zero service-role key). | Pending Tiger's real tokens |
| D-020 | `delete-data` job deletes files via Storage API across all 3 buckets + purges embeddings, retries transient failures, verifies unreachability, and marks job `failed` if any file fails to delete. | Implemented |
| D-021 | **Region (`eu-west-1`):** `eu-west-1` (Ireland) is approved for closed beta. Do not change it now. Before public launch, Tiger and legal review decide production region (likely `ap-south-1` Mumbai). Keep migrations reproducible from scratch and storage paths strictly region-independent (`<user_id>/<filename>`). | Recorded |
| D-022 | Live verification must NEVER run on a real account: dedicated email+password test users (`signin_test_users.py`), `verification-test/` prefix isolation, `VERIFY_ALLOWED_EMAILS` + empty-wardrobe guard, zero tokens/signed URLs in reports/logs, zero PII in preserved `delete_data` job row, repo moved outside OneDrive (`C:\dev\Fashion-kar`). The GitHub repo is now intentionally public: the history was scanned and holds no secrets, and keys live only in deployment secret stores. | Implemented |
| D-023 | WO-A2 fixes: per-tier `alphaScale` + `1 - exp(-x)` tone-mapping; asymmetric right/top framing + scrims (`>= 4.5:1`); 40% contour silhouettes + settled hold plateaus + human-shaped Act 5; deterministic `__FT_3D_BENCH__.step(n)`, `EXT_disjoint_timer_query_webgl2`, and `npm run shots` (`docs/shots/`); static fallback reason + `"Play the animation"` + `?debug=1`; single `<h1>`, `metadataBase`, `icon.svg`/`favicon.ico`, CSS-pixel thread sizing. | Implemented & Verified |
