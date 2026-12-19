import Link from "next/link";
import { ACTS } from "./actsData";

/** Turn the tier selector's diagnostic reason into plain visitor-facing copy. */
function friendlyReason(reason: string): string {
  const r = reason.toLowerCase();
  if (r.includes("reduced-motion")) {
    return "Showing the still version because your device asks for reduced motion.";
  }
  if (r.includes("software") || r.includes("hardware acceleration")) {
    return "Showing the still version because hardware acceleration is off in this browser.";
  }
  if (r.includes("webgl") || r.includes("floating-point")) {
    return "Showing the still version because this browser can't run the 3D film.";
  }
  if (r.includes("manually")) return "Showing the still version.";
  return reason;
}

interface FallbackSequenceProps {
  compact?: boolean;
  reason?: string;
  canForceLowTier?: boolean;
  onPlayLowTier?: () => void;
}

export function FallbackSequence({
  compact = false,
  reason,
  canForceLowTier = false,
  onPlayLowTier,
}: FallbackSequenceProps) {
  const items = compact ? [ACTS[3], ACTS[4]] : ACTS;
  return (
    <div className="pb-8 pt-6">
      {reason && (
        <div
          role="status"
          className="mx-auto mb-6 flex max-w-6xl flex-wrap items-center justify-between gap-3 border-y border-[#F2EBDD]/15 px-1 py-3 text-[14px] text-[#F2EBDD]/75 md:px-0"
        >
          <span>{friendlyReason(reason)}</span>
          {canForceLowTier && onPlayLowTier && (
            <button
              type="button"
              onClick={onPlayLowTier}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E4472B] px-5 text-[14px] font-semibold text-[#F2EBDD] transition-colors hover:bg-[#E4472B]"
            >
              Play the animation
            </button>
          )}
        </div>
      )}

      {items.map((act, idx) => (
        <section
          key={act.id}
          id={act.id}
          aria-label={`${act.title}: ${act.headline}`}
          className="mx-auto max-w-6xl border-b border-[#F2EBDD]/10 py-14 last:border-b-0 md:py-20"
        >
          <div
            className={`grid gap-10 md:grid-cols-[1.05fr_1fr] md:items-center ${
              idx % 2 === 1 ? "md:[&>*:first-child]:order-2" : ""
            }`}
          >
            <div className="space-y-5">
              <p className="flex items-baseline gap-3 text-[15px] text-[#F2EBDD]/75">
                <span className="ft-display text-[22px] text-[#D9A441]">{act.hindi}</span>
                <span>{act.title}</span>
              </p>
              {idx === 0 && !compact ? (
                <h1 className="font-editorial text-[clamp(2.6rem,6vw,5.2rem)] leading-[0.98] text-[#F2EBDD]">
                  {act.headline}
                </h1>
              ) : (
                <h2 className="font-editorial text-[clamp(2.2rem,4.4vw,3.8rem)] leading-[1.02] text-[#F2EBDD]">
                  {act.headline}
                </h2>
              )}
              <p className="max-w-[44ch] text-[16px] leading-relaxed text-[#F2EBDD]/85">
                {act.subcopy}
              </p>
              <p className="text-[15px] text-[#F2EBDD]/60">{act.tags.join(", ")}</p>
              {act.number === "06" && (
                <div className="flex flex-wrap gap-3 pt-2">
                  <Link
                    href="/create/recreate"
                    className="inline-flex min-h-[48px] items-center rounded-full bg-[#E4472B] px-7 text-[15px] font-semibold text-[#F2EBDD]"
                  >
                    Recreate a screenshot
                  </Link>
                  <Link
                    href="/home"
                    className="inline-flex min-h-[48px] items-center rounded-full border border-[#F2EBDD]/30 px-7 text-[15px] font-semibold text-[#F2EBDD]"
                  >
                    Open your wardrobe
                  </Link>
                </div>
              )}
            </div>
            <img
              src={act.poster}
              alt={`${act.title}: illustration`}
              className="h-auto w-full"
            />
          </div>
        </section>
      ))}
    </div>
  );
}
