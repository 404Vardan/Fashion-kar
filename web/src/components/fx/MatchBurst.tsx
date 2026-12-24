"use client";

import { useEffect } from "react";
import { prefersReducedMotion } from "@/lib/fx";

const THREADS = 12;

/**
 * "Match locked": loose threads pull in from the edges and knot into a rani-pink ring when
 * Recreate finds a wardrobe match. Pure SVG + CSS (it used to start a second WebGL engine),
 * about 900 ms, then calls onDone.
 */
export function MatchBurst({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, prefersReducedMotion() ? 600 : 1500);
    return () => window.clearTimeout(t);
  }, [onDone]);

  return (
    <div
      aria-hidden="true"
      className="fx-match pointer-events-none relative h-28 w-full overflow-hidden rounded-2xl border border-[#E8317A]/35 bg-[#052B30]"
    >
      <svg viewBox="-100 -50 200 100" className="absolute inset-0 h-full w-full">
        {Array.from({ length: THREADS }, (_, i) => {
          const a = (i / THREADS) * Math.PI * 2;
          const x = Math.cos(a) * 130;
          const y = Math.sin(a) * 70;
          return (
            <path
              key={i}
              className="fx-match-thread"
              d={`M ${x} ${y} Q ${x * 0.35 + (i % 2 ? 14 : -14)} ${y * 0.35} ${Math.cos(a) * 17} ${Math.sin(a) * 17}`}
              stroke={i % 3 === 0 ? "#F5A524" : i % 3 === 1 ? "#E8317A" : "#0F9CA4"}
              style={{ animationDelay: `${(i % 4) * 40}ms` }}
            />
          );
        })}
        <circle className="fx-match-ring" r="17" />
        <circle className="fx-match-core" r="5" />
      </svg>
      <span className="fx-match-label font-mono-tech absolute bottom-2 right-3 text-[10px] uppercase tracking-widest text-[#E8317A]">
        match locked
      </span>
    </div>
  );
}
