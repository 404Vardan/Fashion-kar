import Link from "next/link";
import { ACTS } from "./actsData";

export function FallbackSequence({ compact = false }: { compact?: boolean }) {
  const items = compact ? [ACTS[3], ACTS[4]] : ACTS;
  return (
    <div className="space-y-12 py-10">
      {items.map((act) => (
        <section
          key={act.id}
          className="mx-auto max-w-5xl rounded-3xl border border-[#F2EBDD]/15 bg-[#0B0E1A] p-6 md:p-10"
        >
          <div className="grid gap-8 md:grid-cols-2 md:items-center">
            <div className="space-y-4">
              <p className="font-mono-tech text-xs uppercase tracking-[0.22em] text-[#D9A441]">
                Act {act.number} · {act.title}
              </p>
              <h2 className="font-editorial text-3xl leading-tight text-[#F2EBDD] md:text-5xl">
                {act.headline}
              </h2>
              <p className="text-sm leading-relaxed text-[#F2EBDD]/80">
                {act.subcopy}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {act.tags.map((tag) => (
                  <span
                    key={tag}
                    className="font-mono-tech rounded-full border border-[#F2EBDD]/20 px-3 py-1 text-[11px] text-[#F2EBDD]/85"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              {act.number === "06" && (
                <div className="flex flex-wrap gap-3 pt-3">
                  <Link
                    href="#act-4-recognise"
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#E4472B] px-6 text-sm font-semibold text-[#F2EBDD]"
                  >
                    Explore Recognise Act
                  </Link>
                  <Link
                    href="#act-1-thread"
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#F2EBDD]/30 px-6 text-sm font-semibold text-[#F2EBDD]"
                  >
                    Replay From Thread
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
