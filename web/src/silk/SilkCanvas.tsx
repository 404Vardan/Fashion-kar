"use client";

import { useEffect, useRef } from "react";
import type { SilkStage } from "./silkStage";

interface SilkCanvasProps {
  /** Receives the running scene once WebGL is up. */
  onReady: (stage: SilkStage) => void;
  onUnavailable: () => void;
}

/** Full-screen, fixed WebGL canvas behind the landing page. */
export default function SilkCanvas({ onReady, onUnavailable }: SilkCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const probe = document.createElement("canvas").getContext("webgl2");
    if (!probe) {
      onUnavailable();
      return;
    }
    probe.getExtension("WEBGL_lose_context")?.loseContext();

    let stage: SilkStage | null = null;
    let cancelled = false;
    const toNdc = (e: PointerEvent) => [
      (e.clientX / window.innerWidth) * 2 - 1,
      -(e.clientY / window.innerHeight) * 2 + 1,
    ] as const;
    const onMove = (e: PointerEvent) => stage?.setPointer(...toNdc(e));
    const onDown = (e: PointerEvent) => stage?.ripple(...toNdc(e));

    import("./silkStage").then(({ SilkStage }) => {
      if (cancelled) return;
      try {
        stage = new SilkStage({
          canvas,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        });
      } catch {
        onUnavailable();
        return;
      }
      stage.start();
      canvas.dataset.ready = "1";
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerdown", onDown, { passive: true });
      onReady(stage);
    });

    return () => {
      cancelled = true;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      stage?.dispose();
      stage = null;
    };
  }, [onReady, onUnavailable]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="ft-silk-canvas pointer-events-none fixed inset-0 z-0 block h-full w-full opacity-0 transition-opacity duration-[1400ms] data-[ready='1']:opacity-100"
    />
  );
}
