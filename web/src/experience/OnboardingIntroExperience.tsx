"use client";

import { useEffect, useRef, useState } from "react";
import { ClothDataEngine } from "./engine";
import { detectInitialTier } from "./tierSelector";

interface OnboardingIntroExperienceProps {
  onComplete: () => void;
}

/**
 * 10-second reduced onboarding intro of Acts 4 -> 5 (Recognise -> Twin),
 * skippable at any moment and auto-disposing WebGL on exit.
 */
export function OnboardingIntroExperience({ onComplete }: OnboardingIntroExperienceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phaseLabel, setPhaseLabel] = useState("Act 04 · Recognise");
  const [isStatic, setIsStatic] = useState(false);

  useEffect(() => {
    const detected = detectInitialTier();
    if (detected === "static" || !canvasRef.current) {
      setIsStatic(true);
      const t = window.setTimeout(onComplete, 6000);
      return () => window.clearTimeout(t);
    }

    // Reduced Mid/Low tier inside onboarding
    const reducedTier = detected === "high" ? "mid" : detected;
    let engine: ClothDataEngine;
    try {
      engine = new ClothDataEngine(canvasRef.current, reducedTier);
    } catch {
      // WebGL can still fail here (context limit, blocked GPU, lost context): show the still
      // version instead of taking the whole Profile page down
      setIsStatic(true);
      const t = window.setTimeout(onComplete, 6000);
      return () => window.clearTimeout(t);
    }
    const startMs = performance.now();
    const durationMs = 10_000;
    let raf = 0;

    const step = (now: number) => {
      const elapsed = now - startMs;
      const t = Math.min(1, elapsed / durationMs);
      // Scrub Acts 4 -> 5 (0.58 -> 0.90)
      const progress = 0.58 + t * 0.32;
      engine.setProgress(progress);
      setPhaseLabel(t < 0.55 ? "Act 04 · Recognise" : "Act 05 · Twin");
      if (t >= 1) {
        onComplete();
        return;
      }
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      engine.dispose();
    };
  }, [onComplete]);

  return (
    <div
      role="region"
      aria-label="Fashion Twin 10-second onboarding intro"
      className="relative overflow-hidden rounded-3xl border border-[#F6ECDD]/20 bg-[#052B30] p-5 text-[#F6ECDD]"
    >
      <div className="relative h-64 w-full overflow-hidden rounded-2xl bg-[#052B30]">
        {isStatic ? (
          <img
            src="/posters/act-4.svg"
            alt="Recognise outfit pieces and match to your wardrobe"
            className="h-full w-full object-cover"
          />
        ) : (
          <canvas ref={canvasRef} aria-hidden="true" className="h-full w-full block" />
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <div>
          <p className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#F5A524]">
            {phaseLabel}
          </p>
          <p className="font-editorial text-lg text-[#F6ECDD]">
            Screenshot → Wardrobe Match → Complete Look
          </p>
        </div>
        <button
          type="button"
          onClick={onComplete}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[#F6ECDD]/30 px-4 text-xs font-semibold text-[#F6ECDD] hover:border-[#F6ECDD]"
        >
          Skip Intro
        </button>
      </div>
    </div>
  );
}
