"use client";

import Link from "next/link";
import { Camera, ShieldAlert, Sparkles, Shirt } from "lucide-react";
import { useEffect, useState } from "react";
import {
  getAuthAndProfile,
  listOutfits,
  listWardrobeItems,
  type AuthProfileContext,
} from "@/lib/supabase/data";

export default function HomePage() {
  const [consented, setConsented] = useState(true);
  const [mode, setMode] = useState<AuthProfileContext["mode"]>("unauthenticated");
  const [itemCount, setItemCount] = useState<number | null>(null);
  const [outfitCount, setOutfitCount] = useState<number>(0);

  useEffect(() => {
    void (async () => {
      try {
        const [auth, wardrobe, outfits] = await Promise.all([
          getAuthAndProfile(),
          listWardrobeItems(),
          listOutfits(),
        ]);
        setMode(auth.mode);
        setConsented(auth.hasRequiredConsents);
        setItemCount(wardrobe.items.length);
        setOutfitCount(outfits.length);
      } catch {
        setConsented(false);
        setItemCount(0);
      }
    })();
  }, []);

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Fashion Twin · R1
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
            Discover. Match. Wear.
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-full border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:text-zinc-950"
          >
            Film
          </Link>
          <Link
            href="/profile"
            className="inline-flex min-h-[44px] items-center rounded-full border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-800 shadow-xs"
          >
            Twin v1 (2D)
          </Link>
        </div>
      </header>

      {!consented && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
            <div className="flex-1 text-xs text-amber-950">
              <p className="font-semibold">
                {mode === "unauthenticated"
                  ? "Sign In & Consent Required"
                  : "18+ & Privacy Consent Required"}
              </p>
              <p className="mt-0.5">
                Confirm you are 18+ and review photo processing permissions before uploading wardrobe photos.
              </p>
              <Link
                href="/profile"
                className="mt-2.5 inline-flex min-h-[44px] items-center rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white"
              >
                Complete Onboarding
              </Link>
            </div>
          </div>
        </div>
      )}

      <section className="rounded-3xl bg-zinc-950 p-5 text-white shadow-sm">
        <span className="inline-block rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium">
          Core Loop
        </span>
        <h2 className="mt-3 text-lg font-semibold leading-snug">
          Recreate any Pinterest or Instagram outfit from your own closet
        </h2>
        <p className="mt-1.5 text-xs text-zinc-300">
          Upload a screenshot. In ~30 seconds, see what you already own, closest substitutes, and missing pieces.
        </p>
        <Link
          href="/create/recreate"
          className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-100"
        >
          <Camera className="h-4 w-4" />
          Recreate from Screenshot
        </Link>
      </section>

      <section className="grid grid-cols-2 gap-3">
        <Link
          href="/create/outfit"
          className="flex min-h-[96px] flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-4 hover:border-zinc-300"
        >
          <Shirt className="h-5 w-5 text-zinc-800" />
          <div>
            <p className="text-sm font-semibold text-zinc-900">Build Outfit</p>
            <p className="text-xs text-zinc-500">Rule-based match check</p>
          </div>
        </Link>

        <Link
          href="/create/stylist"
          className="flex min-h-[96px] flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-4 hover:border-zinc-300"
        >
          <Sparkles className="h-5 w-5 text-zinc-800" />
          <div>
            <p className="text-sm font-semibold text-zinc-900">Ask Stylist</p>
            <p className="text-xs text-zinc-500">Grounded in your closet</p>
          </div>
        </Link>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">Your Closet Snapshot</h3>
          <Link
            href="/wardrobe"
            className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-zinc-700 underline"
          >
            Open Wardrobe
          </Link>
        </div>
        <p className="mt-1 text-xs text-zinc-500">
          {mode === "unauthenticated"
            ? "Sign in on Profile to sync your private Supabase wardrobe."
            : itemCount === null
              ? "Loading your wardrobe..."
              : `${itemCount} garment(s) and ${outfitCount} saved outfit(s) synced (${mode === "demo" ? "demo preview" : "private Supabase"}).`}
        </p>
      </section>
    </div>
  );
}
