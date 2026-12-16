"use client";

import { useEffect, useRef } from "react";
import { ClothDataEngine } from "./engine";
import { detectInitialTier } from "./tierSelector";

interface MatchSnapBurstProps {
  onDone: () => void;
}

/**
 * Short (< 700 ms) Low-tier particle match snap inside Recreate Result
 * when an exact or close wardrobe match lands. Immediately disposes afterwards.
 */
export function MatchSnapBurst({ onDone }: MatchSnapBurstProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const tier = detectInitialTier();
    if (tier === "static" || !canvasRef.current) {
      onDone();
      return;
    }

    const engine = new ClothDataEngine(canvasRef.current, "low");
    const startMs = performance.now();
    const durationMs = 640;
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startMs) / durationMs);
      engine.setProgress(0.64 + t * 0.1);
      if (t >= 1) {
        engine.dispose();
        onDone();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      engine.dispose();
    };
  }, [onDone]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative h-28 w-full overflow-hidden rounded-2xl border border-[#E4472B]/35 bg-[#0B0E1A]"
    >
      <canvas ref={canvasRef} className="h-full w-full block" />
      <span className="font-mono-tech absolute bottom-2 right-3 text-[10px] uppercase tracking-widest text-[#E4472B]">
        match locked
      </span>
    </div>
  );
}
