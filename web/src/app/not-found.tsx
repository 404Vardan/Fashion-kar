import Link from "next/link";
import { body, display } from "./fonts";

export const metadata = { title: "Page not found · Fashion Twin" };

export default function NotFound() {
  return (
    <main
      className={`${display.variable} ${body.variable} flex min-h-screen flex-col items-center justify-center gap-5 bg-[#0b0a09] px-6 text-center text-[#f2e8da]`}
    >
      <p className="text-sm uppercase tracking-[0.2em] text-[#d9b36c]">404 · Dropped stitch</p>
      <h1 className="font-[family-name:var(--font-display)] text-[clamp(2.4rem,7vw,4.5rem)] leading-tight">
        This page slipped off the hanger.
      </h1>
      <p className="max-w-md text-[15px] text-[#f2e8da]/75">The link may be old, or the page has moved.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/" className="rounded-full bg-[#d9b36c] px-6 py-3 text-sm font-semibold text-[#1e0a0f]">
          Back to the start
        </Link>
        <Link href="/home" className="rounded-full border border-[#f2e8da]/50 px-6 py-3 text-sm font-semibold">
          Open the app
        </Link>
      </div>
    </main>
  );
}
