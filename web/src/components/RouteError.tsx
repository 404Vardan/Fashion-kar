"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

/** Shared body for route error boundaries: a calm message, retry, and a way home. */
export function RouteError({
  error,
  reset,
  dark = false,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  dark?: boolean;
}) {
  useEffect(() => {
    // Shows up in the browser console and in Vercel's logs for server components
    console.error(error);
  }, [error]);
  const tone = dark ? "bg-[#0b0a09] text-[#f2e8da]" : "bg-white text-zinc-900";
  return (
    <div role="alert" className={`flex min-h-[60vh] flex-col items-center justify-center gap-4 rounded-2xl p-8 text-center ${tone}`}>
      <AlertTriangle className="h-8 w-8 text-amber-500" />
      <h1 className="text-lg font-bold">That didn&rsquo;t load</h1>
      <p className="max-w-xs text-sm opacity-75">
        Something went wrong on this screen. Your closet and outfits are safe.
        {error.digest ? ` (ref ${error.digest})` : ""}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-sm font-semibold text-white"
        >
          <RefreshCw className="h-4 w-4" /> Try again
        </button>
        <Link href="/home" className="inline-flex min-h-[44px] items-center rounded-xl border border-zinc-300 px-4 text-sm font-semibold">
          Home
        </Link>
      </div>
    </div>
  );
}
