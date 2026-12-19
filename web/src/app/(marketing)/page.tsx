"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ACTS } from "@/experience/actsData";
import { actSectionHeightVh } from "@/experience/scrollMap";

const LandingFilmExperience = dynamic(
  () =>
    import("@/experience/LandingFilmExperience").then(
      (mod) => mod.LandingFilmExperience
    ),
  { ssr: false }
);

export default function MarketingLandingPage() {
  const [mount3D, setMount3D] = useState(false);
  const [activeAct, setActiveAct] = useState(0);
  const [isStatic, setIsStatic] = useState(false);

  // Load Three.js + Lenis + GSAP strictly after first content paint
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setMount3D(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Static fallback has no scroll timeline: track the act in view for the header label
  useEffect(() => {
    if (!isStatic) return;
    const sections = ACTS.map((a) => document.getElementById(a.id)).filter(
      (n): n is HTMLElement => Boolean(n)
    );
    if (sections.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = ACTS.findIndex((a) => a.id === entry.target.id);
            if (idx >= 0) setActiveAct(idx);
          }
        }
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    sections.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [isStatic]);

  return (
    <div className="relative min-h-screen bg-[#0B0E1A] text-[#F2EBDD] selection:bg-[#E4472B] selection:text-[#F2EBDD]">
      {/* Pre-3D instant FCP poster backdrop */}
      {!mount3D && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0B0E1A]"
        >
          <img
            src="/posters/act-1.svg"
            alt=""
            className="h-full w-full object-cover opacity-55"
          />
        </div>
      )}

      {mount3D && (
        <LandingFilmExperience
          onActChange={setActiveAct}
          onStaticChange={setIsStatic}
        />
      )}

      {/* Minimal fixed editorial header */}
      <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b border-[#F2EBDD]/10 bg-[#0B0E1A]/85 px-5 py-3.5 backdrop-blur-md md:px-10">
        <div className="flex items-center gap-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#E4472B]" aria-hidden="true" />
          <span className="font-mono-tech text-xs uppercase tracking-[0.24em] text-[#F2EBDD]">
            Fashion Twin
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono-tech hidden text-[11px] text-[#F2EBDD]/75 sm:inline">
            Act {ACTS[activeAct]?.number ?? "01"} · {ACTS[activeAct]?.title ?? "Thread"}
          </span>
          <Link
            href="/home"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#F2EBDD]/30 px-4 text-xs font-semibold text-[#F2EBDD] hover:border-[#F2EBDD]"
          >
            Open App
          </Link>
        </div>
      </header>

      {/* Protective scrims ensuring >= 4.5:1 text contrast over every frame */}
      {!isStatic && (
        <>
          {/* Mobile bottom scrim */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 bottom-0 z-[5] h-[54vh] bg-gradient-to-t from-[#0B0E1A] via-[#0B0E1A]/92 to-transparent md:hidden"
          />
          {/* Desktop left-column scrim */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-y-0 left-0 z-[5] hidden w-[54vw] bg-gradient-to-r from-[#0B0E1A]/95 via-[#0B0E1A]/82 to-transparent md:block"
          />
        </>
      )}

      {/* Master scroll container: real selectable DOM text for all 6 acts */}
      {!isStatic && (
        <main id="cloth-film-timeline" className="relative z-10">
          {ACTS.map((act, idx) => (
            <section
              key={act.id}
              id={act.id}
              aria-label={`Act ${act.number}: ${act.title}`}
              className="relative"
              style={{ height: `${actSectionHeightVh(idx)}svh` }}
            >
              <div className="sticky top-0 mx-auto flex h-[100svh] max-w-6xl flex-col justify-end px-6 pb-10 pt-24 md:justify-center md:px-12">
              <div data-act-copy className="max-w-lg space-y-4 md:w-[46%] md:py-10">
                <p className="font-mono-tech text-xs uppercase tracking-[0.24em] text-[#D9A441]">
                  Act {act.number} · {act.title}
                </p>
                {idx === 0 ? (
                  <h1 className="font-editorial text-4xl leading-[1.08] tracking-tight text-[#F2EBDD] md:text-6xl">
                    {act.headline}
                  </h1>
                ) : (
                  <h2 className="font-editorial text-4xl leading-[1.08] tracking-tight text-[#F2EBDD] md:text-6xl">
                    {act.headline}
                  </h2>
                )}
                <p className="max-w-md text-sm leading-relaxed text-[#F2EBDD]/88 md:text-base">
                  {act.subcopy}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {act.tags.map((tag) => (
                    <span
                      key={tag}
                      className="font-mono-tech rounded-full border border-[#F2EBDD]/25 bg-[#0B0E1A]/90 px-3 py-1 text-[11px] text-[#F2EBDD]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {idx === 0 && (
                  <p className="font-mono-tech pt-3 text-[11px] uppercase tracking-[0.2em] text-[#F2EBDD]/70">
                    Scroll to weave ↓
                  </p>
                )}

                {act.number === "06" && (
                  <div className="flex flex-wrap gap-3 pt-4">
                    <Link
                      href="/create/recreate"
                      className="inline-flex min-h-[44px] items-center rounded-full bg-[#E4472B] px-6 text-sm font-semibold text-[#F2EBDD] hover:bg-[#cf3c22]"
                    >
                      Recreate a Screenshot
                    </Link>
                    <Link
                      href="/home"
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#F2EBDD]/35 bg-[#0B0E1A]/85 px-6 text-sm font-semibold text-[#F2EBDD] hover:border-[#F2EBDD]"
                    >
                      Enter Digital Wardrobe
                    </Link>
                  </div>
                )}
              </div>
              </div>
            </section>
          ))}
        </main>
      )}
    </div>
  );
}
