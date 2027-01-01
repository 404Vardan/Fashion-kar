import Link from "next/link";

/** Every page Razorpay's site review looks for, linked from each marketing page footer. */
export const POLICY_LINKS = [
  ["/pricing", "Pricing"],
  ["/terms", "Terms"],
  ["/privacy", "Privacy"],
  ["/refunds", "Cancellation & refunds"],
  ["/contact", "Contact us"],
] as const;

/** Shared shell for Privacy, Terms and Pricing: readable column on the landing palette. */
export function LegalPage({
  title,
  updated,
  prose = true,
  children,
}: {
  title: string;
  updated?: string;
  /** Long-form text styling (Privacy, Terms); off for custom layouts like Pricing. */
  prose?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-(--ink) text-(--silk)">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="ft-display text-xl">
          Fashion Twin
        </Link>
        <nav className="flex items-center gap-4 text-sm text-(--thread) md:gap-5">
          <Link href="/pricing" className="hover:text-(--silk)">Pricing</Link>
          <Link href="/privacy" className="hidden hover:text-(--silk) sm:inline">Privacy</Link>
          <Link href="/terms" className="hidden hover:text-(--silk) sm:inline">Terms</Link>
          <Link
            href="/home"
            className="inline-flex min-h-[40px] items-center rounded-full border border-(--silk)/40 px-4 font-semibold text-(--silk) hover:bg-(--silk) hover:text-(--ink)"
          >
            Open the app
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-6">
        <h1 className="ft-display text-[clamp(2.4rem,6vw,3.6rem)] leading-[1.05]">{title}</h1>
        {updated && <p className="mt-3 text-sm text-(--thread)">Last updated {updated}</p>}
        <div className={`mt-10 ${prose ? "ft-legal" : ""}`}>{children}</div>
      </main>
      <footer className="border-t border-(--silk)/15">
        <nav
          aria-label="Policies"
          className="mx-auto flex max-w-3xl flex-wrap gap-x-6 gap-y-2 px-6 py-8 text-sm text-(--thread)"
        >
          {POLICY_LINKS.map(([href, label]) => (
            <Link key={href} href={href} className="hover:text-(--silk)">
              {label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
