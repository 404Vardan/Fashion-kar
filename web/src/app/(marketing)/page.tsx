"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { Selvedge } from "@/components/landing/Selvedge";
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

function garmentIndexFor(progress: number): number {
  let idx = 0;
  GARMENT_STARTS.forEach((start, i) => {
    if (progress >= start) idx = i;
  });
  return idx;
}

function setProgressVar(progress: number) {
  document.documentElement.style.setProperty("--ft-p", progress.toFixed(4));
}

export default function MarketingLandingPage() {
  const [mount3D, setMount3D] = useState(false);
  const [activeAct, setActiveAct] = useState(0);
  const [isStatic, setIsStatic] = useState(false);
  const [garment, setGarment] = useState(0);
  const [filmEnded, setFilmEnded] = useState(false);
  const [headerOnFooter, setHeaderOnFooter] = useState(false);
  const jumpRef = useRef<((progress: number) => void) | null>(null);

  // Load Three.js + Lenis + GSAP strictly after first content paint
  useEffect(() => {
    const id = requestAnimationFrame(() => setMount3D(true));
    return () => {
      cancelAnimationFrame(id);
      document.documentElement.style.removeProperty("--ft-p");
    };
  }, []);

  const handleProgress = useCallback((progress: number) => {
    setProgressVar(progress);
    setGarment(garmentIndexFor(progress));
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

  // Hide the chapter rail once the footer takes over the screen
  useEffect(() => {
    const footer = document.getElementById("landing-footer");
    if (!footer) return;
    const observer = new IntersectionObserver(
      ([entry]) => setFilmEnded(entry.isIntersecting),
      { rootMargin: "0px 0px -40% 0px" }
    );
    // Separate line at the very top: tint the header only once it sits over the footer
    const headerObserver = new IntersectionObserver(
      ([entry]) => setHeaderOnFooter(entry.isIntersecting),
      { rootMargin: "0px 0px -92% 0px" }
    );
    observer.observe(footer);
    headerObserver.observe(footer);
    return () => {
      observer.disconnect();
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
    <div className="relative min-h-screen bg-[#052B30] text-[#F6ECDD] selection:bg-[#F5A524] selection:text-[#052B30]">
      {/* Pre-3D instant first paint backdrop */}
      {!mount3D && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#052B30]"
        >
          <img src="/posters/act-1.svg" alt="" className="h-full w-full object-cover opacity-55" />
        </div>
      )}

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
          headerOnFooter ? "from-[#A3154F] via-[#A3154F]/80" : "from-[#052B30] via-[#052B30]/80"
        }`}
      >
        <Link href="/" className="group flex items-baseline gap-2.5" aria-label="Fashion Twin home">
          <span className="ft-display text-[22px] leading-none text-[#F6ECDD] md:text-[26px]">
            Fashion Twin
          </span>
          <span className="ft-display hidden text-[15px] leading-none text-[#F5A524] sm:inline">
            फ़ैशन ट्विन
          </span>
        </Link>
        <Link
          href="/home"
          className="inline-flex min-h-[44px] items-center rounded-full border border-[#F6ECDD]/30 bg-[#052B30]/40 px-5 text-[14px] font-semibold text-[#F6ECDD] backdrop-blur-sm transition-colors hover:border-[#F6ECDD] hover:bg-[#F6ECDD] hover:text-[#052B30]"
        >
          Open the app
        </Link>
      </header>

      <Selvedge activeAct={activeAct} onJump={jumpToAct} hidden={filmEnded} />

      {/* Scrims keep copy at >= 4.5:1 over every frame. No z-index: they share the
          canvas's stacking layer so the hero headline can blend with the threads. */}
      {!isStatic && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 bottom-0 h-[62vh] bg-gradient-to-t from-[#052B30] via-[#052B30]/90 to-transparent md:hidden"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-y-0 left-0 hidden w-[52vw] bg-gradient-to-r from-[#052B30]/92 via-[#052B30]/70 to-transparent md:block"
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
              className="relative"
              style={{ height: `${actSectionHeightVh(idx)}svh` }}
            >
              {idx === 0 ? (
                <Hero act={act} />
              ) : (
                <div className="sticky top-0 mx-auto flex h-[100svh] max-w-6xl flex-col justify-end px-6 pb-12 pt-28 md:justify-center md:pl-20 md:pr-12">
                  <div data-act-copy className="max-w-xl md:w-[46%]">
                    <ActCopy act={act} garment={garment} />
                  </div>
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

function Hero({ act }: { act: ActDefinition }) {
  const [first, ...rest] = act.headline.split(" begins ");
  return (
    <div className="flex h-[100svh] flex-col justify-end px-6 pb-12 pt-28 md:px-20 md:pb-16">
      <p className="ft-hero-fade mb-5 flex items-baseline gap-3 text-[15px] text-[#F6ECDD]/75">
        <span className="ft-display text-[22px] text-[#F5A524]">{act.hindi}</span>
        <span>{act.title}</span>
      </p>
      <h1 className="ft-display text-[clamp(3.1rem,8.1vw,9rem)] leading-[0.92] text-[#F6ECDD]">
        <span className="ft-hero-line">{first}</span>
        <span className="ft-hero-line">{rest.length ? `begins ${rest.join(" begins ")}` : ""}</span>
      </h1>
      <span
        aria-hidden="true"
        className="ft-hero-thread mt-7 block h-px w-full max-w-[52rem] bg-gradient-to-r from-[#F5A524] via-[#F5A524]/60 to-transparent"
      />
      <div className="ft-hero-fade mt-6 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <p className="max-w-[34ch] text-[17px] leading-relaxed text-[#F6ECDD]/85 md:text-lg">
          Fashion Twin turns any outfit you see into pieces you already own. Scroll to watch
          the thread become a wardrobe.
        </p>
        <Link
          href="/create/recreate"
          className="inline-flex min-h-[48px] w-fit items-center rounded-full bg-[#C81E63] px-7 text-[15px] font-semibold text-[#F6ECDD] transition-colors hover:bg-[#A9164F]"
        >
          Recreate a screenshot
        </Link>
      </div>
    </div>
  );
}

function ActLabel({ act }: { act: ActDefinition }) {
  return (
    <p className="flex items-baseline gap-3 text-[15px] text-[#F6ECDD]/75">
      <span className="ft-display text-[22px] text-[#F5A524]">{act.hindi}</span>
      <span>{act.title}</span>
    </p>
  );
}

function ActCopy({ act, garment }: { act: ActDefinition; garment: number }) {
  const isFinale = act.number === "06";
  return (
    <div className="space-y-5">
      <ActLabel act={act} />
      {isFinale ? (
        <h2 className="ft-display text-[clamp(2.6rem,5.6vw,5.4rem)] leading-[0.95] text-[#F6ECDD]">
          {act.headline
            .split(". ")
            .map((verb) => verb.replace(/\.$/, ""))
            .map((verb) => (
              <span key={verb} className="block">
                {verb}.
              </span>
            ))}
        </h2>
      ) : (
        <h2 className="ft-display text-[clamp(2.4rem,5vw,4.6rem)] leading-[1] text-[#F6ECDD]">
          {act.headline}
        </h2>
      )}
      <p className="max-w-[44ch] text-[16px] leading-relaxed text-[#F6ECDD]/85 md:text-[17px]">
        {act.subcopy}
      </p>
      <ActDetail act={act} garment={garment} />
    </div>
  );
}

function ActDetail({ act, garment }: { act: ActDefinition; garment: number }) {
  switch (act.number) {
    case "03":
      // Roll-call that lights each garment as it forms in the film
      return (
        <ul className="flex flex-wrap items-baseline gap-x-5 gap-y-1 pt-1" aria-label="Garments in this act">
          {act.tags.map((name, i) => (
            <li
              key={name}
              aria-current={i === garment ? "true" : undefined}
              className={`ft-display text-[clamp(1.5rem,2.4vw,2.1rem)] leading-tight transition-colors duration-500 ${
                i === garment ? "text-[#F5A524]" : "text-[#F6ECDD]/30"
              }`}
            >
              {name}
            </li>
          ))}
        </ul>
      );
    case "04":
      // Swing tag: the match result as a tailor would write it
      return (
        <dl className="relative mt-2 w-full max-w-sm rounded-[3px] border border-[#F6ECDD]/20 bg-[#052B30]/85 px-5 pb-4 pt-6 text-[15px]">
          <span
            aria-hidden="true"
            className="absolute left-5 top-0 h-3 w-3 -translate-y-1/2 rounded-full border border-[#F6ECDD]/40 bg-[#052B30]"
          />
          {[
            { slot: "Top", result: "Exact match", score: "91%", tone: "text-[#FF6FA8]" },
            { slot: "Bottom", result: "Close match", score: "84%", tone: "text-[#FF6FA8]" },
            { slot: "Accessory", result: "Missing", score: "", tone: "text-[#F6ECDD]/50" },
          ].map((row) => (
            <div
              key={row.slot}
              className="flex items-baseline justify-between gap-4 border-b border-dashed border-[#F6ECDD]/15 py-2.5 last:border-b-0"
            >
              <dt className="text-[#F6ECDD]/70">{row.slot}</dt>
              <dd className={`${row.tone} font-medium`}>
                {row.result}
                {row.score && <span className="ml-2 tabular-nums text-[#F6ECDD]/90">{row.score}</span>}
              </dd>
            </div>
          ))}
        </dl>
      );
    case "05":
      return (
        <ol className="space-y-2 pt-1 text-[15px] text-[#F6ECDD]/85">
          {act.tags.map((option) => {
            const [label, text] = option.split(": ");
            return (
              <li key={option} className="flex gap-3">
                <span className="ft-display w-20 shrink-0 text-[17px] text-[#F5A524]">{label}</span>
                <span>{text}</span>
              </li>
            );
          })}
        </ol>
      );
    case "06":
      return (
        <div className="space-y-5 pt-2">
          <div className="flex flex-wrap gap-3">
            <Link
              href="/create/recreate"
              className="inline-flex min-h-[48px] items-center rounded-full bg-[#C81E63] px-7 text-[15px] font-semibold text-[#F6ECDD] transition-colors hover:bg-[#A9164F]"
            >
              Recreate a screenshot
            </Link>
            <Link
              href="/home"
              className="inline-flex min-h-[48px] items-center rounded-full border border-[#F6ECDD]/35 bg-[#052B30]/70 px-7 text-[15px] font-semibold text-[#F6ECDD] transition-colors hover:border-[#F6ECDD]"
            >
              Open your wardrobe
            </Link>
          </div>
          <p className="text-[14px] text-[#F6ECDD]/60">{act.tags.join(". ")}.</p>
        </div>
      );
    default:
      return (
        <p className="text-[15px] text-[#F6ECDD]/60">{act.tags.join(", ")}</p>
      );
  }
}
