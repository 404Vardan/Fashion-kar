<p align="center">
  <img src="docs/readme/banner.svg" alt="Fashion Twin. Screenshot the fit, the saree, the cargos. Find it in your closet." width="100%">
</p>

<p align="center">
  <img src="docs/readme/ticker.svg" alt="Streetwear, sarees, cargos, kurtas with sneakers, Y2K, athleisure, indo-western, old money, lehengas, baggy jeans, bandhgalas, crop tops, chunky sneakers, sherwanis" width="100%">
</p>

<h3 align="center">Saw a fit on your feed? Screenshot it.<br>Fashion Twin shows what you already own, the closest swaps, and what's missing.</h3>

<p align="center">
  <a href="#see-it-move">See it move</a> &nbsp;·&nbsp;
  <a href="#the-drop">The drop</a> &nbsp;·&nbsp;
  <a href="#wear-it-your-way">Wear it your way</a> &nbsp;·&nbsp;
  <a href="#the-film">The film</a> &nbsp;·&nbsp;
  <a href="#the-app">The app</a> &nbsp;·&nbsp;
  <a href="#colour-story">Colour story</a> &nbsp;·&nbsp;
  <a href="#run-it">Run it</a>
</p>

<img src="docs/readme/divider.svg" alt="" width="100%">

## See it move

<table>
  <tr>
    <td width="72%" valign="top">
      <img src="docs/readme/demo-desktop.webp" alt="The landing page: the cursor swirls the threads, then each act plays as you scroll: fabric names race across, a garment forms behind its own name, match cards land, three looks fan in, and the verbs swap" width="100%">
    </td>
    <td width="28%" valign="top">
      <img src="docs/readme/demo-mobile.webp" alt="The same landing page on a phone" width="100%">
    </td>
  </tr>
</table>

<sub>Recorded from the real page in a headless browser on a software renderer, so a real GPU looks smoother.</sub>

Move your cursor and the threads part around it like silk in a breeze. Scroll, and every act changes how it's laid out: fabric names race across the screen, *Trousers* and *Saree* get set in giant outline type behind the garment they name, match scores count up, and the closing line swaps between *Discover it*, *Style it*, *Try it*, *Wear it* and *Share it*.

<img src="docs/readme/divider.svg" alt="" width="100%">

## The drop

| 01 · Screenshot | 02 · Match | 03 · Wear |
|---|---|---|
| A fit from Instagram, Pinterest, a film still, a friend's story. Any screenshot works. | Each piece is split by slot and matched to your closet as **exact**, a **close swap**, or **missing**. | Get the look from clothes you own, an alternative take, and a short list of only what you'd need to buy. |

## Wear it your way

Fashion Twin reads your whole closet with one vocabulary, so a match can come from anywhere in it. A few examples of how a match can read:

| The look on your screen | What a match can look like |
|---|---|
| Oversized tee, baggy jeans, chunky sneakers | Your boxy tee (exact), wide-leg jeans (close swap), sneakers to shop for |
| Bomber, utility cargos, sneakers | Your denim jacket as the swap, your cargos, your everyday pair |
| Crop top, cropped cardigan, wide-leg jeans | Pieces from your tops and outerwear, matched by slot |
| Kurta with sneakers | Your kurta and the sneakers you already wear on weekends |
| Saree with a blazer | Your saree and the blazer from your workwear |
| Indo-western sherwani for a wedding | Your bandhgala or Nehru jacket as the close swap |

[`taxonomy/taxonomy.json`](taxonomy/taxonomy.json) (v1.1.0) holds it together: 54 garment categories across seven slots (top, bottom, one-piece, outerwear, footwear, bag, accessory), with streetwear, athleisure and indo-western styles alongside classic tailoring and Indian wear. Every category has a formality default from 0 to 4, listed in [`docs/formality-defaults.md`](docs/formality-defaults.md).

<img src="docs/readme/divider.svg" alt="" width="100%">

## The film

The landing page opens with a scroll-driven film called *Cloth Is Data*. Think fashion-week opening titles, rendered live in your browser. Up to a quarter of a million silk threads drift, weave into cloth, take the shape of the garments you own, find a look in your wardrobe and settle into a ring around the door to the app. Every thread is simulated live on the GPU, it reacts to your cursor, and the type for each act is built around the picture rather than parked beside it.

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="web/public/posters/act-1.svg" alt="Silk threads drifting in curl currents" width="100%"><br>
      <b>धागा</b> &nbsp;Thread<br>
      <sub>Everything you wear begins as thread.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="web/public/posters/act-2.svg" alt="Warp and weft forming cloth with ikat resist dots" width="100%"><br>
      <b>कपड़ा</b> &nbsp;Cloth<br>
      <sub>Scroll, and it weaves. Warp meets weft, ikat dots surface.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="web/public/posters/act-3.svg" alt="Thread contour of a tailored shirt with a saree pallu" width="100%"><br>
      <b>पोशाक</b> &nbsp;Garment<br>
      <sub>Shirt, trousers, saree, jacket. One taxonomy for both.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src="web/public/posters/act-4.svg" alt="A screenshot split into wardrobe slots, matched pieces glowing rani pink" width="100%"><br>
      <b>पहचान</b> &nbsp;Recognise<br>
      <sub>Each piece is matched by slot: exact, close, or missing.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="web/public/posters/act-5.svg" alt="A faceless thread figure trying on three looks" width="100%"><br>
      <b>जोड़ी</b> &nbsp;Twin<br>
      <sub>Try the whole look, from everyday shirts to kurtas.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="web/public/posters/act-6.svg" alt="Threads gathered into a glowing ring" width="100%"><br>
      <b>पहनो</b> &nbsp;Wear<br>
      <sub>Discover it. Style it. Try it. Wear it. Share it.</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>How the film is built</b></summary>
<br>

- **Simulation:** GLSL ES ping-pong textures integrate every thread's velocity and position: overdamped cloth springs, divergence-free curl noise, and a snap impulse when a match is found.
- **Cursor:** the pointer is projected onto the garment plane, and threads near it get pushed outward with a swirl. The push eases in while you move and fades when you stop.
- **Threads, not points:** each thread is an instanced, oriented filament quad sized in CSS pixels, with ikat and bandhani resist dots and a marigold zari border on the saree.
- **Grading:** half-resolution bloom, then a single `1 - exp(-x)` tone-mapping pass onto peacock night `#052B30`, so dense crossings glow without clipping to white.
- **It adapts to the device:**

  | Tier | Threads | Extras |
  |---|---:|---|
  | High | 262,144 | Bloom, chromatic aberration, grain |
  | Mid | 65,536 | Bloom |
  | Low | 16,384 | Direct grade |
  | Still | none | Six illustrated posters for reduced motion or no WebGL2 |

- **Scroll:** Lenis and GSAP ScrollTrigger drive one master timeline. Each act owns a section sized to its share of the film, so the words and the picture never drift apart. Every act also gets its own local progress as a CSS variable, which is what moves the type, the cards and the counters.
- **Verified:** `npm run shots` renders every act on every tier in Playwright. Add `?debug=1` to the URL to see the tier, thread count and GPU time.

Full notes: [`docs/3d-experience.md`](docs/3d-experience.md) and [`docs/3d-performance-report.md`](docs/3d-performance-report.md).
</details>

<img src="docs/readme/divider.svg" alt="" width="100%">

## The app

A mobile-first PWA with no 3D code at all; a build check fails if a Three.js chunk ever leaks into it.

| Screen | What you do there |
|---|---|
| **Home** `/home` | Give consent, jump into a recreate, glance at your closet. |
| **Wardrobe** `/wardrobe` | Upload garments privately, filter by Tops, Bottoms, One-piece, Outerwear, Footwear, Accessories and bags, Indian wear or Outfits, and fix any tag the AI got wrong. |
| **Recreate** `/create/recreate` | Drop in a screenshot and get three answers: **A** the exact look from your clothes, **B** an alternative you own, **C** the missing pieces to look for. |
| **Outfit builder** `/create/outfit` | Put pieces together with rule-based compatibility checks. |
| **Stylist** `/create/stylist` | Chat with a stylist that only suggests what is in your wardrobe. |
| **Profile** `/profile` | Closed beta for adults 18+: consent to AI photo processing, set style preferences, delete your data. |

Your photos never appear in analytics; see the event allowlist in [`docs/events.md`](docs/events.md).

<img src="docs/readme/divider.svg" alt="" width="100%">

## Colour story

Bold and saturated, the way a fit looks on your feed: peacock-teal ground, kora silk threads, rani pink when a match lands, marigold for the details. The colours come from Banarasi silk, but they're worn here like streetwear. The headline face is **Rozha One**, drawn for Devanagari and Latin together, set with **Hanken Grotesk**.

<p align="center">
  <img src="docs/readme/palette.svg" alt="Peacock night #052B30, peacock deep #0B3F45, kora silk #F6ECDD, rani pink #E8317A, marigold #F5A524, leheriya mist #9EC2BD" width="100%">
</p>

<img src="docs/readme/divider.svg" alt="" width="100%">

## Run it

[![Web checks](https://github.com/404Vardan/Fashion-kar/actions/workflows/web.yml/badge.svg)](https://github.com/404Vardan/Fashion-kar/actions/workflows/web.yml) [![API checks](https://github.com/404Vardan/Fashion-kar/actions/workflows/api.yml/badge.svg)](https://github.com/404Vardan/Fashion-kar/actions/workflows/api.yml)

You need Node.js 18.18 or newer.

```bash
cd web
npm install
npm run dev
```

Then open [localhost:3000](http://localhost:3000). Without Supabase keys the app runs in local demo mode. A deployed build without `NEXT_PUBLIC_API_BASE_URL` keeps the wardrobe working and marks the AI screens (Recreate, Outfit builder, Stylist) as coming soon. To connect real services, copy `.env.example` from the repo root to `web/.env.local` and fill it in.

The AI backend (FastAPI, Python 3.12) lives in `api/`. Run it in a second terminal and the Recreate, Outfit builder and Stylist screens light up:

```bash
cd api
python -m venv .venv
.venv/bin/pip install -e ".[dev]"   # Windows: .venv\Scripts\pip
.venv/bin/uvicorn app.main:app --port 8000
```

Without Supabase keys the backend runs jobs in memory, which is all local dev needs. With them, signed-in users' jobs go to a queue in Supabase and a separate worker runs them, so the API can scale to several servers:

```bash
.venv/bin/python -m app.worker
```

Database migrations are in `supabase/migrations/`, and deployment (Vercel, Cloud Run for the API and the worker, Supabase) is in [`docs/runbook-deploy.md`](docs/runbook-deploy.md).

| Command | What it does |
|---|---|
| `npm run build` | Production build, then checks that the app shell contains no Three.js. |
| `npm run test:experience` | Checks shaders, tiers, timeline holds and posters. |
| `npm run shots` | Renders every act on every tier with Playwright into `docs/shots/`. |
| `npm run verify:e2e` | Live Supabase check: sign in and consent, upload a garment, edit a tag that survives a refresh, then confirm a second user sees none of it. Needs two test accounts in `TEST_USER_A_EMAIL`/`TEST_USER_A_PASSWORD` and `TEST_USER_B_EMAIL`/`TEST_USER_B_PASSWORD`, listed in `VERIFY_ALLOWED_EMAILS`, and the app running. |

```text
api/                     FastAPI backend and job worker: engines, pipelines, queue, tests
supabase/migrations/     database schema, security rules, deletion flow, job queue
web/
  src/app/(marketing)/   the landing page and film
  src/app/(app)/         the PWA screens
  src/experience/        engine, shaders, timeline, scroll mapping
  src/components/        app and landing components
  public/posters/        the six act posters
taxonomy/                the Western and Indian garment vocabulary
docs/                    film, performance, events and formality notes
```

## License

Copyright (c) 2026 Angel Jain and Vardan Desai. All rights reserved. You can read the code here, but you need written permission to use, copy or build on it. See [LICENSE](LICENSE).

<img src="docs/readme/divider.svg" alt="" width="100%">

<p align="center">
  Woven by <b>Angel Jain</b> and <b>Vardan Desai</b>.<br>
  <sub>Every thread, poster and shape here is original and procedural: no stock models, no logos, no photos of real people.</sub>
</p>
