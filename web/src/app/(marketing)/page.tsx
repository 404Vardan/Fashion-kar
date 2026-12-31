"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { Selvedge } from "@/components/landing/Selvedge";
import { FxCursor } from "@/silk/FxCursor";
import { ACTS, type ActDefinition } from "@/experience/actsData";
import { actSectionHeightVh } from "@/experience/scrollMap";

const LandingFilmExperience = dynamic(
  () =>
    import("@/experience/LandingFilmExperience").then(
      (mod) => mod.LandingFilmExperience
    ),
  { ssr: false }
);

/** Timeline progress at which each Act 3 garment takes over (shirt, trousers, saree, jacket). */
const GARMENT_STARTS = [0.27, 0.345, 0.4225, 0.4975] as const;
const GARMENTS = ["Shirt", "Trousers", "Saree", "Jacket"] as const;
const HERO_WORDS = ["fit.", "look.", "saree.", "cargos.", "kurta.", "sneakers."] as const;
const VERBS = ["Discover it.", "Style it.", "Try it.", "Wear it.", "Share it."] as const;
const MATERIALS_A = ["Silk", "Denim", "Khadi", "Linen", "Chanderi", "Jersey", "Organza"];
const MATERIALS_B = ["Cotton", "Velvet", "Ikat", "Bandhani", "Tweed", "Satin", "Zari"];

function garmentIndexFor(progress: number): number {
  let idx = 0;
  GARMENT_STARTS.forEach((start, i) => {
    if (progress >= start) idx = i;
  });
  return idx;
}

function verbIndexFor(progress: number): number {
  const act = ACTS[5];
  const local = (progress - act.scrollStart) / (act.scrollEnd - act.scrollStart);
  return Math.max(0, Math.min(VERBS.length - 1, Math.floor(local * VERBS.length * 1.15)));
}

function setProgressVar(progress: number) {
  document.documentElement.style.setProperty("--ft-p", progress.toFixed(4));
}

/** Local reveal (0 to 1) of an element inside an act, from the act's --l. */
function reveal(from: number, length = 0.16): string {
  return `clamp(0, calc((var(--l) - ${from}) / ${length}), 1)`;
}

export default function MarketingLandingPage() {
  const [mount3D, setMount3D] = useState(false);
  const [activeAct, setActiveAct] = useState(0);
  const [isStatic, setIsStatic] = useState(false);
  const [garment, setGarment] = useState(0);
  const [verb, setVerb] = useState(0);
  const [filmEnded, setFilmEnded] = useState(false);
  const [headerOnFooter, setHeaderOnFooter] = useState(false);
  const jumpRef = useRef<((progress: number) => void) | null>(null);

  // Load Three.js + Lenis + GSAP strictly after first content paint
  useEffect(() => {
    // Palette preview: ?palette=peacock | aubergine | indigo (default noir; set before the film reads it)
    const palette = new URLSearchParams(window.location.search).get("palette");
    const film = document.querySelector<HTMLElement>(".ft-film");
    if (film && palette && /^[a-z]+$/.test(palette)) film.dataset.palette = palette;
    const id = requestAnimationFrame(() => setMount3D(true));
    return () => {
      cancelAnimationFrame(id);
      document.documentElement.style.removeProperty("--ft-p");
    };
  }, []);

  const handleProgress = useCallback((progress: number) => {
    setProgressVar(progress);
    setGarment(garmentIndexFor(progress));
    setVerb(verbIndexFor(progress));
  }, []);

  const registerJump = useCallback((jump: ((progress: number) => void) | null) => {
    jumpRef.current = jump;
  }, []);

  // Static fallback has no scroll timeline: track the act in view instead
  useEffect(() => {
    if (!isStatic) return;
    const sections = ACTS.map((a) => document.getElementById(a.id)).filter(
      (n): n is HTMLElement => Boolean(n)
    );
    if (sections.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = ACTS.findIndex((a) => a.id === entry.target.id);
          if (idx < 0) continue;
          setActiveAct(idx);
          setProgressVar(ACTS[idx].scrollEnd);
        }
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    sections.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [isStatic]);

  // Hide the chapter rail once the footer takes over; tint the header over it
  useEffect(() => {
    const footer = document.getElementById("landing-footer");
    if (!footer) return;
    const railObserver = new IntersectionObserver(
      ([entry]) => setFilmEnded(entry.isIntersecting),
      { rootMargin: "0px 0px -40% 0px" }
    );
    const headerObserver = new IntersectionObserver(
      ([entry]) => setHeaderOnFooter(entry.isIntersecting),
      { rootMargin: "0px 0px -92% 0px" }
    );
    railObserver.observe(footer);
    headerObserver.observe(footer);
    return () => {
      railObserver.disconnect();
      headerObserver.disconnect();
    };
  }, []);

  function jumpToAct(idx: number) {
    const act = ACTS[idx];
    if (!isStatic && jumpRef.current) {
      jumpRef.current(idx === 0 ? 0 : act.shotProgress);
      return;
    }
    document.getElementById(act.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div data-palette="noir" className="ft-film relative min-h-screen overflow-x-clip bg-(--ink) text-(--silk) selection:bg-(--zari) selection:text-(--ink)">
      {/* Pre-3D instant first paint backdrop */}
      {!mount3D && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-(--ink)"
        >
        </div>
      )}

      <FxCursor />

      {mount3D && (
        <LandingFilmExperience
          onActChange={setActiveAct}
          onStaticChange={setIsStatic}
          onProgress={handleProgress}
          registerJump={registerJump}
        />
      )}

      <header
        className={`fixed inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b to-transparent px-5 pb-6 pt-4 md:px-10 md:pt-6 ${
          headerOnFooter ? "from-(--sindoor-deeper) via-(--sindoor-deeper)/80" : "from-(--ink) via-(--ink)/70"
        }`}
      >
        <Link href="/" className="flex items-baseline gap-2.5" aria-label="Fashion Twin home">
          <span className="ft-display text-[22px] leading-none text-(--silk) md:text-[26px]">
            Fashion Twin
          </span>
          <span className="ft-display hidden text-[15px] leading-none text-(--zari) sm:inline">
            फ़ैशन ट्विन
          </span>
        </Link>
        <nav className="flex items-center gap-1 md:gap-2">
          <Link href="/pricing" className="hidden min-h-[44px] items-center px-3 text-[14px] text-(--silk)/80 hover:text-(--zari) md:inline-flex">
            Pricing
          </Link>
          <Link href="/profile" className="hidden min-h-[44px] items-center px-3 text-[14px] text-(--silk)/80 hover:text-(--zari) sm:inline-flex">
            Sign in
          </Link>
          <Link
            href="/home"
            className="inline-flex min-h-[44px] items-center rounded-full border border-(--silk)/30 bg-(--ink)/40 px-5 text-[14px] font-semibold text-(--silk) backdrop-blur-sm transition-colors hover:border-(--silk) hover:bg-(--silk) hover:text-(--ink)"
          >
            Open the app
          </Link>
        </nav>
      </header>

      <Selvedge activeAct={activeAct} onJump={jumpToAct} hidden={filmEnded} />

      {/* Scrims share the canvas's stacking layer (no z-index) so the hero type can blend
          with the threads; they only darken where small copy sits. */}
      {!isStatic && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 bottom-0 h-[58vh] bg-gradient-to-t from-(--ink) via-(--ink)/85 to-transparent md:hidden"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 bottom-0 hidden h-[34vh] bg-gradient-to-t from-(--ink)/90 to-transparent md:block"
          />
        </>
      )}

      {!isStatic && (
        <main id="cloth-film-timeline" className="relative">
          {ACTS.map((act, idx) => (
            <section
              key={act.id}
              id={act.id}
              aria-label={`${act.title}: ${act.headline}`}
              className="ft-act relative"
              style={
                {
                  height: `${actSectionHeightVh(idx)}svh`,
                  "--s": act.scrollStart,
                  "--sp": act.scrollEnd - act.scrollStart,
                } as CSSProperties
              }
            >
              {idx === 0 ? (
                <Hero act={act} />
              ) : (
                <div className="sticky top-0 h-[100svh] overflow-hidden">
                  {idx === 1 && <ClothAct act={act} />}
                  {idx === 2 && <GarmentAct act={act} garment={garment} />}
                  {idx === 3 && <RecogniseAct act={act} />}
                  {idx === 4 && <TwinAct act={act} />}
                  {idx === 5 && <WearAct act={act} verb={verb} />}
                </div>
              )}
            </section>
          ))}
        </main>
      )}

      <LandingFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ChapterMark({ act, className = "" }: { act: ActDefinition; className?: string }) {
  return (
    <p className={`ft-halo flex items-baseline gap-3 text-[15px] text-(--silk)/80 ${className}`}>
      <span className="ft-display text-[22px] text-(--zari)">{act.hindi}</span>
      <span>{act.title}</span>
    </p>
  );
}

function Letters({ text, offset = 0 }: { text: string; offset?: number }) {
  // Letters animate one by one, but are grouped per word so lines only break between words
  let i = offset;
  const words = text.split(" ");
  return (
    <>
      {words.map((w, wi) => (
        <span key={wi}>
          <span className="inline-block whitespace-nowrap">
            {Array.from(w).map((ch, ci) => (
              <span key={ci} className="ft-letter inline-block" style={{ "--i": i++ } as CSSProperties}>
                {ch}
              </span>
            ))}
          </span>
          {wi < words.length - 1 ? " " : null}
        </span>
      ))}
    </>
  );
}

function Hero({ act }: { act: ActDefinition }) {
  const [word, setWord] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setWord((w) => (w + 1) % HERO_WORDS.length), 2100);
    return () => window.clearInterval(id);
  }, []);

  // Each line scales up and fades as the hero scrolls away
  const lineStyle: CSSProperties = {
    transform: "scale(calc(1 + var(--l) * 0.35))",
    opacity: "calc(1 - var(--l) * 1.5)",
  };

  return (
    <div className="flex h-[100svh] flex-col items-center justify-center px-5 pb-10 pt-24 text-center md:pt-20">
      <ChapterMark act={act} className="ft-hero-fade mb-6 md:mb-8" />
      <h1 className="ft-display text-[clamp(2.9rem,9.2vw,9.6rem)] leading-[0.95] text-(--silk)">
        <span className="sr-only">Screenshot the look. Find it in your closet.</span>
        <span aria-hidden="true" className="ft-hero-line ft-rise" style={lineStyle}>
          <Letters text="Screenshot the " />
          <span className="relative inline-block min-w-[3.2ch] text-left">
            <span key={word} className="ft-swap text-(--zari)">
              {HERO_WORDS[word]}
            </span>
          </span>
        </span>
        <span aria-hidden="true" className="ft-hero-line ft-rise" style={lineStyle}>
          <Letters text="Find it in your closet." offset={16} />
        </span>
      </h1>
      <p className="ft-hero-fade ft-halo mt-7 max-w-[38ch] text-[17px] leading-relaxed text-(--silk)/90 md:mt-9 md:text-lg">
        {act.headline} Fashion Twin turns any outfit you see into pieces you already own.
      </p>
      <div className="ft-hero-fade mt-8 flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
        <Link
          href="/create/recreate"
          data-cursor="Start"
          className="ft-magnetic inline-flex min-h-[52px] items-center rounded-full bg-(--sindoor-deep) px-8 text-[16px] font-semibold text-(--silk) transition-transform hover:scale-[1.04] hover:bg-(--sindoor-deeper)"
        >
          Recreate a screenshot
        </Link>
        <span className="ft-halo hidden text-[14px] text-(--thread) md:inline">
          Move your cursor through the threads
        </span>
      </div>
    </div>
  );
}

function ClothAct({ act }: { act: ActDefinition }) {
  return (
    <div className="relative h-full">
      {/* Kinetic fabric names: two rows racing in opposite directions with scroll */}
      <div
        aria-hidden="true"
        className="ft-display ft-outline absolute left-0 top-[18%] whitespace-nowrap text-[clamp(4.5rem,14vw,15rem)] leading-none md:top-[16%]"
        style={{ transform: "translateX(calc(4vw - var(--l) * 70vw))" }}
      >
        {MATERIALS_A.join("  ")}
      </div>
      <div
        aria-hidden="true"
        className="ft-display absolute left-0 top-[42%] whitespace-nowrap text-[clamp(4.5rem,14vw,15rem)] leading-none text-(--zari)/15 md:top-[44%]"
        style={{ transform: "translateX(calc(-90vw + var(--l) * 70vw))" }}
      >
        {MATERIALS_B.join("  ")}
      </div>

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center px-6 pb-12 text-center md:pb-16">
        <ChapterMark act={act} className="mb-4" />
        <h2 className="ft-display ft-halo text-[clamp(2.4rem,5.2vw,4.8rem)] leading-none text-(--silk)">
          {act.headline}
        </h2>
        <p className="ft-halo mt-4 max-w-[44ch] text-[16px] leading-relaxed text-(--silk)/90 md:text-[17px]">
          {act.subcopy}
        </p>
      </div>
    </div>
  );
}

function GarmentAct({ act, garment }: { act: ActDefinition; garment: number }) {
  return (
    <div className="relative h-full">
      {/* Magazine-cover type for the garment forming right now */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-[24%] flex justify-center md:top-[17%]"
      >
        <span
          key={garment}
          className="ft-display ft-outline ft-swap text-[clamp(5rem,22vw,22rem)] leading-none"
        >
          {GARMENTS[garment]}
        </span>
      </div>
      <p
        aria-hidden="true"
        className="ft-halo absolute right-6 top-24 text-[15px] tabular-nums text-(--thread) md:right-12 md:top-28"
      >
        {garment + 1} of {GARMENTS.length}
      </p>

      <div className="absolute inset-x-0 bottom-0 px-6 pb-12 md:left-20 md:right-auto md:max-w-xl md:px-0 md:pb-16">
        <ChapterMark act={act} className="mb-4" />
        <h2 className="ft-display ft-halo text-[clamp(2.4rem,4.6vw,4.2rem)] leading-none text-(--silk)">
          {act.headline}
        </h2>
        <p className="ft-halo mt-4 max-w-[42ch] text-[16px] leading-relaxed text-(--silk)/90 md:text-[17px]">
          {act.subcopy}
        </p>
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1" aria-label="Garments in this act">
          {GARMENTS.map((name, i) => (
            <li
              key={name}
              aria-current={i === garment ? "true" : undefined}
              className={`ft-display ft-halo text-[clamp(1.4rem,2.2vw,2rem)] leading-tight transition-colors duration-500 ${
                i === garment ? "text-(--zari)" : "text-(--silk)/35"
              }`}
            >
              {name}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const MATCHES = [
  { slot: "Top", piece: "Oversized tee", result: "In your closet", score: 91, tone: "border-(--sindoor)" },
  { slot: "Bottom", piece: "Baggy jeans", result: "Close swap", score: 84, tone: "border-(--sindoor)" },
  { slot: "Shoes", piece: "Chunky sneakers", result: "Missing, added to shop list", score: 0, tone: "border-dashed border-(--thread)/60" },
] as const;

function RecogniseAct({ act }: { act: ActDefinition }) {
  return (
    <div className="relative flex h-full flex-col items-center px-6 pt-24 text-center md:pt-28">
      <ChapterMark act={act} className="mb-4" />
      <h2 className="ft-display ft-halo max-w-[16ch] text-[clamp(2.3rem,4.6vw,4.4rem)] leading-[0.98] text-(--silk)">
        {act.headline}
      </h2>
      <p className="ft-halo mt-4 max-w-[52ch] text-[15px] leading-relaxed text-(--silk)/90 md:text-[16px]">
        {act.subcopy}
      </p>

      {/* Match results land one by one, scores counting up as you scroll */}
      <ol className="absolute inset-x-4 bottom-8 grid gap-2.5 md:inset-x-auto md:bottom-14 md:left-1/2 md:w-[min(64rem,92vw)] md:-translate-x-1/2 md:grid-cols-3 md:gap-4">
        {MATCHES.map((m, i) => {
          const r = reveal(0.12 + i * 0.14);
          return (
            <li
              key={m.slot}
              className={`flex items-center gap-4 rounded-2xl border bg-(--ink)/85 px-4 py-3 text-left backdrop-blur-sm md:px-5 md:py-4 ${m.tone}`}
              style={
                {
                  opacity: r,
                  transform: `translateY(calc((1 - ${r}) * 28px))`,
                  "--score": `calc(${m.score} * ${r})`,
                } as CSSProperties
              }
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-(--thread)">{m.slot}</span>
                <span className="block truncate text-[16px] font-semibold">{m.piece}</span>
                <span className={`block text-[14px] ${m.score ? "text-(--sindoor-hi)" : "text-(--thread)"}`}>
                  {m.result}
                </span>
              </span>
              {m.score > 0 && (
                <span className="ft-display ft-score text-[2rem] leading-none tabular-nums text-(--zari)" aria-label={`${m.score}%`} />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const LOOKS = [
  { label: "Option A", title: "The exact look", body: "Rebuilt from your own clothes.", swatch: ["var(--silk)", "var(--vat)", "var(--sindoor)"], side: "left" },
  { label: "Option B", title: "Your alternative", body: "A different take, still all yours.", swatch: ["var(--zari)", "var(--silk)", "var(--ink)"], side: "right" },
  { label: "Option C", title: "What to shop for", body: "Only the pieces you're missing.", swatch: ["var(--sindoor)", "var(--zari)", "var(--thread)"], side: "right" },
] as const;

function TwinAct({ act }: { act: ActDefinition }) {
  return (
    <div className="relative h-full">
      <div className="absolute inset-x-0 top-24 flex flex-col items-center px-6 text-center md:top-28">
        <ChapterMark act={act} className="mb-4" />
        <h2 className="ft-display ft-halo text-[clamp(2.4rem,5vw,4.8rem)] leading-none text-(--silk)">
          {act.headline}
        </h2>
        <p className="ft-halo mt-4 max-w-[46ch] text-[16px] leading-relaxed text-(--silk)/90">
          {act.subcopy}
        </p>
      </div>

      {/* Three looks fan in around the figure */}
      <ol className="absolute inset-x-4 bottom-8 grid grid-cols-3 gap-2 md:inset-0 md:block">
        {LOOKS.map((look, i) => {
          const r = reveal(0.02 + i * 0.08, 0.14);
          const fromX = look.side === "left" ? -1 : 1;
          const desktopPos = [
            "md:left-[8%] md:top-[46%] md:-rotate-[5deg]",
            "md:right-[8%] md:top-[38%] md:rotate-[4deg]",
            "md:right-[14%] md:top-[64%] md:-rotate-[2deg]",
          ][i];
          return (
            <li
              key={look.label}
              className={`rounded-2xl border border-(--silk)/20 bg-(--vat)/90 p-3 backdrop-blur-sm md:absolute md:w-64 md:p-5 ${desktopPos}`}
              style={{
                opacity: r,
                translate: `calc((1 - ${r}) * ${fromX * 14}vw) 0`,
              }}
            >
              <span className="flex gap-1.5" aria-hidden="true">
                {look.swatch.map((c) => (
                  <span key={c} className="h-3 w-6 rounded-full md:h-4 md:w-9" style={{ background: c }} />
                ))}
              </span>
              <span className="ft-display mt-3 block text-[15px] text-(--zari) md:text-[18px]">{look.label}</span>
              <span className="mt-0.5 block text-[13px] font-semibold leading-snug md:text-[17px]">{look.title}</span>
              <span className="mt-1 hidden text-[14px] text-(--silk)/75 md:block">{look.body}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function WearAct({ act, verb }: { act: ActDefinition; verb: number }) {
  return (
    <div className="relative flex h-full flex-col items-center justify-end px-6 pb-12 text-center md:justify-center md:pb-0">
      <ChapterMark act={act} className="mb-4" />
      <h2 className="ft-display text-[clamp(3rem,8vw,7.5rem)] leading-none text-(--silk)">
        <span className="sr-only">{act.headline}</span>
        <span aria-hidden="true" key={verb} className="ft-swap ft-halo inline-block">
          {VERBS[verb]}
        </span>
      </h2>
      <ol aria-hidden="true" className="mt-5 flex gap-2">
        {VERBS.map((v, i) => (
          <li
            key={v}
            className={`h-1.5 rounded-full transition-all duration-500 ${
              i === verb ? "w-8 bg-(--zari)" : i < verb ? "w-3 bg-(--silk)/60" : "w-3 bg-(--silk)/20"
            }`}
          />
        ))}
      </ol>
      <p className="ft-halo mt-6 max-w-[40ch] text-[16px] leading-relaxed text-(--silk)/90 md:text-[17px]">
        {act.subcopy}
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link
          href="/create/recreate"
          data-cursor="Start"
          className="ft-magnetic inline-flex min-h-[52px] items-center rounded-full bg-(--sindoor-deep) px-8 text-[16px] font-semibold text-(--silk) transition-transform hover:scale-[1.04] hover:bg-(--sindoor-deeper)"
        >
          Recreate a screenshot
        </Link>
        <Link
          href="/home"
          className="inline-flex min-h-[52px] items-center rounded-full border border-(--silk)/40 bg-(--ink)/60 px-8 text-[16px] font-semibold text-(--silk) backdrop-blur-sm transition-colors hover:border-(--silk)"
        >
          Open your wardrobe
        </Link>
      </div>
      <p className="ft-halo mt-5 text-[14px] text-(--thread)">{act.tags.join(". ")}.</p>
    </div>
  );
}
