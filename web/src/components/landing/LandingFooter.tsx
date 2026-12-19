import Link from "next/link";

const STEPS = [
  {
    title: "Upload a look",
    body: "Drop in a screenshot of an outfit you like, from a feed, a film or a friend's wedding.",
  },
  {
    title: "See what you already own",
    body: "Each piece is matched to your wardrobe by slot: exact, close, or missing. No fit guarantees, just an honest match.",
  },
  {
    title: "Fill the gaps",
    body: "Wear the closest version from your own clothes, or get a short list of what to look for.",
  },
] as const;

/** Plain-language "how it works" close, in normal page flow after the film. */
export function LandingFooter() {
  return (
    <footer id="landing-footer" className="relative z-20 bg-[#0B0E1A] text-[#F2EBDD]">
      {/* Woven edge where the film ends */}
      <div aria-hidden="true" className="ft-warp h-3 w-full text-[#D9A441]/50" />

      <section
        aria-labelledby="how-it-works"
        className="mx-auto max-w-6xl px-6 pb-20 pt-20 md:px-12 md:pb-28 md:pt-28"
      >
        <h3
          id="how-it-works"
          className="ft-display max-w-[18ch] text-[clamp(2.4rem,5.4vw,4.6rem)] leading-[1.02]"
        >
          From a screenshot to your own wardrobe in about 30 seconds.
        </h3>

        <ol className="mt-14 grid gap-x-10 gap-y-12 md:mt-20 md:grid-cols-3">
          {STEPS.map((step, idx) => (
            <li key={step.title} className="border-t border-[#F2EBDD]/15 pt-6">
              <span className="ft-display block text-[2.75rem] leading-none text-[#D9A441]">
                {idx + 1}
              </span>
              <p className="mt-5 text-lg font-semibold">{step.title}</p>
              <p className="mt-2 max-w-[38ch] text-[15px] leading-relaxed text-[#F2EBDD]/72">
                {step.body}
              </p>
            </li>
          ))}
        </ol>

        <div className="mt-16 flex flex-wrap items-center gap-3 md:mt-20">
          <Link
            href="/create/recreate"
            className="inline-flex min-h-[48px] items-center rounded-full bg-[#E4472B] px-7 text-[15px] font-semibold text-[#F2EBDD] transition-colors hover:bg-[#cf3c22]"
          >
            Recreate a screenshot
          </Link>
          <Link
            href="/home"
            className="inline-flex min-h-[48px] items-center rounded-full border border-[#F2EBDD]/30 px-7 text-[15px] font-semibold text-[#F2EBDD] transition-colors hover:border-[#F2EBDD]"
          >
            Open your wardrobe
          </Link>
        </div>
      </section>

      <div className="border-t border-[#F2EBDD]/10">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8 text-sm text-[#F2EBDD]/60 md:flex-row md:items-center md:justify-between md:px-12">
          <p className="max-w-[60ch] leading-relaxed">
            Closed beta for adults 18+. Your photos stay private to you, and you can delete
            your data at any time from your profile.
          </p>
          <nav aria-label="Footer" className="flex gap-6">
            <Link href="/wardrobe" className="hover:text-[#F2EBDD]">
              Wardrobe
            </Link>
            <Link href="/profile" className="hover:text-[#F2EBDD]">
              Privacy and profile
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
