# Fashion Twin — Cloth Is Data

**Discover it. Style it. Try it. Wear it. Share it.**

This repository showcases the **6-act scroll-driven WebGL2 GPGPU particle film** (*"Cloth Is Data"*) and the unified **Indian + Western garment taxonomy** (`taxonomy/taxonomy.json`) for Fashion Twin.

## What Is Included

1. **6-Act GPGPU Silk-Thread Film (`web/src/experience/`):**
   - Custom GLSL ES shaders (`curlNoise`, ping-pong `simVel`/`simPos`, oriented silk filament quads `thread.vert`/`thread.frag`, ikat/bandhani weave, near-cloth depth of field, bloom, and single-pass colour grading on `#0B0E1A`).
   - Adaptive runtime tiers: **High** (`262,144` threads), **Mid** (`65,536` threads), **Low** (`16,384` threads), and **Static** SVG poster fallback (`prefers-reduced-motion` / no WebGL2).
   - Scroll choreography driven by `Lenis` + `GSAP ScrollTrigger`.
2. **Unified Garment Taxonomy (`taxonomy/taxonomy.json`):**
   - Single versioned schema covering Western tailoring and Indian wear (`kurta`, `saree`, `lehenga`, `sherwani`, `bandhgala`, `dupatta`, `juttis`) across 7 slots (`top`, `bottom`, `one_piece`, `outer`, `footwear`, `bag`, `accessory`).
3. **Art-Directed SVG Posters & Docs (`web/public/posters/`, `docs/`):**
   - Original vector fallback posters (`act-1.svg` .. `act-6.svg`, `og-cloth-is-data.svg`), `docs/3d-experience.md`, and `docs/assets.md`.

## Run Locally

```powershell
cd web
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.
