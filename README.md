# Fashion Twin — Cloth Is Data

**Discover it. Style it. Try it. Wear it. Share it.**

This repository showcases the **6-act scroll-driven WebGL2 GPGPU particle film** (*"Cloth Is Data"*), the **R1 mobile-first Next.js PWA**, and the unified **Indian + Western garment taxonomy** (`taxonomy/taxonomy.json`) for Fashion Twin.

## What Is Included

1. **6-Act GPGPU Silk-Thread Film (`web/src/experience/`):**
   - Custom GLSL ES shaders (`curlNoise`, ping-pong `simVel`/`simPos`, oriented silk filament quads `thread.vert`/`thread.frag`, ikat/bandhani weave, near-cloth depth of field, bloom, and `1 - exp(-x)` single-pass colour grading on `#0B0E1A`).
   - Adaptive runtime tiers: **High** (`262,144` threads), **Mid** (`65,536` threads), **Low** (`16,384` threads), and **Static** SVG poster fallback (`prefers-reduced-motion` / no WebGL2).
   - Scroll choreography driven by `Lenis` + `GSAP ScrollTrigger`, with deterministic Playwright verification (`npm run shots`) in `docs/3d-experience.md`, `docs/3d-performance-report.md`, and `docs/shots/`.
2. **R1 Mobile-First PWA (`web/src/app/(app)/`):**
   - `/home` — Consent gate, core recreate entry, and closet snapshot.
   - `/wardrobe` — Private garment upload, category chips (`All`, `Tops`, `Bottoms`, `One-Piece`, `Outerwear`, `Footwear`, `Accessories & Bags`, `Indian wear`, `Outfits`), editable tag dialog (`source: ai | user`), and deletion.
   - `/create/recreate` — Screenshot-to-wardrobe workflow with Option A (Exact), Option B (Alternative), and Option C (Missing pieces).
   - `/create/outfit` & `/create/stylist` — Deterministic rule-based outfit compatibility builder and wardrobe-grounded stylist chat.
   - `/profile` — Closed-beta 18+ and AI photo processing consents (`v1-beta-2026-12`), style preferences, and data deletion controls.
   - App shell & `(app)/` routes import **0** Three.js chunks (verified by `verify-three-isolation.mjs`).
3. **Unified Garment Taxonomy & Docs (`taxonomy/`, `docs/`):**
   - `taxonomy/taxonomy.json` (`v1.1.0`, `LOCKED_D011`) covering Western tailoring and Indian wear (`kurta`, `saree`, `lehenga`, `sherwani`, `bandhgala`, `dupatta`, `juttis`) across 7 slots.
   - `docs/formality-defaults.md` — Per-category and subcategory formality defaults (`0`–`4`).
   - `docs/events.md` — Privacy-safe analytics event allowlist (no photos, storage paths, or PII).
   - `web/public/posters/` & `docs/shots/r1/` — Original SVG posters and `360 px` mobile UI screenshots.

## Run Locally (`web/`)

```powershell
cd web
npm install
npm run dev
```

For production build + Three.js bundle isolation check + Playwright `shots`:

```powershell
cd web
npm run build
npm run shots
```

Open `http://localhost:3000` in your browser.
