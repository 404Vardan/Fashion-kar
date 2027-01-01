"use client";

import Link from "next/link";
import { ArrowRight, Bookmark, Camera, Check, Layers, ShieldAlert, Sparkles, Shirt } from "lucide-react";
import { LookBoard } from "@/components/look/LookBoard";
import { lookHref } from "@/lib/lookLinks";
import { useEffect, useMemo, useState } from "react";
import {
  getAuthAndProfile,
  listOutfits,
  listWardrobeItems,
  type AuthProfileContext,
  type SavedOutfitView,
  type WardrobeItemView,
} from "@/lib/supabase/data";
import { listLooks, lookCoverage, type SavedLook } from "@/lib/looks";
import { listPlans } from "@/lib/plans";
import { dateKey, sameOutfit, type OutfitPlan } from "@/lib/planLogic";

// Slots shown in the closet balance, with what an empty one costs you
const BALANCE: { slot: WardrobeItemView["slot"]; label: string; nudge: string }[] = [
  { slot: "top", label: "Tops", nudge: "Add a top or two so outfits have a base." },
  { slot: "bottom", label: "Bottoms", nudge: "No bottoms yet: most looks need one." },
  { slot: "one_piece", label: "One-piece", nudge: "Dresses, kurtas and sets count here." },
  { slot: "outer", label: "Layers", nudge: "A jacket or shrug makes looks recreate better." },
  { slot: "footwear", label: "Shoes", nudge: "No shoes yet, so every outfit is marked incomplete." },
];

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** The same outfit all day, a different one tomorrow. */
function pickOfTheDay(outfits: SavedOutfitView[]): SavedOutfitView | null {
  if (!outfits.length) return null;
  const day = Math.floor(Date.now() / 86_400_000);
  return outfits[day % outfits.length];
}

export default function HomePage() {
  const [consented, setConsented] = useState(true);
  const [mode, setMode] = useState<AuthProfileContext["mode"]>("unauthenticated");
  const [items, setItems] = useState<WardrobeItemView[] | null>(null);
  const [outfits, setOutfits] = useState<SavedOutfitView[]>([]);
  const [looks, setLooks] = useState<SavedLook[]>([]);
  const [todayPlan, setTodayPlan] = useState<OutfitPlan | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [auth, wardrobe, savedOutfits, savedLooks] = await Promise.all([
          getAuthAndProfile(),
          listWardrobeItems(),
          listOutfits(),
          listLooks().catch(() => [] as SavedLook[]),
        ]);
        const today = dateKey(new Date());
        const plans = await listPlans(today, today).catch(() => [] as OutfitPlan[]);
        setTodayPlan(plans[0] ?? null);
        setMode(auth.mode);
        setConsented(auth.hasRequiredConsents);
        setItems(wardrobe.items);
        setOutfits(savedOutfits);
        setLooks(savedLooks);
      } catch {
        setConsented(false);
        setItems([]);
      }
    })();
  }, []);

  const balance = useMemo(
    () => BALANCE.map((b) => ({ ...b, count: (items ?? []).filter((i) => i.slot === b.slot).length })),
    [items]
  );
  const palette = useMemo(() => {
    const seen = new Map<string, { hex: string; name: string; n: number }>();
    for (const i of items ?? []) {
      const key = i.primary_color.name.toLowerCase();
      const cur = seen.get(key);
      seen.set(key, { hex: i.primary_color.hex, name: i.primary_color.name, n: (cur?.n ?? 0) + 1 });
    }
    return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  }, [items]);
  // Most limiting gap first; a one-piece is optional, so it is never nagged about
  const gap = ["footwear", "bottom", "top", "outer"]
    .map((slot) => balance.find((b) => b.slot === slot)!)
    .find((b) => b.count === 0 && (items?.length ?? 0) > 0);
  const maxCount = Math.max(1, ...balance.map((b) => b.count));
  // Today's card: the calendar plan if there is one, otherwise a saved outfit to wear again
  const plannedOutfit = todayPlan
    ? outfits.find((o) => o.id === todayPlan.outfit_id) ??
      outfits.find((o) => sameOutfit({ outfit_id: o.id, item_ids: o.item_ids }, todayPlan))
    : undefined;
  const todays = todayPlan
    ? {
        name: plannedOutfit?.name ?? "Your look for today",
        item_ids: todayPlan.item_ids,
        occasion: plannedOutfit?.occasion ?? "",
        score_label: todayPlan.worn ? "Worn today" : plannedOutfit?.score_label ?? "Planned",
      }
    : pickOfTheDay(outfits);
  // First-run checklist: shown until the closet has enough to style and one look is saved
  const START_PIECES = 5;
  const steps =
    items === null
      ? []
      : [
          { done: consented, label: "Confirm you're 18+ and okay the photo terms", href: "/profile", cta: "Open profile" },
          {
            done: items.length >= START_PIECES,
            label: `Add ${START_PIECES} pieces to your closet (${Math.min(items.length, START_PIECES)}/${START_PIECES})`,
            href: "/wardrobe",
            cta: "Add photos",
          },
          { done: outfits.length > 0, label: "Build and save your first look", href: "/create/outfit", cta: "Build a look" },
        ];
  const nextStep = steps.find((st) => !st.done);
  const itemName = (id: string) => {
    const it = items?.find((i) => i.id === id);
    return it ? `${it.primary_color.name} ${it.category.replace(/_/g, " ")}` : null;
  };

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            {greeting()}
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
            About
          </Link>
        </div>
      </header>

      {!consented && !nextStep && (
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

      {nextStep && (
        <section aria-label="Get started" className="fx-arrive rounded-2xl border border-zinc-200 bg-white p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-zinc-950">Get started</h2>
            <span className="text-[11px] font-medium text-zinc-500">
              {steps.filter((st) => st.done).length} of {steps.length} done
            </span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-zinc-100">
            <div
              className="h-full rounded-full bg-[#E8317A] transition-[width] duration-700"
              style={{ width: `${(steps.filter((st) => st.done).length / steps.length) * 100}%` }}
            />
          </div>
          <ol className="mt-3 space-y-2">
            {steps.map((st) => (
              <li key={st.href} className="flex items-center gap-2.5 text-xs">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    st.done ? "border-zinc-950 bg-zinc-950 text-white" : "border-zinc-300 text-transparent"
                  }`}
                >
                  <Check className="h-3 w-3" />
                </span>
                <span className={st.done ? "text-zinc-400 line-through" : "text-zinc-800"}>{st.label}</span>
              </li>
            ))}
          </ol>
          <Link
            href={nextStep.href}
            className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white"
          >
            {nextStep.cta} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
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

      {todays && (
        <section className="fx-arrive rounded-2xl border border-[#E8317A]/30 bg-white p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#E8317A]">
            {todayPlan ? "Today’s plan" : "Wear again today"}
          </p>
          <p className="mt-1 text-sm font-semibold text-zinc-950">{todays.name}</p>
          <p className="mt-0.5 text-xs capitalize text-zinc-600">
            {todays.item_ids.map(itemName).filter(Boolean).join(" + ") || todays.occasion}
          </p>
          <p className="mt-1.5 inline-block rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-700">
            {todays.score_label}
          </p>
          <LookBoard
            size="sm"
            className="mt-3 !aspect-[16/10]"
            pieces={todays.item_ids
              .map((id) => items?.find((i) => i.id === id))
              .filter((i): i is WardrobeItemView => Boolean(i))}
          />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link href={lookHref("/create/outfit", todays.item_ids)} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900">
              <Layers className="h-4 w-4" /> Open look
            </Link>
            <Link href={lookHref("/create/tryon", todays.item_ids.slice(0, 3))} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white">
              <Sparkles className="h-4 w-4" /> Try it on
            </Link>
          </div>
          <Link
            href="/wardrobe/calendar"
            className="mt-2 inline-flex min-h-[40px] w-full items-center justify-center gap-1 text-xs font-semibold text-zinc-700 hover:text-zinc-950"
          >
            {todayPlan ? "Open your calendar" : "Plan your week"} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      )}

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">Your closet</h3>
          <Link
            href="/wardrobe"
            className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-zinc-700"
          >
            Open <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {mode === "unauthenticated" ? (
          <p className="text-xs text-zinc-500">
            Sign in on Profile to sync your private wardrobe, or preview the demo closet.
          </p>
        ) : items === null ? (
          <div className="fx-weave h-24 rounded-xl" aria-busy="true" aria-label="Loading" />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { n: items.length, label: "Pieces" },
                { n: outfits.length, label: "Outfits" },
                { n: looks.length, label: "Looks" },
              ].map((s) => (
                <div key={s.label} className="rounded-xl bg-zinc-50 p-2.5">
                  <p className="text-lg font-bold tabular-nums text-zinc-950">{s.n}</p>
                  <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="space-y-1.5" aria-label="Closet balance">
              {balance.map((b) => (
                <div key={b.slot} className="flex items-center gap-2 text-xs">
                  <span className="w-16 shrink-0 text-zinc-600">{b.label}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-100">
                    <span
                      className="block h-full rounded-full transition-[width] duration-700"
                      style={{
                        width: `${b.count ? Math.max(8, (b.count / maxCount) * 100) : 0}%`,
                        background: "linear-gradient(90deg, #0F7C83, #E8317A)",
                      }}
                    />
                  </span>
                  <span className="w-5 text-right font-semibold tabular-nums text-zinc-900">{b.count}</span>
                </div>
              ))}
            </div>
            {gap && (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950">{gap.nudge}</p>
            )}

            {palette.length > 0 && (
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Your palette
                </p>
                <div className="flex gap-1.5">
                  {palette.map((c) => (
                    <span
                      key={c.name}
                      title={`${c.name} · ${c.n}`}
                      className="h-7 flex-1 rounded-lg border border-zinc-200"
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {looks.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">Latest looks</h3>
            <Link
              href="/discover"
              className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-zinc-700"
            >
              <Bookmark className="h-3.5 w-3.5" /> Lookbook
            </Link>
          </div>
          <div className="fx-stagger grid grid-cols-3 gap-2">
            {looks.slice(0, 3).map((l) => {
              const cov = lookCoverage(l.result);
              return (
                <Link
                  key={l.id}
                  href="/discover"
                  className="overflow-hidden rounded-xl border border-zinc-200 bg-white"
                >
                  <div className="flex h-20 w-full bg-zinc-100">
                    {l.thumb_url ? (
                      <img src={l.thumb_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      (l.result?.detected_garments ?? []).map((g) => (
                        <span
                          key={g.extracted_garment_id}
                          className="h-full flex-1"
                          style={{ backgroundColor: g.attributes.primary_color.hex }}
                        />
                      ))
                    )}
                  </div>
                  <p className="truncate px-2 pt-1.5 text-[11px] font-semibold text-zinc-900">{l.title}</p>
                  <p className="px-2 pb-1.5 text-[10px] text-zinc-500">{cov.pct}% owned</p>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
