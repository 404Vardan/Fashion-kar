"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { DevControlPanel } from "./DevControlPanel";
import { ClothDataEngine, type EngineTelemetry } from "./engine";
import { FallbackSequence } from "./FallbackSequence";
import { progressFromScroll, scrollForProgress } from "./scrollMap";
import {
  detectInitialTierWithReason,
  type ExperienceTier,
} from "./tierSelector";

gsap.registerPlugin(ScrollTrigger);

interface LandingFilmExperienceProps {
  onActChange?: (actIndex: number) => void;
  onStaticChange?: (isStatic: boolean) => void;
  /** Called on every scroll update with the master timeline progress (0–1). */
  onProgress?: (progress: number) => void;
  /** Receives a function that smoothly scrolls to a timeline progress. */
  registerJump?: (jump: ((progress: number) => void) | null) => void;
}

export function LandingFilmExperience({
  onActChange,
  onStaticChange,
  onProgress,
  registerJump,
}: LandingFilmExperienceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ClothDataEngine | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const [tier, setTier] = useState<ExperienceTier>("low");
  const [tierReason, setTierReason] = useState<string>("Detecting WebGL2 capability...");
  const [canForceLowTier, setCanForceLowTier] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState<EngineTelemetry | null>(null);

  function startWebGLSession(
    selectedTier: Exclude<ExperienceTier, "static">,
    reason: string
  ) {
    if (!canvasRef.current) return null;
    const engine = new ClothDataEngine(
      canvasRef.current,
      selectedTier,
      (t) => setTelemetry(t),
      reason
    );
    engineRef.current = engine;

    const lenis = new Lenis({
      duration: 1.25,
      smoothWheel: true,
      wheelMultiplier: 0.9,
      touchMultiplier: 1.1,
    });
    lenisRef.current = lenis;
    lenis.on("scroll", ScrollTrigger.update);

    const tickerFn = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tickerFn);
    gsap.ticker.lagSmoothing(0);

    const container = document.getElementById("cloth-film-timeline");
    let lastAct = -1;
    const syncTimeline = () => {
      const { progress, actIndex } = progressFromScroll();
      engine.setProgress(progress);
      onProgress?.(progress);
      if (actIndex !== lastAct) {
        lastAct = actIndex;
        onActChange?.(actIndex);
      }
    };
    const st = ScrollTrigger.create({
      trigger: container || document.body,
      start: "top top",
      end: "bottom bottom",
      onUpdate: syncTimeline,
      onRefresh: syncTimeline,
    });
    (window as unknown as Record<string, unknown>).__FT_SCROLL_FOR_PROGRESS__ =
      scrollForProgress;
    syncTimeline();
    registerJump?.((p) => lenis.scrollTo(scrollForProgress(p), { duration: 1.4 }));

    return () => {
      registerJump?.(null);
      st.kill();
      delete (window as unknown as Record<string, unknown>).__FT_SCROLL_FOR_PROGRESS__;
      gsap.ticker.remove(tickerFn);
      lenis.destroy();
      lenisRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }

  useEffect(() => {
    const detected = detectInitialTierWithReason();
    setTier(detected.tier);
    setTierReason(detected.reason);
    setCanForceLowTier(detected.canForceLowTier);
    onStaticChange?.(detected.tier === "static");

    if (detected.tier === "static") {
      return;
    }

    let cleanup: (() => void) | null = null;
    const raf = requestAnimationFrame(() => {
      if (detected.tier !== "static") {
        cleanup = startWebGLSession(detected.tier, detected.reason);
      }
    });

    return () => {
      cancelAnimationFrame(raf);
      cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleForceTier(next: ExperienceTier) {
    const nextReason =
      next === "static"
        ? "Static mode: manually selected."
        : `Manually forced ${next} tier.`;
    setTier(next);
    setTierReason(nextReason);
    onStaticChange?.(next === "static");

    if (next === "static") {
      engineRef.current?.dispose();
      engineRef.current = null;
      return;
    }

    if (engineRef.current) {
      engineRef.current.setTier(next, false, nextReason);
    } else {
      requestAnimationFrame(() => {
        startWebGLSession(next, nextReason);
      });
    }
  }

  function handleJumpToAct(progress: number) {
    const targetY = scrollForProgress(progress);
    if (lenisRef.current) {
      lenisRef.current.scrollTo(targetY, { duration: 1.0 });
    } else {
      window.scrollTo({ top: targetY, behavior: "smooth" });
    }
    engineRef.current?.setProgress(progress);
  }

  return (
    <>
      {tier === "static" ? (
        <div className="relative z-10 px-6 pt-24 md:px-20">
          <FallbackSequence
            reason={tierReason}
            canForceLowTier={canForceLowTier}
            onPlayLowTier={() => handleForceTier("low")}
          />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0B0E1A]"
        >
          <canvas ref={canvasRef} className="h-full w-full block" />
        </div>
      )}
      <DevControlPanel
        telemetry={telemetry}
        activeTier={tier}
        tierReason={tierReason}
        onSelectTier={handleForceTier}
        onJumpToAct={handleJumpToAct}
      />
    </>
  );
}
