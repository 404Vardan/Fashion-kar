import Link from "next/link";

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
        <nav className="flex gap-5 text-sm text-(--thread)">
          <Link href="/pricing" className="hover:text-(--silk)">Pricing</Link>
          <Link href="/privacy" className="hover:text-(--silk)">Privacy</Link>
          <Link href="/terms" className="hover:text-(--silk)">Terms</Link>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-6">
        <h1 className="ft-display text-[clamp(2.4rem,6vw,3.6rem)] leading-[1.05]">{title}</h1>
        {updated && <p className="mt-3 text-sm text-(--thread)">Last updated {updated}</p>}
        <div className={`mt-10 ${prose ? "ft-legal" : ""}`}>{children}</div>
      </main>
    </div>
  );
}
