# WO-A2: The 3D Experience Layer ("Cloth Is Data")

> **Scope note:** This is a visual opening layer only (`D-003` still holds — no 3D body scanning or 3D avatar product claims in R1–R3).

---

## 1. Architecture & Bundle Isolation

- `/` (`src/app/(marketing)/page.tsx`): Renders immediate FCP HTML (`#052B30` ground, `/posters/act-1.svg`, real selectable DOM text with one `<h1>` and five `<h2>` elements), asymmetric framing (3D subject offset to the right half on desktop, top half on mobile) with protective scrims (`>= 4.5:1` contrast), then dynamically loads `LandingFilmExperience` (`ssr: false`) after first paint.
- `/profile` (`src/app/(app)/profile/page.tsx`): Dynamically loads `OnboardingIntroExperience` (10-second reduced Acts 4 → 5 preview, skippable anytime, auto-disposes WebGL on completion).
- `/create/recreate` (`src/app/(app)/create/recreate/page.tsx`): when a match (`exact` or `close`) is returned, shows `MatchBurst` (`src/components/fx/MatchBurst.tsx`), an SVG + CSS "match locked" snap. It no longer starts a second WebGL engine, so Recreate stays light on memory.
- **Zero-3D App Shell:** `src/app/layout.tsx`, `src/app/(app)/layout.tsx`, `BottomNav.tsx`, `/home`, `/discover`, `/wardrobe`, `/create`, `/create/outfit`, and `/create/stylist` never import `three` or `@/experience`. Enforced on every `npm run build` by `web/scripts/verify-three-isolation.mjs`.

---

## 2. Master Scroll Timeline (`Lenis` + `GSAP ScrollTrigger`)

All timing is driven reversibly by `scrollProgress` (`0.00` → `1.00`) in `web/src/experience/actsData.ts` (`evaluateMasterTimeline`), with explicit settled hold plateaus (`isHold: true`, noise `0.006`, `~25%+` of each act):

| Scroll Range | Act | Keyframe Morphs | Visual & Shader State |
|---|---|---|---|
| `0.00 – 0.14` | **1. Thread** | `act1_thread` → `act2_cloth` | Curl-noise turbulence, oriented silk streaks `#F6ECDD`. |
| `0.14 – 0.27` | **2. Cloth** | `act2_cloth` (hold plateau) → `act3_shirt` | Warp/weft alignment (`uWeaveAlign`), travelling silk wave (`uClothWave`), ikat resist dots (`uIkatMix`), near-cloth DoF (`uDofStrength`). |
| `0.27 – 0.58` | **3. Garment** | `shirt` → `trousers` → `saree` → `jacket` (each with settled hold) | 40% silhouette contour threads + 60% interior weave; saree pallu & zari border highlight turmeric `#F5A524`. |
| `0.58 – 0.74` | **4. Recognise** | `act4_frame` → `act4_grid` (hold plateau) | Scan line (`uScanY`) sweeps frame; matched slots (`exact`/`close`) snap & flash vermilion `#E8317A`; `missing` stays dim outline. |
| `0.74 – 0.90` | **5. Twin** | `act5_twin1` (hold) → `twin2` → `twin3` | Abstract faceless human-proportioned silhouette swaps 3 looks while turning (`uFigureYaw`). |
| `0.90 – 1.00` | **6. Wear** | `act5_twin3` → `act6_ring` (hold plateau) | Threads sweep into a luminous ring opening around the CTA buttons. |

---

## 3. GPGPU, Per-Tier Brightness & Single-Pass Grading (`web/src/experience/shaders/`)

1. **`simVel.frag.glsl` + `curlNoise.glsl`:** Ping-pong float velocity update using overdamped cloth spring physics + divergence-free curl noise + Act 4 scan snap impulse.
2. **`simPos.frag.glsl`:** Integrates `pos += vel * dt` while preserving semantic role in `.w`.
3. **`thread.vert.glsl` + `thread.frag.glsl`:** Instanced 4-vertex oriented thread quads sized strictly in **CSS pixels** (no DPR scaling), `40%` contour weighting (`aIsContour`), and per-tier normalised `uAlphaScale` (`high: 0.34`, `mid: 0.95`, `low: 2.60`) so 262k, 65k, and 16k render with consistent silk brightness. Never uses `gl_PointSize`.
4. **`bloom.frag.glsl` + `postGrade.frag.glsl`:** Half-res HDR bloom extraction + tent blur (High & Mid tiers), followed by a single final grading pass with `1 - exp(-x)` exponential tone-mapping (never clipping to flat `#FFFFFF`) onto `#052B30`.

---

## 4. Runtime Tiers, Fallback Transparency & Debug (`?debug=1`)

| Tier | Grid / Particles | `alphaScale` | DPR Cap | Post-Processing |
|---|---|---:|---:|---|
| `high` | `512 × 512` (`262,144`) | `0.34` | `2.0` | Bloom + CA + Grain |
| `mid` | `256 × 256` (`65,536`) | `0.95` | `1.5` | Bloom only |
| `low` | `128 × 128` (`16,384`) | `2.60` | `1.0` | Direct single-pass grade |
| `static` | `0` | `1.0` | `1.0` | 6 SVG posters (`FallbackSequence`) |

- **Static fallback transparency:** Displays the exact reason (`prefers-reduced-motion`, missing WebGL2/float textures, or software renderer) and a `"Play the animation"` opt-in button that forces `low` tier when WebGL2 is available.
- **Debug inspector (`?debug=1`):** Works in any build (`dev` or `production`), showing the chosen tier, selection reason, particle count, and `EXT_disjoint_timer_query_webgl2` GPU time (`ms` or `"not measured"`).
- **Deterministic verification:** `npm run shots` drives `window.__FT_3D_BENCH__.setDeterministic(true)` and `.step(120, 1/60)` across all tiers and acts into `docs/shots/`.
