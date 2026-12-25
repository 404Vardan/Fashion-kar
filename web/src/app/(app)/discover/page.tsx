"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bookmark, Camera, RefreshCw, Trash2, X } from "lucide-react";
import { apiClient, API_CONFIGURED } from "@/lib/api/client";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import { getAuthAndProfile } from "@/lib/supabase/data";
import {
  forgetLocalLook,
  listLooks,
  lookCoverage,
  type LookSource,
  type SavedLook,
} from "@/lib/looks";

const FILTERS: { id: "all" | LookSource; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pinterest", label: "Pinterest" },
  { id: "instagram", label: "Instagram" },
  { id: "other", label: "Other" },
];

const LABEL_STYLE: Record<string, string> = {
  exact: "bg-emerald-100 text-emerald-900 border-emerald-200",
  close: "bg-sky-100 text-sky-900 border-sky-200",
  substitute: "bg-amber-100 text-amber-900 border-amber-200",
  missing: "bg-rose-100 text-rose-900 border-rose-200",
};

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Ring showing how much of the look is already in your wardrobe. */
function CoverageRing({ pct, size = 40 }: { pct: number; size?: number }) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: size,
        height: size,
        background: `conic-gradient(#E8317A ${pct * 3.6}deg, rgb(228 228 231) 0deg)`,
      }}
      aria-label={`${pct}% already in your wardrobe`}
    >
      <span
        className="flex items-center justify-center rounded-full bg-white text-[10px] font-bold tabular-nums text-zinc-900"
        style={{ width: size - 8, height: size - 8 }}
      >
        {pct}%
      </span>
    </span>
  );
}

/** When there is no screenshot, the look's own colours make the cover. */
function ColourCover({ look }: { look: SavedLook }) {
  const colours = (look.result?.detected_garments ?? []).map((g) => g.attributes.primary_color.hex);
  const stripes = colours.length ? colours : ["#0F7C83", "#E8317A", "#F6ECDD"];
  return (
    <div className="flex h-full w-full">
      {stripes.map((c, i) => (
        <span key={i} className="h-full flex-1" style={{ backgroundColor: c }} />
      ))}
    </div>
  );
}

export default function DiscoverPage() {
  const [looks, setLooks] = useState<SavedLook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [open, setOpen] = useState<SavedLook | null>(null);
  const [openLoading, setOpenLoading] = useState(false);
  const [isLocal, setIsLocal] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ctx, list] = await Promise.all([getAuthAndProfile(), listLooks()]);
      setIsLocal(ctx.mode !== "supabase");
      setLooks(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your saved looks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Escape closes the detail sheet
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const shown = useMemo(
    () =>
      looks.filter((l) =>
        filter === "all" ? true : filter === "other" ? !["pinterest", "instagram"].includes(l.source_hint) : l.source_hint === filter
      ),
    [looks, filter]
  );

  const stats = useMemo(() => {
    const withResult = looks.filter((l) => l.result);
    const avg = withResult.length
      ? Math.round(withResult.reduce((sum, l) => sum + lookCoverage(l.result).pct, 0) / withResult.length)
      : 0;
    const missing = withResult.reduce(
      (n, l) => n + (l.result?.detected_garments.filter((g) => g.best_match.label === "missing").length ?? 0),
      0
    );
    return { avg, missing };
  }, [looks]);

  async function openLook(look: SavedLook) {
    setOpen(look);
    if (look.result || !API_CONFIGURED || !look.id) return;
    // Older looks only stored the job; fetch the full result on demand
    setOpenLoading(true);
    try {
      const detail = await apiClient.getInspirationResult(look.id);
      const full = { ...look, result: detail };
      setOpen(full);
      setLooks((prev) => prev.map((l) => (l.id === look.id ? full : l)));
    } catch {
      // keep the sheet open with what we have
    } finally {
      setOpenLoading(false);
    }
  }

  function removeLook(id: string) {
    forgetLocalLook(id);
    setLooks((prev) => prev.filter((l) => l.id !== id));
    setOpen(null);
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">Lookbook</p>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Discover</h1>
        <p className="text-xs text-zinc-500">
          Every look you recreate is pinned here, with how much of it you already own.
        </p>
      </header>

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={() => void load()} />
      ) : looks.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-8 text-center">
          <Bookmark className="mx-auto h-8 w-8 text-zinc-400" />
          <h2 className="mt-3 text-sm font-semibold text-zinc-900">No saved looks yet</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Recreate a Pinterest or Instagram screenshot and it lands here, matched against your wardrobe.
          </p>
          <Link
            href="/create/recreate"
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-zinc-950 px-5 py-2.5 text-xs font-semibold text-white"
          >
            <Camera className="h-4 w-4" />
            Recreate a look
          </Link>
        </div>
      ) : (
        <>
          <section className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl border border-zinc-200 bg-white p-3">
              <p className="text-lg font-bold tabular-nums text-zinc-950">{looks.length}</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">Looks</p>
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-white p-3">
              <p className="text-lg font-bold tabular-nums text-zinc-950">{stats.avg}%</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">Owned</p>
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-white p-3">
              <p className="text-lg font-bold tabular-nums text-zinc-950">{stats.missing}</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">To find</p>
            </div>
          </section>

          <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Filter by source">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                role="tab"
                type="button"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-semibold ${
                  filter === f.id
                    ? "fx-picked bg-zinc-950 text-white"
                    : "border border-zinc-200 bg-white text-zinc-700"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center text-xs text-zinc-500">
              No looks from this source yet.
            </p>
          ) : (
            <section key={filter} className="fx-stagger grid grid-cols-2 gap-3">
              {shown.map((look) => {
                const cov = lookCoverage(look.result);
                return (
                  <button
                    key={look.id}
                    type="button"
                    onClick={() => void openLook(look)}
                    className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-left hover:border-zinc-400"
                  >
                    <div className="relative h-32 w-full overflow-hidden bg-zinc-100">
                      {look.thumb_url ? (
                        <img
                          src={look.thumb_url}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          ref={(el) => {
                            if (el?.complete && el.naturalWidth) el.dataset.loaded = "true";
                          }}
                          onLoad={(e) => {
                            e.currentTarget.dataset.loaded = "true";
                          }}
                          className="fx-develop h-full w-full object-cover"
                        />
                      ) : (
                        <ColourCover look={look} />
                      )}
                      <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold capitalize text-zinc-800">
                        {look.source_hint}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 p-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-zinc-950">{look.title}</p>
                        <p className="text-[10px] text-zinc-500">
                          {look.result ? `${cov.owned}/${cov.total} owned · ` : ""}
                          {timeAgo(look.created_at)}
                        </p>
                      </div>
                      {look.result && <CoverageRing pct={cov.pct} size={34} />}
                    </div>
                  </button>
                );
              })}
            </section>
          )}
        </>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="look-title"
          onClick={(e) => e.target === e.currentTarget && setOpen(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div className="fx-arrive max-h-[85vh] w-full max-w-md space-y-4 overflow-y-auto rounded-3xl bg-white p-5">
            <div className="flex items-start gap-3">
              {open.result && <CoverageRing pct={lookCoverage(open.result).pct} size={48} />}
              <div className="min-w-0 flex-1">
                <h2 id="look-title" className="text-base font-bold text-zinc-950">
                  {open.title}
                </h2>
                <p className="text-xs text-zinc-500 capitalize">
                  {open.source_hint} · {timeAgo(open.created_at)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOpen(null)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {openLoading ? (
              <LoadingSkeleton rows={2} />
            ) : open.result ? (
              <>
                <section className="fx-stagger space-y-2">
                  {open.result.detected_garments.map((g) => (
                    <div key={g.extracted_garment_id} className="rounded-2xl border border-zinc-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-sm font-semibold capitalize text-zinc-950">
                          <span
                            className="h-4 w-4 rounded-full border border-zinc-300"
                            style={{ backgroundColor: g.attributes.primary_color.hex }}
                          />
                          {g.attributes.primary_color.name} {g.attributes.category.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                            LABEL_STYLE[g.best_match.label] || LABEL_STYLE.missing
                          }`}
                        >
                          {g.best_match.label === "missing" ? "to find" : g.best_match.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-600">{g.best_match.reason}</p>
                    </div>
                  ))}
                </section>
                {open.result.options[0] && (
                  <section className="rounded-2xl bg-zinc-50 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                      Best way to wear it
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-zinc-950">{open.result.options[0].title}</p>
                    <p className="mt-0.5 text-xs text-zinc-600">{open.result.options[0].summary}</p>
                  </section>
                )}
              </>
            ) : (
              <p className="text-xs text-zinc-500">The details of this look are not available right now.</p>
            )}

            <div className="flex gap-2">
              <Link
                href="/create/recreate"
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-950 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Recreate another
              </Link>
              {isLocal && (
                <button
                  type="button"
                  onClick={() => removeLook(open.id)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-semibold text-rose-800"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
