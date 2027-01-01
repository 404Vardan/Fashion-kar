"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Layers, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { LookBoard } from "@/components/look/LookBoard";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import { lookHref, readItemsParam } from "@/lib/lookLinks";
import { celebrate } from "@/lib/fx";
import {
  getAuthAndProfile,
  listOutfits,
  listWardrobeItems,
  type SavedOutfitView,
  type WardrobeItemView,
} from "@/lib/supabase/data";
import { clearPlan, listPlans, setPlan, setWorn } from "@/lib/plans";
import {
  addDays,
  dateKey,
  dayLabel,
  daysBetween,
  parseKey,
  recentRepeat,
  sameOutfit,
  suggestOutfit,
  weekDays,
  weekStart,
  wornCount,
  type OutfitPlan,
} from "@/lib/planLogic";

const short = (key: string) => parseKey(key).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default function CalendarPage() {
  const today = useMemo(() => dateKey(new Date()), []);
  const [start, setStart] = useState(() => weekStart(today));
  const [items, setItems] = useState<WardrobeItemView[]>([]);
  const [outfits, setOutfits] = useState<SavedOutfitView[]>([]);
  // plans for a wide window (two weeks back for repeat checks, through the week on show)
  const [plans, setPlans] = useState<OutfitPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null); // the day the picker is open for
  const [busyDay, setBusyDay] = useState<string | null>(null);
  // arriving from the builder with ?items= : "choose a day for this look"
  const [incoming, setIncoming] = useState<string[]>([]);

  const days = weekDays(start);

  const load = useCallback(async () => {
    setError(null);
    try {
      const ctx = await getAuthAndProfile();
      setSignedOut(ctx.mode === "unauthenticated");
      const [w, o, p] = await Promise.all([
        listWardrobeItems(),
        listOutfits(),
        listPlans(addDays(start, -14), addDays(start, 6)),
      ]);
      setItems(w.items);
      setOutfits(o);
      setPlans(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load your calendar.");
    } finally {
      setLoading(false);
    }
  }, [start]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setIncoming(readItemsParam());
  }, []);

  const piecesOf = (ids: string[]) =>
    ids.map((id) => items.find((i) => i.id === id)).filter((i): i is WardrobeItemView => Boolean(i));
  const planFor = (day: string) => plans.find((p) => p.date === day) ?? null;
  const nameOf = (p: Pick<OutfitPlan, "outfit_id" | "item_ids">) =>
    outfits.find((o) => o.id === p.outfit_id)?.name ??
    outfits.find((o) => sameOutfit({ outfit_id: o.id, item_ids: o.item_ids }, p))?.name ??
    piecesOf(p.item_ids)
      .map((i) => `${i.primary_color.name} ${i.category.replace(/_/g, " ")}`)
      .join(" + ");

  async function run(day: string, fn: () => Promise<void>) {
    setBusyDay(day);
    setError(null);
    try {
      await fn();
      setPlans(await listPlans(addDays(start, -14), addDays(start, 6)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusyDay(null);
    }
  }

  const place = (day: string, outfit: { id: string | null; item_ids: string[] }, source: "pick" | "suggest" | "builder") =>
    run(day, async () => {
      await setPlan({ date: day, outfit_id: outfit.id, item_ids: outfit.item_ids, note: null, worn: day < today }, source);
      setPicking(null);
    });

  function suggest(day: string) {
    const pick = suggestOutfit(outfits, plans, day, today);
    if (pick) void place(day, pick, "suggest");
  }

  async function toggleWorn(day: string, worn: boolean, el: Element | null) {
    await run(day, () => setWorn(day, worn));
    if (worn) celebrate(el, 12);
  }

  const worn30 = wornCount(plans, today);
  const pickerDay = picking;

  return (
    <div className="space-y-4 pb-6">
      <header className="space-y-3">
        <Link href="/wardrobe" className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-zinc-600">
          <ArrowLeft className="h-4 w-4" /> Wardrobe
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">Outfit calendar</h1>
          <p className="mt-0.5 text-xs text-zinc-600">
            Plan the week from your saved looks. We flag anything you wore in the last 7 days.
          </p>
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white p-1.5">
          <button
            type="button"
            onClick={() => setStart(addDays(start, -7))}
            aria-label="Previous week"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="text-center">
            <p className="text-sm font-semibold text-zinc-950">
              {start === weekStart(today) ? "This week" : start === weekStart(addDays(today, 7)) ? "Next week" : `${short(start)} – ${short(addDays(start, 6))}`}
            </p>
            <p className="text-[11px] text-zinc-500">
              {short(start)} – {short(addDays(start, 6))}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStart(addDays(start, 7))}
            aria-label="Next week"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        {start !== weekStart(today) && (
          <button type="button" onClick={() => setStart(weekStart(today))} className="text-xs font-semibold text-zinc-700 underline underline-offset-2">
            Back to this week
          </button>
        )}
      </header>

      {incoming.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E8317A]/30 bg-[#E8317A]/5 p-3 text-xs text-zinc-800">
          <span>Choose a day for this look ({piecesOf(incoming).length || incoming.length} pieces).</span>
          <button type="button" onClick={() => setIncoming([])} aria-label="Cancel" className="flex h-9 w-9 items-center justify-center rounded-lg">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : signedOut ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-center text-xs text-zinc-600">
          Sign in on <Link href="/profile" className="font-semibold underline">Profile</Link>, or preview the demo closet from{" "}
          <Link href="/wardrobe" className="font-semibold underline">Wardrobe</Link>, to plan outfits.
        </div>
      ) : (
        <>
          {worn30 > 0 && (
            <p className="text-xs text-zinc-600">
              You logged <strong className="text-zinc-900">{worn30}</strong> {worn30 === 1 ? "outfit" : "outfits"} in the last 30 days.
            </p>
          )}
          {outfits.length === 0 && incoming.length === 0 && (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-5 text-center">
              <Layers className="mx-auto h-7 w-7 text-zinc-400" />
              <p className="mt-2 text-sm font-semibold text-zinc-900">Save a look to start planning</p>
              <p className="mx-auto mt-1 max-w-xs text-xs text-zinc-600">
                The calendar plans from your saved outfits. Build one, or ask the stylist for ideas.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link href="/create/outfit" className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-950 text-xs font-semibold text-white">
                  Build a look
                </Link>
                <Link href="/create/stylist" className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-zinc-300 bg-white text-xs font-semibold text-zinc-800">
                  Ask the stylist
                </Link>
              </div>
            </div>
          )}

          <ol className="space-y-2.5" aria-label="Days">
            {days.map((day) => {
              const plan = planFor(day);
              const past = day < today;
              const isToday = day === today;
              const repeat = plan ? recentRepeat(plan, day, plans, today) : null;
              const busy = busyDay === day;
              return (
                <li
                  key={day}
                  data-day={day}
                  className={`rounded-2xl border bg-white p-3.5 ${isToday ? "border-zinc-950" : "border-zinc-200"} ${busy ? "opacity-60" : ""}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className={`text-sm font-semibold ${past && !plan?.worn ? "text-zinc-500" : "text-zinc-950"}`}>
                      {dayLabel(day, today)}
                      {Math.abs(daysBetween(today, day)) <= 1 && (
                        <span className="ml-1.5 text-[11px] font-normal text-zinc-500">{short(day)}</span>
                      )}
                    </p>
                    {plan?.worn && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        <Check className="h-3 w-3" /> Worn
                      </span>
                    )}
                  </div>

                  {incoming.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void place(day, { id: null, item_ids: incoming }, "builder").then(() => setIncoming([]))}
                      className="mt-2 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#E8317A] text-xs font-semibold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> {plan ? "Replace with this look" : "Put this look here"}
                    </button>
                  )}

                  {plan ? (
                    <div className="mt-2 space-y-2">
                      <p className="text-xs capitalize text-zinc-700">{nameOf(plan)}</p>
                      <LookBoard size="sm" className="!aspect-[16/9]" pieces={piecesOf(plan.item_ids)} />
                      {repeat && (
                        <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                          You wore this {dayLabel(repeat, today).toLowerCase() === "yesterday" ? "yesterday" : `on ${dayLabel(repeat, today)}`}.
                        </p>
                      )}
                      <div className="grid grid-cols-3 gap-2">
                        {past || isToday ? (
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={plan.worn}
                            onClick={(e) => void toggleWorn(day, !plan.worn, e.currentTarget)}
                            className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl text-[11px] font-semibold ${
                              plan.worn ? "border border-zinc-300 bg-white text-zinc-700" : "bg-zinc-950 text-white"
                            }`}
                          >
                            {plan.worn ? <RotateCcw className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                            {plan.worn ? "Not worn" : "I wore it"}
                          </button>
                        ) : (
                          <Link
                            href={lookHref("/create/tryon", plan.item_ids.slice(0, 3))}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-zinc-950 text-[11px] font-semibold text-white"
                          >
                            <Sparkles className="h-3.5 w-3.5" /> Try on
                          </Link>
                        )}
                        <button
                          type="button"
                          disabled={busy || outfits.length === 0}
                          onClick={() => setPicking(day)}
                          className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-800 disabled:opacity-40"
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void run(day, () => clearPlan(day))}
                          className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-800"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  ) : incoming.length > 0 ? null : (
                    <div className="mt-2 flex items-center gap-2">
                      {past ? (
                        <>
                          <p className="flex-1 text-[11px] text-zinc-500">Nothing logged.</p>
                          <button
                            type="button"
                            disabled={busy || outfits.length === 0}
                            onClick={() => setPicking(day)}
                            className="inline-flex min-h-[40px] items-center rounded-xl border border-zinc-300 bg-white px-3 text-[11px] font-semibold text-zinc-800 disabled:opacity-40"
                          >
                            Log what I wore
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy || outfits.length === 0}
                            onClick={() => setPicking(day)}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl border border-zinc-300 bg-white text-[11px] font-semibold text-zinc-800 disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" /> Pick a look
                          </button>
                          <button
                            type="button"
                            disabled={busy || outfits.length === 0}
                            onClick={() => suggest(day)}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-zinc-950 text-[11px] font-semibold text-white disabled:opacity-40"
                          >
                            <Sparkles className="h-3.5 w-3.5" /> Suggest one
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}

      {pickerDay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Choose a look for ${dayLabel(pickerDay, today)}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
          onClick={(e) => e.target === e.currentTarget && setPicking(null)}
          onKeyDown={(e) => e.key === "Escape" && setPicking(null)}
        >
          <div className="fx-arrive max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 pb-8">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950">
                {pickerDay < today ? "What did you wear" : "Choose a look for"} {dayLabel(pickerDay, today).toLowerCase()}?
              </h2>
              <button type="button" autoFocus onClick={() => setPicking(null)} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-xl">
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-2.5">
              {outfits.map((o) => {
                const rep = recentRepeat({ outfit_id: o.id, item_ids: o.item_ids }, pickerDay, plans, today);
                return (
                  <li key={o.id}>
                    <button
                      type="button"
                      onClick={() => void place(pickerDay, o, "pick")}
                      className="w-full rounded-2xl border border-zinc-200 p-2 text-left hover:border-zinc-400"
                    >
                      <LookBoard size="sm" pieces={piecesOf(o.item_ids)} />
                      <p className="mt-1.5 truncate text-[11px] font-semibold text-zinc-900">{o.name}</p>
                      <p className={`truncate text-[10px] ${rep ? "text-amber-700" : "capitalize text-zinc-500"}`}>
                        {rep ? `Worn ${dayLabel(rep, today).toLowerCase() === "yesterday" ? "yesterday" : dayLabel(rep, today)}` : o.occasion}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Link href="/create/outfit" className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-zinc-300 text-xs font-semibold text-zinc-800">
              Build a new look
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
