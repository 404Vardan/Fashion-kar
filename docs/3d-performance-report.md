# WO-A2 Measured Verification & GPU Timing Report (`D-023`)

**Measured Date:** 2026-12-16  
**Target URL:** `http://localhost:3100/` (Next.js 15.5.29 production build)  
**Desktop GPU (`UNMASKED_RENDERER_WEBGL`):** `ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001900) Direct3D11 vs_5_0 ps_5_0, D3D11)`

---

## 1. Bundle Size & App Shell Isolation (`verify-three-isolation.mjs`)

| Check | Result | Budget |
|---|---|---|
| App shell (`layout.tsx`, `(app)/layout.tsx`, `BottomNav.tsx`) Three.js chunks | `0` chunks | `0` (PASS) |
| Working routes (`/home`, `/discover`, `/wardrobe`, `/create`, `/create/outfit`, `/create/stylist`) | `0` chunks | `0` (PASS) |
| Synchronous initial entry chunks (`/`, `/profile`, `/create/recreate`) | `0` Three.js chunks (async post-FCP only) | `0` (PASS) |
| Total async 3D payload (Three.js + GPGPU shaders + GSAP + Lenis) | **`85.5 KB` gzipped** (2 chunks) | `< 1,536 KB` (PASS) |

---

## 2. Deterministic Playwright Verification (`npm run shots` -> `docs/shots/`)

All 35 settled screenshots (`high`, `mid`, `low` × 9 acts/garments, `static` × 6 acts, `mobile` × 2 acts) passed with **`0` console errors** and **`0` HTTP 4xx/5xx responses**, using `__FT_3D_BENCH__.setDeterministic(true)` and `__FT_3D_BENCH__.step(120, 1/60)`.

| Tier | Particles | Lit Subject Pixels (Min–Max) | White Clipped (`rgb >= 250`) | Headline WCAG Contrast (Min) | GPU Time (`EXT_disjoint_timer_query_webgl2`) |
|---|---:|---:|---:|---:|---|
| **High** | `262,144` (`512×512`) | `11.54% – 33.57%` | `0%` | `14.67 : 1` | `3.46 – 11.64 ms` |
| **Mid** | `65,536` (`256×256`) | `12.58% – 37.12%` | `0%` | `13.87 : 1` | `2.01 – 10.12 ms` |
| **Low** | `16,384` (`128×128`) | `6.23% – 12.99%` | `0%` | `14.98 : 1` | `0.78 – 2.29 ms` |
| **Static** (`prefers-reduced-motion`) | `0` | — | — | `>= 14 : 1` | Fallback reason shown + `"Play the animation"` forces `low` (`16,384`) |
| **Mobile Mid** (`390×844`) | `65,536` | `41.07% – 74.52%` (top half) | `0%` | `8.97 : 1` (bottom scrim) | `—` |

Full per-shot log is saved in [shots.log](file:///C:/dev/Fashion-kar/docs/shots/shots.log).

---

## 3. Physical Mid-Range Android Phone Run (Pending Device)

No physical Android device was attached to this workstation during automated verification. To run on a physical Android phone on LAN:

1. `cd C:\dev\Fashion-kar\web; npm run start -- -H 0.0.0.0 -p 3000`
2. Open `http://<PC-LAN-IP>:3000/?debug=1` in Chrome on Android and read the `GPU:` timing (`EXT_disjoint_timer_query_webgl2` or `not measured`) and chosen tier reason in the debug inspector.
