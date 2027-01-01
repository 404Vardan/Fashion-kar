"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { Box, CalendarDays, Check, Download, Layers, LayoutGrid, Shirt, Sparkles } from "lucide-react";
import { LookBoard, downloadLook } from "@/components/look/LookBoard";
import { lookHref, readItemsParam } from "@/lib/lookLinks";
import {
  API_CONFIGURED,
  apiClient,
  ApiError,
  type OutfitScoreResponse,
} from "@/lib/api/client";
import { ApiNotice } from "@/components/ApiNotice";
import { ScoreCount } from "@/components/fx/ScoreCount";
import { celebrate } from "@/lib/fx";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import {
  listWardrobeItems,
  saveOutfit,
  setDemoPreviewEnabled,
  type AuthProfileContext,
  type WardrobeItemView,
} from "@/lib/supabase/data";
import { SHOW_NUMERIC_SCORES, TAXONOMY } from "@/lib/taxonomy";

// Three.js loads only when the 3D view is opened, never with the app shell
const OutfitStage = dynamic(() => import("@/outfit3d/OutfitStage"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-3xl bg-[#efe5d8]" />,
});

export default function OutfitBuilderPage() {
  const [mode, setMode] = useState<AuthProfileContext["mode"]>("unauthenticated");
  const [wardrobe, setWardrobe] = useState<WardrobeItemView[]>([]);
  const [loadingWardrobe, setLoadingWardrobe] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [occasion, setOccasion] = useState("casual");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<"flat" | "3d">("flat");
  const [error, setError] = useState<{ msg: string; quota: boolean; paused: boolean } | null>(null);
  const [score, setScore] = useState<OutfitScoreResponse | null>(null);
  const [saved, setSaved] = useState(false);

  const loadItems = useCallback(async () => {
    setLoadingWardrobe(true);
    setError(null);
    try {
      const res = await listWardrobeItems();
      setMode(res.mode);
      setWardrobe(res.items);
      // Arriving from another screen with a look (?items=...) opens exactly that look
      const handed = readItemsParam().filter((id) => res.items.some((i) => i.id === id));
      if (handed.length > 0) {
        setSelectedIds(handed);
      } else if (res.items.length > 0) {
        // Pre-select at most one piece per slot for quick evaluation
        const picked: string[] = [];
        const seenSlots = new Set<string>();
        for (const item of res.items) {
          if (!seenSlots.has(item.slot) && picked.length < 3) {
            seenSlots.add(item.slot);
            picked.push(item.id);
          }
        }
        setSelectedIds(picked);
      }
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Could not load wardrobe.",
        quota: false,
        paused: false,
      });
    } finally {
      setLoadingWardrobe(false);
    }
  }, []);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  function toggleItem(id: string) {
    setSaved(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function evaluateOutfit() {
    if (selectedIds.length === 0) return;
    setLoading(true);
    setError(null);
    setSaved(false);
    try {
      const res = await apiClient.scoreOutfit({
        item_ids: selectedIds,
        context: { occasion, raining: false, personal_adjustment: 0 },
        include_explanation: true,
      });
      setScore(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setError({
          msg: err.message,
          quota: err.status === 429,
          paused: err.status === 503,
        });
      } else {
        setError({ msg: "Could not evaluate outfit.", quota: false, paused: false });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveOutfit() {
    if (!score || selectedIds.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const chosen = wardrobe.filter((w) => selectedIds.includes(w.id));
      await saveOutfit({
        name: `${occasion[0].toUpperCase()}${occasion.slice(1)} Look (${chosen.length})`,
        occasion,
        items: chosen.map((c) => ({ id: c.id, slot: c.slot })),
        score,
        source: "manual",
      });
      setSaved(true);
      celebrate(saveButtonRef.current);
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Could not save outfit.",
        quota: false,
        paused: false,
      });
    } finally {
      setSaving(false);
    }
  }

  // in the order they were picked, so the latest choice for a slot is what the figure wears
  const pieces = useMemo(
    () =>
      selectedIds
        .map((id) => wardrobe.find((w) => w.id === id))
        .filter((w): w is WardrobeItemView => Boolean(w)),
    [selectedIds, wardrobe]
  );

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">
          Outfit Builder
        </h1>
        <p className="text-xs text-zinc-500">
          Lay out a look from your closet, check how it works, then try it on.
        </p>
      </header>

      <ApiNotice feature="Outfit scoring" />

      <div className="space-y-2">
        <label
          htmlFor="occasion-select"
          className="block text-xs font-semibold text-zinc-700"
        >
          Occasion
        </label>
        <select
          id="occasion-select"
          value={occasion}
          onChange={(e) => setOccasion(e.target.value)}
          className="min-h-[44px] w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm capitalize"
        >
          {TAXONOMY.occasion_tags.map((occ) => (
            <option key={occ} value={occ}>
              {occ}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <ErrorBanner
          message={error.msg}
          isQuota={error.quota}
          isPaused={error.paused}
          onRetry={wardrobe.length === 0 ? loadItems : evaluateOutfit}
        />
      )}

      {loadingWardrobe ? (
        <LoadingSkeleton rows={3} />
      ) : mode === "unauthenticated" ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center space-y-3">
          <Shirt className="mx-auto h-7 w-7 text-zinc-400" />
          <p className="text-xs font-medium text-zinc-700">
            Sign in on Profile or preview the demo closet to build outfits.
          </p>
          <div className="flex flex-col gap-2">
            <Link
              href="/profile"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white"
            >
              Sign In on Profile
            </Link>
            <button
              type="button"
              onClick={() => {
                setDemoPreviewEnabled(true);
                void loadItems();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-zinc-300 bg-white px-4 text-xs font-semibold text-zinc-800"
            >
              Preview Demo Closet
            </button>
          </div>
        </div>
      ) : wardrobe.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center space-y-3">
          <Shirt className="mx-auto h-7 w-7 text-zinc-400" />
          <p className="text-xs font-medium text-zinc-600">
            Your wardrobe is empty. Add garments first to build an outfit.
          </p>
          <Link
            href="/wardrobe"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white"
          >
            Go to Wardrobe
          </Link>
        </div>
      ) : (
        <>
          <section aria-label="Your look" className="space-y-2.5">
            <div role="tablist" aria-label="Look view" className="grid grid-cols-2 rounded-2xl bg-zinc-100 p-1 text-xs font-semibold">
              {(
                [
                  ["flat", "Flat lay", LayoutGrid],
                  ["3d", "3D", Box],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={view === id}
                  onClick={() => {
                    setView(id);
                    track("look_view_changed", { view: id });
                  }}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl ${
                    view === id ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-500"
                  }`}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
            {view === "flat" ? (
              <div ref={boardRef}>
                <LookBoard pieces={pieces} onPieceClick={toggleItem} />
              </div>
            ) : (
              <div className="ft-lookboard relative aspect-[4/5] w-full overflow-hidden rounded-3xl">
                <OutfitStage pieces={pieces} title={`${occasion}-look`} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Link
                href={lookHref("/create/tryon", pieces.slice(0, 3).map((p) => p.id))}
                aria-disabled={pieces.length === 0}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white ${
                  pieces.length === 0 ? "pointer-events-none opacity-40" : ""
                }`}
              >
                <Sparkles className="h-4 w-4" /> Try this on me
              </Link>
              <button
                type="button"
                disabled={pieces.length === 0 || view === "3d"}
                title={view === "3d" ? "Use the download button on the 3D view" : undefined}
                onClick={() => boardRef.current && void downloadLook(boardRef.current.firstElementChild as HTMLElement, `${occasion}-look.png`)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900 disabled:opacity-40"
              >
                <Download className="h-4 w-4" /> Save image
              </button>
            </div>
          </section>

          <section className="fx-stagger grid grid-cols-2 gap-2.5">
            {wardrobe.map((item) => {
              const active = selectedIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  className={`flex min-h-[88px] flex-col justify-between rounded-2xl border p-3 text-left transition-colors ${
                    active
                      ? "fx-picked border-zinc-950 bg-zinc-950 text-white"
                      : "border-zinc-200 bg-white text-zinc-900"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="h-4 w-4 rounded-full border border-zinc-300"
                      style={{ backgroundColor: item.primary_color.hex }}
                    />
                    {active && <Check className="h-4 w-4" />}
                  </div>
                  <div>
                    <p className="truncate text-xs font-semibold capitalize">
                      {item.primary_color.name} {item.category}
                    </p>
                    <p
                      className={`truncate text-[11px] capitalize ${
                        active ? "text-zinc-300" : "text-zinc-500"
                      }`}
                    >
                      {item.family} · {item.slot}
                    </p>
                  </div>
                </button>
              );
            })}
          </section>

          <button
            type="button"
            disabled={loading || selectedIds.length === 0 || !API_CONFIGURED}
            onClick={evaluateOutfit}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-zinc-950 px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Layers className="h-4 w-4" />
            {loading ? "Checking compatibility..." : "Check Outfit Compatibility"}
          </button>
        </>
      )}

      {score && (
        <section
          key={`${score.total_score}-${selectedIds.join(",")}`}
          className="fx-arrive rounded-2xl border border-zinc-200 bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-base font-bold text-zinc-950">
              {score.qualitative_label}
            </span>
            {SHOW_NUMERIC_SCORES && (
              <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold">
                <ScoreCount value={score.total_score} />
              </span>
            )}
          </div>
          {score.explanation && (
            <p className="text-xs leading-relaxed text-zinc-700">
              {score.explanation}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {score.fired_rules.map((r) => (
              <span
                key={r}
                className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-medium text-zinc-700"
              >
                {r}
              </span>
            ))}
          </div>
          <button
            ref={saveButtonRef}
            type="button"
            disabled={saving || saved}
            onClick={() => void handleSaveOutfit()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-300 text-xs font-semibold text-zinc-900 disabled:opacity-60"
          >
            <Check className="h-4 w-4" />
            {saving ? "Saving..." : saved ? "Outfit Saved" : "Save Outfit"}
          </button>
          <Link
            href={lookHref("/wardrobe/calendar", selectedIds)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-zinc-700 hover:text-zinc-950"
          >
            <CalendarDays className="h-4 w-4" /> Plan it on the calendar
          </Link>
        </section>
      )}
    </div>
  );
}
