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
    <footer id="landing-footer" className="relative z-20 text-(--silk)">
      {/* Leheriya: diagonal tie-dye stripes where the film ends */}
      <div aria-hidden="true" className="ft-leheriya h-7 w-full" />

      <div className="ft-bandhani bg-(--sindoor-deeper)">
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
            <li key={step.title} className="border-t border-(--silk)/30 pt-6">
              <span className="ft-display block text-[3.25rem] leading-none text-(--zari-hi)">
                {idx + 1}
              </span>
              <p className="mt-5 text-lg font-semibold">{step.title}</p>
              <p className="mt-2 max-w-[38ch] text-[15px] leading-relaxed text-(--silk)/90">
                {step.body}
              </p>
            </li>
          ))}
        </ol>

        <div className="mt-16 flex flex-wrap items-center gap-3 md:mt-20">
          <Link
            href="/create/recreate"
            className="inline-flex min-h-[48px] items-center rounded-full bg-(--zari) px-7 text-[15px] font-semibold text-(--sindoor-night) transition-colors hover:bg-(--zari-hi)"
          >
            Recreate a screenshot
          </Link>
          <Link
            href="/home"
            className="inline-flex min-h-[48px] items-center rounded-full border border-(--silk)/60 px-7 text-[15px] font-semibold text-(--silk) transition-colors hover:border-(--silk)"
          >
            Open your wardrobe
          </Link>
        </div>
      </section>
      </div>

      <div className="bg-(--ink)">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8 text-sm text-(--thread) md:flex-row md:items-center md:justify-between md:px-12">
          <p className="max-w-[60ch] leading-relaxed">
            Closed beta for adults 18+. Your photos stay private to you, and you can delete
            your data at any time from your profile.
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/wardrobe" className="hover:text-(--silk)">
              Wardrobe
            </Link>
            <Link href="/pricing" className="hover:text-(--silk)">
              Pricing
            </Link>
            <Link href="/privacy" className="hover:text-(--silk)">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-(--silk)">
              Terms
            </Link>
            <Link href="/refunds" className="hover:text-(--silk)">
              Refunds
            </Link>
            <Link href="/contact" className="hover:text-(--silk)">
              Contact
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
