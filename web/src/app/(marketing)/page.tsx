"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ACTS } from "@/experience/actsData";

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

  // Load Three.js + Lenis + GSAP strictly after first content paint
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setMount3D(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);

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

      {mount3D && <LandingFilmExperience onActChange={setActiveAct} />}

      {/* Minimal fixed editorial header */}
      <header className="fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b border-[#F2EBDD]/10 bg-[#0B0E1A]/75 px-5 py-3.5 backdrop-blur-md md:px-10">
        <div className="flex items-center gap-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#E4472B]" aria-hidden="true" />
          <span className="font-mono-tech text-xs uppercase tracking-[0.24em] text-[#F2EBDD]">
            Fashion Twin
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono-tech hidden text-[11px] text-[#F2EBDD]/65 sm:inline">
            Act {ACTS[activeAct]?.number ?? "01"} · {ACTS[activeAct]?.title ?? "Thread"}
          </span>
          <Link
            href="#act-4-recognise"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#F2EBDD]/30 px-4 text-xs font-semibold text-[#F2EBDD] hover:border-[#F2EBDD]"
          >
            See Recognise Act
          </Link>
        </div>
      </header>

      {/* Master scroll container: real selectable DOM text for all 6 acts */}
      <main id="cloth-film-timeline" className="relative z-10">
        {ACTS.map((act, idx) => (
          <section
            key={act.id}
            id={act.id}
            aria-label={`Act ${act.number}: ${act.title}`}
            className="mx-auto flex min-h-[100svh] max-w-5xl flex-col justify-end px-6 pb-20 pt-28 md:justify-center md:px-12"
          >
            <div className="max-w-xl space-y-4 rounded-3xl bg-[#0B0E1A]/55 p-5 backdrop-blur-xs md:bg-transparent md:p-0 md:backdrop-blur-none">
              <p className="font-mono-tech text-xs uppercase tracking-[0.24em] text-[#D9A441]">
                Act {act.number} · {act.title}
              </p>
              <h1 className="font-editorial text-4xl leading-[1.08] tracking-tight text-[#F2EBDD] md:text-6xl">
                {act.headline}
              </h1>
              <p className="max-w-md text-sm leading-relaxed text-[#F2EBDD]/82 md:text-base">
                {act.subcopy}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {act.tags.map((tag) => (
                  <span
                    key={tag}
                    className="font-mono-tech rounded-full border border-[#F2EBDD]/20 bg-[#0B0E1A]/75 px-3 py-1 text-[11px] text-[#F2EBDD]/90"
                  >
                    {tag}
                  </span>
                ))}
              </div>

              {idx === 0 && (
                <p className="font-mono-tech pt-4 text-[11px] uppercase tracking-[0.2em] text-[#F2EBDD]/55">
                  Scroll to weave ↓
                </p>
              )}

              {act.number === "06" && (
                <div className="flex flex-wrap gap-3 pt-4">
                  <Link
                    href="#act-4-recognise"
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#E4472B] px-6 text-sm font-semibold text-[#F2EBDD] hover:bg-[#cf3c22]"
                  >
                    Explore Recognise Act
                  </Link>
                  <Link
                    href="#act-1-thread"
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#F2EBDD]/35 bg-[#0B0E1A]/70 px-6 text-sm font-semibold text-[#F2EBDD] hover:border-[#F2EBDD]"
                  >
                    Replay From Thread
                  </Link>
                </div>
              )}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
