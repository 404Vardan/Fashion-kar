"use client";

import { useEffect, useState } from "react";
import { ACTS } from "./actsData";
import type { EngineTelemetry } from "./engine";
import type { ExperienceTier } from "./tierSelector";

interface DevControlPanelProps {
  telemetry: EngineTelemetry | null;
  activeTier: ExperienceTier;
  tierReason: string;
  onSelectTier: (tier: ExperienceTier) => void;
  onJumpToAct: (scrollProgress: number) => void;
}

export function DevControlPanel({
  telemetry,
  activeTier,
  tierReason,
  onSelectTier,
  onJumpToAct,
}: DevControlPanelProps) {
  const [debugQuery, setDebugQuery] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setDebugQuery(new URLSearchParams(window.location.search).get("debug") === "1");
    }
  }, []);

  if (process.env.NODE_ENV === "production" && !debugQuery) {
    return null;
  }

  return (
    <aside
      aria-label="3D Experience Developer Controls"
      className="fixed bottom-4 right-4 z-50 w-76 rounded-2xl border border-[#F2EBDD]/20 bg-[#0B0E1A]/92 p-3.5 text-xs text-[#F2EBDD] shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-[#F2EBDD]/15 pb-2">
        <span className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#D9A441]">
          3D Debug ({activeTier})
        </span>
        <span className="font-mono-tech text-[10px] text-[#F2EBDD]/80">
          GPU: {telemetry?.gpuTimeLabel ?? "not measured"}
        </span>
      </div>

      <p className="font-mono-tech mt-2 text-[10px] leading-snug text-[#F2EBDD]/80">
        {telemetry?.tierReason || tierReason}
      </p>

      <div className="mt-1.5 flex items-center justify-between font-mono-tech text-[10px] text-[#F2EBDD]/75">
        <span>Particles: {(telemetry?.particles ?? 0).toLocaleString()}</span>
        <span>DPR: {telemetry?.dpr ?? 1}</span>
      </div>

      <div className="mt-2.5">
        <p className="font-mono-tech mb-1 text-[10px] uppercase text-[#F2EBDD]/60">
          Force Tier
        </p>
        <div className="grid grid-cols-4 gap-1">
          {(["high", "mid", "low", "static"] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => onSelectTier(tier)}
              className={`min-h-[32px] rounded-lg border px-1 font-mono-tech text-[10px] uppercase ${
                activeTier === tier
                  ? "border-[#E4472B] bg-[#E4472B] text-[#F2EBDD]"
                  : "border-[#F2EBDD]/20 text-[#F2EBDD]/80 hover:border-[#F2EBDD]/50"
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2.5">
        <p className="font-mono-tech mb-1 text-[10px] uppercase text-[#F2EBDD]/60">
          Jump to Act
        </p>
        <div className="grid grid-cols-3 gap-1">
          {ACTS.map((act) => (
            <button
              key={act.id}
              type="button"
              onClick={() => onJumpToAct(act.shotProgress)}
              className="min-h-[32px] rounded-lg border border-[#F2EBDD]/20 px-1.5 font-mono-tech text-[10px] text-[#F2EBDD]/85 hover:border-[#D9A441]"
            >
              {act.number} {act.title}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
