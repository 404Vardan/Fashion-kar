# WO-A2: The 3D Experience Layer ("Cloth Is Data")

> **Scope note:** This is a visual opening layer only (`D-003` still holds — no 3D body scanning or 3D avatar product claims in R1–R3).

---

## 1. Architecture & Bundle Isolation

- `/` (`src/app/(marketing)/page.tsx`): Renders immediate FCP HTML (`#0B0E1A` ground, `/posters/act-1.svg`, real selectable DOM text for all 6 acts), then dynamically loads `LandingFilmExperience` (`ssr: false`) after first paint via `requestAnimationFrame`.
- `/profile` (`src/app/(app)/profile/page.tsx`): Dynamically loads `OnboardingIntroExperience` (10-second reduced Acts 4 → 5 preview, skippable anytime, auto-disposes WebGL on completion).
- `/create/recreate` (`src/app/(app)/create/recreate/page.tsx`): Dynamically loads `MatchSnapBurst` (`< 700 ms` Low-tier vermilion convergence snap) **only** when a match (`exact` or `close`) is returned, and immediately disposes at `640 ms`.
- **Zero-3D App Shell:** `src/app/layout.tsx`, `src/app/(app)/layout.tsx`, `BottomNav.tsx`, `/home`, `/discover`, `/wardrobe`, `/create`, `/create/outfit`, and `/create/stylist` never import `three` or `@/experience`. Enforced on every `npm run build` by `web/scripts/verify-three-isolation.mjs`.

---

## 2. Master Scroll Timeline (`Lenis` + `GSAP ScrollTrigger`)

All timing is driven reversibly by `scrollProgress` (`0.00` → `1.00`) in `web/src/experience/actsData.ts` (`evaluateMasterTimeline`):

| Scroll Range | Act | Keyframe Morphs | Visual & Shader State |
|---|---|---|---|
| `0.00 – 0.16` | **1. Thread** | `act1_thread` → `act2_cloth` | High curl-noise turbulence, oriented silk streaks `#F2EBDD`. |
| `0.16 – 0.34` | **2. Cloth** | `act2_cloth` → `act3_shirt` | Warp/weft alignment (`uWeaveAlign`), travelling silk wave (`uClothWave`), ikat resist dots (`uIkatMix`), near-cloth DoF (`uDofStrength`). |
| `0.34 – 0.56` | **3. Garment** | `shirt` → `trousers` → `saree` → `jacket` | Procedural surface morphs; saree pallu border highlights turmeric `#D9A441`. |
| `0.56 – 0.76` | **4. Recognise** | `act4_frame` → `act4_grid` | Scan line (`uScanY`) sweeps frame; matched slots (`exact`/`close`) snap & flash vermilion `#E4472B`; `missing` stays dim outline. |
| `0.76 – 0.91` | **5. Twin** | `act5_twin1` → `twin2` → `twin3` | Abstract faceless thread silhouette swaps 3 looks while turning (`uFigureYaw`). |
| `0.91 – 1.00` | **6. Wear** | `act5_twin3` → `act6_ring` | Threads sweep into a luminous ring opening around the CTA buttons. |

---

## 3. GPGPU & Rendering Pipeline (`web/src/experience/shaders/`)

1. **`simVel.frag.glsl` + `curlNoise.glsl`:** Ping-pong float velocity update using overdamped cloth spring physics (heavy silk settle, zero bounce) + divergence-free curl noise + Act 4 scan snap impulse.
2. **`simPos.frag.glsl`:** Integrates `pos += vel * dt` while preserving semantic role in `.w`.
3. **`thread.vert.glsl` + `thread.frag.glsl`:** Instanced 4-vertex oriented thread quads aligned to screen-space velocity (blending to orthogonal warp/weft in woven acts), length scaled by speed, energy-preserving DoF softening, and procedural ikat/turmeric/vermilion shading. Never uses `gl_PointSize`.
4. **`bloom.frag.glsl` + `postGrade.frag.glsl`:** Half-res HDR bloom extraction + tent blur (High & Mid tiers), followed by a single final grading pass applying optional chromatic aberration & film grain (High tier) onto `#0B0E1A`.

---

## 4. Runtime Tiers & Live Adaptation (`web/src/experience/tierSelector.ts`)

| Tier | Grid / Particles | DPR Cap | Post-Processing | Budget |
|---|---|---|---|---|
| `high` | `512 × 512` (`262,144`) | `2.0` | Bloom + CA + Grain | `22 ms` |
| `mid` | `256 × 256` (`65,536`) | `1.5` | Bloom only | `36 ms` |
| `low` | `128 × 128` (`16,384`) | `1.0` | Direct single-pass grade | `60 ms` |
| `static` | `0` | `1.0` | 6 SVG posters (`FallbackSequence`) | — |

After a 1-second warm-up, `AdaptiveFrameMonitor` drops DPR first and then steps down tier (`high -> mid -> low`) automatically if p75 frame time exceeds budget. `setTier()` seeds the new GPGPU textures at the current interpolated timeline state so switching mid-session never restarts or flashes the film.

---

## 5. How to Add or Edit an Act

1. Add or update the procedural sampler keyframe in `web/src/experience/targets.ts`.
2. Add the act's DOM copy, R1-accurate mono tags, and `TIMELINE_SEGMENTS` entry in `web/src/experience/actsData.ts`.
3. Add a matching `#0B0E1A` poster SVG in `web/public/posters/` for the `static` / `prefers-reduced-motion` fallback and record it in `docs/assets.md`.
4. Run `npm run test:experience` and `npm run build` in `web/` to verify bundle isolation and payload size.
