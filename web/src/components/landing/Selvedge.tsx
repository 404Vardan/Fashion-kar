"use client";

import { ACTS } from "@/experience/actsData";

interface SelvedgeProps {
  activeAct: number;
  onJump: (actIndex: number) => void;
  /** Fades the rail out (e.g. once the film has ended). */
  hidden?: boolean;
}

/**
 * Scroll progress drawn as a fabric selvedge: one woven band per act, sized to
 * the act's share of the film. Bands fill with zari as the film plays through
 * them (driven by the --ft-p custom property, 0–1, set on <html>).
 */
export function Selvedge({ activeAct, onJump, hidden = false }: SelvedgeProps) {
  return (
    <nav
      aria-label="Film chapters"
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      className={`pointer-events-none fixed z-30 transition-opacity duration-500 ${hidden ? "opacity-0" : "opacity-100"} max-md:inset-x-5 max-md:top-[62px] md:bottom-8 md:left-5 md:top-24`}
    >
      <ol className="flex h-full gap-1.5 max-md:h-[3px] md:w-7 md:flex-col md:gap-2">
        {ACTS.map((act, idx) => {
          const span = act.scrollEnd - act.scrollStart;
          const fill = `clamp(0, calc((var(--ft-p, 0) - ${act.scrollStart}) / ${span}), 1)`;
          const isActive = idx === activeAct;
          return (
            <li key={act.id} className="relative min-h-0 min-w-0" style={{ flex: `${span} 1 0` }}>
              <button
                type="button"
                onClick={() => onJump(idx)}
                aria-current={isActive ? "step" : undefined}
                aria-label={`${act.title} (${act.hindi})`}
                className="group pointer-events-auto relative block h-full w-full md:w-7"
              >
                <span
                  aria-hidden="true"
                  className={`absolute overflow-hidden max-md:inset-0 md:inset-y-0 md:left-0 md:w-2 md:ft-weft ${
                    isActive ? "text-[#F6ECDD]/45" : "text-[#F6ECDD]/22"
                  } max-md:bg-[#F6ECDD]/18`}
                >
                  <span
                    className="absolute inset-0 origin-left bg-[#F5A524] md:hidden"
                    style={{ transform: `scaleX(${fill})` }}
                  />
                  <span
                    className="absolute inset-0 hidden origin-top bg-[#F5A524] md:block"
                    style={{ transform: `scaleY(${fill})` }}
                  />
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute left-5 top-0 hidden whitespace-nowrap text-[13px] leading-none transition-opacity duration-300 md:flex md:items-baseline md:gap-2 ${
                    "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                  }`}
                >
                  <span className="ft-display text-[15px] text-[#F5A524]">{act.hindi}</span>
                  <span className="text-[#F6ECDD]/80">{act.title}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
