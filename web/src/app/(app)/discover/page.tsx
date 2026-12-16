import Link from "next/link";
import { Bookmark, Camera } from "lucide-react";

export default function DiscoverPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Discover</h1>
        <p className="text-xs text-zinc-500">
          Your saved inspiration screenshots (R1 private mode — public feed deferred per D-004).
        </p>
      </header>

      <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-8 text-center">
        <Bookmark className="mx-auto h-8 w-8 text-zinc-400" />
        <h2 className="mt-3 text-sm font-semibold text-zinc-900">
          No saved inspirations yet
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Upload a Pinterest or Instagram screenshot to detect garments and match them against your wardrobe.
        </p>
        <Link
          href="/create/recreate"
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-zinc-950 px-5 py-2.5 text-xs font-semibold text-white"
        >
          <Camera className="h-4 w-4" />
          Upload Inspiration
        </Link>
      </div>
    </div>
  );
}
