"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { DevControlPanel } from "./DevControlPanel";
import { ClothDataEngine, type EngineTelemetry } from "./engine";
import { FallbackSequence } from "./FallbackSequence";
import { detectInitialTier, type ExperienceTier } from "./tierSelector";

gsap.registerPlugin(ScrollTrigger);

interface LandingFilmExperienceProps {
  onActChange?: (actIndex: number) => void;
}

export function LandingFilmExperience({ onActChange }: LandingFilmExperienceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ClothDataEngine | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const [tier, setTier] = useState<ExperienceTier>("low");
  const [telemetry, setTelemetry] = useState<EngineTelemetry | null>(null);

  useEffect(() => {
    const detected = detectInitialTier();
    setTier(detected);
    if (detected === "static" || !canvasRef.current) {
      return;
    }

    const engine = new ClothDataEngine(canvasRef.current, detected, (t) => {
      setTelemetry(t);
    });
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
    const st = ScrollTrigger.create({
      trigger: container || document.body,
      start: "top top",
      end: "bottom bottom",
      scrub: true,
      onUpdate: (self) => {
        engine.setProgress(self.progress);
        if (onActChange) {
          const idx = Math.min(5, Math.floor(self.progress * 6));
          onActChange(idx);
        }
      },
    });

    return () => {
      st.kill();
      gsap.ticker.remove(tickerFn);
      lenis.destroy();
      lenisRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, [onActChange]);

  function handleForceTier(next: ExperienceTier) {
    setTier(next);
    if (next === "static") {
      engineRef.current?.dispose();
      engineRef.current = null;
      return;
    }
    if (engineRef.current) {
      engineRef.current.setTier(next, false);
    } else if (canvasRef.current) {
      engineRef.current = new ClothDataEngine(canvasRef.current, next, (t) => {
        setTelemetry(t);
      });
    }
  }

  function handleJumpToAct(progress: number) {
    const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = docHeight * progress;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(targetY, { duration: 1.1 });
    } else {
      window.scrollTo({ top: targetY, behavior: "smooth" });
    }
  }

  return (
    <>
      {tier === "static" ? (
        <div className="relative z-10 px-4 pt-16">
          <FallbackSequence />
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
        onSelectTier={handleForceTier}
        onJumpToAct={handleJumpToAct}
      />
    </>
  );
}
