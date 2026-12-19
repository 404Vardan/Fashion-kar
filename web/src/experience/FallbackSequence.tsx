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
    <div className="space-y-10 pb-16 pt-6">
      {reason && (
        <div
          role="status"
          className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F2EBDD]/20 bg-[#0B0E1A]/95 px-5 py-3 text-xs text-[#F2EBDD]/85"
        >
          <span className="font-mono-tech">{friendlyReason(reason)}</span>
          {canForceLowTier && onPlayLowTier && (
            <button
              type="button"
              onClick={onPlayLowTier}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E4472B] bg-[#E4472B]/15 px-4 font-mono-tech text-xs font-semibold text-[#F2EBDD] hover:bg-[#E4472B]"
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
          aria-label={`Act ${act.number}: ${act.title}`}
          className="mx-auto max-w-5xl rounded-3xl border border-[#F2EBDD]/15 bg-[#0B0E1A] p-6 md:p-10"
        >
          <div className="grid gap-8 md:grid-cols-2 md:items-center">
            <div className="space-y-4">
              <p className="font-mono-tech text-xs uppercase tracking-[0.22em] text-[#D9A441]">
                Act {act.number} · {act.title}
              </p>
              {idx === 0 && !compact ? (
                <h1 className="font-editorial text-3xl leading-tight text-[#F2EBDD] md:text-5xl">
                  {act.headline}
                </h1>
              ) : (
                <h2 className="font-editorial text-3xl leading-tight text-[#F2EBDD] md:text-5xl">
                  {act.headline}
                </h2>
              )}
              <p className="text-sm leading-relaxed text-[#F2EBDD]/85">
                {act.subcopy}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {act.tags.map((tag) => (
                  <span
                    key={tag}
                    className="font-mono-tech rounded-full border border-[#F2EBDD]/20 px-3 py-1 text-[11px] text-[#F2EBDD]/90"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              {act.number === "06" && (
                <div className="flex flex-wrap gap-3 pt-3">
                  <Link
                    href="/create/recreate"
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#E4472B] px-6 text-sm font-semibold text-[#F2EBDD]"
                  >
                    Recreate a Screenshot
                  </Link>
                  <Link
                    href="/home"
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#F2EBDD]/30 px-6 text-sm font-semibold text-[#F2EBDD]"
                  >
                    Enter Digital Wardrobe
                  </Link>
                </div>
              )}
            </div>
            <div className="overflow-hidden rounded-2xl border border-[#F2EBDD]/10 bg-[#0B0E1A]">
              <img
                src={act.poster}
                alt={`Act ${act.number}: ${act.title}`}
                className="h-auto w-full object-cover"
              />
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
