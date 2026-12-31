"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, Box, ImageIcon, Pencil, Shirt, Sparkles, Wand2 } from "lucide-react";
import { track } from "@/lib/analytics";
import { lookHref } from "@/lib/lookLinks";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import { listWardrobeItems, type WardrobeItemView } from "@/lib/supabase/data";

// Three.js loads only on this screen, never with the app shell
const OutfitStage = dynamic(() => import("@/outfit3d/OutfitStage"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-3xl bg-[#efe5d8]" />,
});

/** Which slots complete a look around this piece, in the order we suggest them. */
const PAIRS: Record<string, string[]> = {
  top: ["bottom", "footwear", "outer", "accessory"],
  bottom: ["top", "footwear", "outer", "accessory"],
  one_piece: ["footwear", "outer", "accessory", "bag"],
  outer: ["top", "bottom", "one_piece", "footwear"],
  footwear: ["bottom", "top", "one_piece", "bag"],
  accessory: ["top", "one_piece", "bottom", "footwear"],
  bag: ["one_piece", "top", "bottom", "footwear"],
};

const label = (s: string) => s.replace(/_/g, " ");

/**
 * Single-garment viewer: one closet piece on its own, framed close in 3D like a product page,
 * with its details and the pieces it pairs with. Opened from a closet card.
 */
export default function GarmentViewerPage() {
  const [items, setItems] = useState<WardrobeItemView[]>([]);
  const [id, setId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"3d" | "photo">("3d");

  useEffect(() => {
    setId(new URLSearchParams(window.location.search).get("id"));
    listWardrobeItems()
      .then((res) => setItems(res.items))
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load your closet."))
      .finally(() => setLoading(false));
  }, []);

  const item = useMemo(() => items.find((i) => i.id === id) ?? null, [items, id]);

  // one suggestion per complementary slot, closest in formality to this piece
  const pairs = useMemo(() => {
    if (!item) return [];
    const out: WardrobeItemView[] = [];
    for (const slot of PAIRS[item.slot] ?? []) {
      const best = items
        .filter((i) => i.slot === slot && i.id !== item.id && i.status !== "failed")
        .sort((a, b) => Math.abs(a.formality - item.formality) - Math.abs(b.formality - item.formality))[0];
      if (best) out.push(best);
      if (out.length === 3) break;
    }
    return out;
  }, [item, items]);

  useEffect(() => {
    if (item) track("look_view_changed", { view: "garment_3d" });
  }, [item]);

  const pieces = useMemo(() => (item ? [item] : []), [item]);
  const hasPhoto = Boolean(item?.cutout_url);

  if (loading) return <LoadingSkeleton />;
  if (error) return <ErrorBanner message={error} />;
  if (!item) {
    return (
      <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-8 text-center">
        <Shirt className="mx-auto h-7 w-7 text-zinc-400" />
        <p className="mt-2 text-sm font-semibold text-zinc-900">We couldn&rsquo;t find that piece</p>
        <p className="mt-1 text-xs text-zinc-500">It may have been removed from your closet.</p>
        <Link href="/wardrobe" className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white">
          Back to closet
        </Link>
      </div>
    );
  }

  const name = `${item.primary_color.name} ${item.category}`;
  const details: [string, string][] = [
    ["Type", label(item.family ?? item.slot)],
    ["Colour", item.primary_color.name],
    ["Pattern", label(item.pattern ?? "solid")],
    ["Fit", label(item.fit ?? "regular")],
    ["Dress level", ["Very casual", "Casual", "Smart casual", "Smart", "Formal"][Math.max(0, Math.min(4, Math.round(item.formality) - 1))] ?? "—"],
  ];

  return (
    <div className="space-y-5">
      <Link href="/wardrobe" className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-950">
        <ArrowLeft className="h-3.5 w-3.5" /> Closet
      </Link>

      <div className="space-y-5">
        <section aria-label="Garment view" className="space-y-2">
          <div className="relative h-[460px] overflow-hidden rounded-3xl bg-[#f3ece2]">
            {view === "3d" ? (
              <OutfitStage pieces={pieces} title={name.replace(/\s+/g, "-").toLowerCase()} focus />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.cutout_url ?? ""} alt={name} className="h-full w-full object-contain p-6" />
            )}
          </div>
          {hasPhoto && (
            <div role="radiogroup" aria-label="View" className="flex w-fit rounded-xl bg-zinc-200/60 p-0.5 text-xs font-semibold">
              {(
                [
                  ["3d", "3D", Box],
                  ["photo", "Photo", ImageIcon],
                ] as const
              ).map(([v, text, Icon]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={view === v}
                  onClick={() => setView(v)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 ${view === v ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-600"}`}
                >
                  <Icon className="h-3.5 w-3.5" /> {text}
                </button>
              ))}
            </div>
          )}
        </section>

        <section aria-label="Details" className="space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{label(item.slot)}</p>
            <h1 className="mt-0.5 text-2xl font-bold capitalize tracking-tight text-zinc-950">{name}</h1>
            <div className="mt-2 flex items-center gap-2">
              <span className="h-5 w-5 rounded-full border border-zinc-200" style={{ background: item.primary_color.hex }} aria-hidden />
              <span className="text-xs text-zinc-600">{item.primary_color.hex.toUpperCase()}</span>
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600">
                {item.source === "ai" ? "Tagged by AI" : "Your tags"}
              </span>
            </div>
          </div>

          <dl className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
            {details.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between px-4 py-2.5 text-xs">
                <dt className="text-zinc-500">{k}</dt>
                <dd className="font-medium capitalize text-zinc-900">{v}</dd>
              </div>
            ))}
          </dl>

          {(item.occasion_tags.length > 0 || item.style_tags.length > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {[...new Set([...item.occasion_tags, ...item.style_tags])].map((t) => (
                <span key={t} className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium capitalize text-zinc-700 ring-1 ring-zinc-200">
                  {label(t)}
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Link
              href={lookHref("/create/outfit", [item.id, ...pairs.map((p) => p.id)])}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white"
            >
              <Sparkles className="h-3.5 w-3.5" /> Style this
            </Link>
            <Link
              href={lookHref("/create/tryon", [item.id])}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900"
            >
              <Wand2 className="h-3.5 w-3.5" /> Try it on
            </Link>
            <Link
              href={`/wardrobe?edit=${encodeURIComponent(item.id)}`}
              className="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit details
            </Link>
          </div>

          {pairs.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">Goes with</h2>
              <p className="text-[11px] text-zinc-500">From your closet, closest in dress level.</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {pairs.map((p) => (
                  <Link
                    key={p.id}
                    href={`/wardrobe/item?id=${encodeURIComponent(p.id)}`}
                    onClick={() => {
                      // same page, new piece: switch without a full reload
                      setId(p.id);
                      setView("3d");
                    }}
                    className="rounded-2xl border border-zinc-200 bg-white p-2 hover:border-zinc-400"
                  >
                    <div className="flex h-16 items-center justify-center overflow-hidden rounded-xl bg-zinc-50">
                      {p.cutout_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.cutout_url} alt="" className="h-full w-full object-contain p-1" loading="lazy" />
                      ) : (
                        <span className="h-8 w-8 rounded-lg border border-zinc-200" style={{ background: p.primary_color.hex }} />
                      )}
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11px] font-medium capitalize leading-tight text-zinc-800">
                      {p.primary_color.name} {p.category}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
