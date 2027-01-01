"use client";

import { UploadRejected, IMAGE_ACCEPT } from "@/lib/imagePrep";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, Layers, LogIn, Plus, Shirt, Sparkles, Trash2, X } from "lucide-react";
import { lookHref } from "@/lib/lookLinks";
import { LookBoard } from "@/components/look/LookBoard";
import { ClosetFilters } from "@/components/wardrobe/ClosetFilters";
import { EMPTY_QUERY, queryFromParams, queryToParams, searchCloset, type ClosetQuery } from "@/lib/closetSearch";
import { ApiError } from "@/lib/api/client";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import {
  deleteWardrobeItem,
  listOutfits,
  listWardrobeItems,
  setDemoPreviewEnabled,
  updateWardrobeItemTags,
  uploadAndAnalyzeGarments,
  type AuthProfileContext,
  type SavedOutfitView,
  type WardrobeItemView,
} from "@/lib/supabase/data";
import { TAXONOMY } from "@/lib/taxonomy";
import { celebrate, unravel } from "@/lib/fx";

export default function WardrobePage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<AuthProfileContext["mode"]>("unauthenticated");
  const [items, setItems] = useState<WardrobeItemView[]>([]);
  const [outfits, setOutfits] = useState<SavedOutfitView[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [query, setQuery] = useState<ClosetQuery>(EMPTY_QUERY);
  const queryReady = useRef(false);
  const [editing, setEditing] = useState<WardrobeItemView | null>(null);
  const [editColorName, setEditColorName] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<{ msg: string; quota: boolean; paused: boolean; rejected?: boolean } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wardrobeRes, outfitRows] = await Promise.all([
        listWardrobeItems(),
        listOutfits(),
      ]);
      setMode(wardrobeRes.mode);
      setItems(wardrobeRes.items);
      setOutfits(outfitRows);
      // "Edit details" on the garment viewer lands here with ?edit=id
      const editId = new URLSearchParams(window.location.search).get("edit");
      const target = editId ? wardrobeRes.items.find((i) => i.id === editId) : undefined;
      if (target) {
        setEditing(target);
        setEditColorName(target.primary_color.name);
        window.history.replaceState(null, "", "/wardrobe");
      }
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Failed to load wardrobe.",
        quota: false,
        paused: false,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Filters live in the URL, so coming back from a garment page shows the same results
  useEffect(() => {
    setQuery(queryFromParams(new URLSearchParams(window.location.search)));
  }, []);
  useEffect(() => {
    if (!queryReady.current) {
      queryReady.current = true;
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.has("edit")) return; // loadAll still needs it; it clears the URL itself
    const qs = queryToParams(query);
    window.history.replaceState(null, "", qs ? `/wardrobe?${qs}` : "/wardrobe");
  }, [query]);

  // Escape closes the edit sheet (unless a save or delete is in flight)
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingEdit) setEditing(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, savingEdit]);

  const tabDef = TAXONOMY.wardrobe_tabs.find((t) => t.id === activeTab);
  const isOutfitsTab = tabDef?.kind === "outfits";
  const inTab = items.filter((item) => {
    if (!tabDef || isOutfitsTab) return true;
    const slotMatch = tabDef.slots.includes(item.slot);
    const familyMatch = tabDef.family ? item.family === tabDef.family : true;
    return slotMatch && familyMatch;
  });
  const filtered = searchCloset(inTab, query);

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadProgress(5);
    setError(null);
    try {
      const updated = await uploadAndAnalyzeGarments(Array.from(files), (pct) => {
        setUploadProgress(pct);
      });
      setItems(updated);
      celebrate(document.querySelector("[data-fx-upload]"));
    } catch (err) {
      if (err instanceof ApiError) {
        setError({
          msg: err.message,
          quota: err.status === 429,
          paused: err.status === 503,
        });
      } else if (err instanceof UploadRejected) {
        setError({ msg: err.message, quota: false, paused: false, rejected: true });
      } else {
        setError({
          msg: err instanceof Error ? err.message : "Upload failed.",
          quota: false,
          paused: false,
        });
      }
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  async function saveEdit(target: WardrobeItemView) {
    setSavingEdit(true);
    setError(null);
    try {
      const saved = await updateWardrobeItemTags(target, {
        category: target.category,
        fit: target.fit,
        pattern: target.pattern,
        colorName: editColorName,
      });
      setItems((prev) => prev.map((i) => (i.id === saved.id ? saved : i)));
      setEditing(null);
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Could not save edits.",
        quota: false,
        paused: false,
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function removeItem(id: string) {
    setSavingEdit(true);
    setError(null);
    try {
      await deleteWardrobeItem(id);
      setEditing(null);
      // Let the tile pull apart before it leaves the grid
      await unravel(document.querySelector(`[data-item-id="${CSS.escape(id)}"]`));
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Could not delete item.",
        quota: false,
        paused: false,
      });
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-zinc-950">
            Wardrobe
          </h1>
          <p className="text-xs text-zinc-500">
            {mode === "demo" ? "Demo preview · " : ""}
            {items.length} {items.length === 1 ? "garment" : "garments"}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
        <Link
          href="/wardrobe/calendar"
          aria-label="Outfit calendar"
          title="Outfit calendar"
          className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-zinc-800 hover:border-zinc-400"
        >
          <CalendarDays className="h-5 w-5" />
        </Link>
        <label
          data-fx-upload
          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl px-4 text-xs font-semibold text-white ${
            mode === "unauthenticated" || uploading
              ? "bg-zinc-400 cursor-not-allowed"
              : "bg-zinc-950"
          }`}
        >
          <Plus className="h-4 w-4" />
          {uploading ? "Analyzing..." : "Add Clothes"}
          <input
            type="file"
            multiple
            ref={fileInputRef}
            accept={IMAGE_ACCEPT}
            className="sr-only"
            disabled={uploading || mode === "unauthenticated"}
            onChange={(e) => {
              void handleUpload(e.target.files);
              e.currentTarget.value = "";
            }}
          />
        </label>
        </div>
      </header>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TAXONOMY.wardrobe_tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[44px] min-w-[44px] shrink-0 rounded-xl px-3 text-xs font-semibold ${
              activeTab === tab.id
                ? "fx-picked bg-zinc-950 text-white"
                : "border border-zinc-200 bg-white text-zinc-700"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {uploading && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-3">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-700">
            <span>Uploading & analyzing garment...</span>
            <span>{uploadProgress ?? 10}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-100">
            <div
              className="h-full bg-zinc-950 transition-all"
              style={{ width: `${uploadProgress ?? 10}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <ErrorBanner
          message={error.msg}
          isQuota={error.quota}
          isPaused={error.paused}
          title={error.rejected ? "This photo can’t be used" : undefined}
          onRetry={error.rejected ? undefined : loadAll}
        />
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : mode === "unauthenticated" ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center space-y-3">
          <LogIn className="mx-auto h-7 w-7 text-zinc-500" />
          <div>
            <h2 className="text-sm font-bold text-zinc-900">
              Sign in to access your private wardrobe
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              Your clothing photos are stored privately under your Supabase session.
            </p>
          </div>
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
                void loadAll();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-zinc-300 bg-white px-4 text-xs font-semibold text-zinc-800"
            >
              Preview Demo Closet
            </button>
          </div>
        </div>
      ) : isOutfitsTab ? (
        outfits.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center">
            <Layers className="mx-auto h-7 w-7 text-zinc-400" />
            <p className="mt-2 text-xs font-medium text-zinc-700">
              Build or recreate an outfit to save it here.
            </p>
            <Link
              href="/create/outfit"
              className="mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white"
            >
              Build an Outfit
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5">
            {outfits.map((outfit) => (
              <Link
                key={outfit.id}
                href={lookHref("/create/outfit", outfit.item_ids)}
                className="block rounded-2xl border border-zinc-200 bg-white p-4 space-y-1.5 hover:border-zinc-400"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="truncate text-sm font-bold text-zinc-950">
                    {outfit.name}
                  </h2>
                  <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-800">
                    {outfit.score_label}
                  </span>
                </div>
                <p className="text-xs capitalize text-zinc-500">
                  {outfit.occasion} · {outfit.item_ids.length} pieces · {outfit.source}
                </p>
                <LookBoard
                  size="sm"
                  className="mt-2 !aspect-[16/9]"
                  pieces={outfit.item_ids
                    .map((id) => items.find((i) => i.id === id))
                    .filter((i): i is WardrobeItemView => Boolean(i))}
                />
              </Link>
            ))}
          </div>
        )
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center">
          <Shirt className="mx-auto h-8 w-8 text-zinc-400" />
          <h2 className="mt-2 text-sm font-semibold text-zinc-900">Your closet is empty</h2>
          <p className="mx-auto mt-1 max-w-xs text-xs text-zinc-600">
            Add photos of clothes you own. We cut out the background and tag each piece for you.
          </p>
          <ul className="mx-auto mt-3 max-w-xs space-y-1 text-left text-[11px] text-zinc-500">
            <li>· One piece per photo works best, laid flat or on a hanger</li>
            <li>· Daylight, plain background, the whole garment in frame</li>
            <li>· iPhone photos are fine, up to 10 at a time</li>
          </ul>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="mt-4 disabled:opacity-40 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white"
          >
            Add your first photos
          </button>
        </div>
      ) : (
        <>
        <ClosetFilters items={inTab} query={query} onChange={setQuery} shown={filtered.length} total={inTab.length} />
        {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center">
          <Shirt className="mx-auto h-7 w-7 text-zinc-400" />
          <p className="mt-2 text-xs font-medium text-zinc-600">
            {inTab.length === 0 ? "No items in this category yet." : "Nothing in your closet matches that."}
          </p>
          {inTab.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery({ ...EMPTY_QUERY, sort: query.sort })}
              className="mt-3 inline-flex min-h-[44px] items-center rounded-xl border border-zinc-300 bg-white px-4 text-xs font-semibold text-zinc-800"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="fx-stagger grid grid-cols-2 gap-3">
          {filtered.map((item) => (
            <Link
              key={item.id}
              data-item-id={item.id}
              href={`/wardrobe/item?id=${encodeURIComponent(item.id)}`}
              className="flex min-h-[44px] flex-col rounded-2xl border border-zinc-200 bg-white p-3 text-left hover:border-zinc-400"
            >
              <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-xl bg-zinc-50">
                {item.cutout_url && !brokenImages[item.id] ? (
                  <img
                    loading="lazy"
                    decoding="async"
                    ref={(el) => {
                      if (el?.complete && el.naturalWidth) el.dataset.loaded = "true";
                    }}
                    onLoad={(e) => {
                      e.currentTarget.dataset.loaded = "true";
                    }}
                    src={item.cutout_url}
                    alt={`${item.primary_color.name} ${item.category}`}
                    onError={() =>
                      setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                    }
                    className="fx-develop h-full w-full object-contain p-1"
                  />
                ) : (
                  <div
                    className="h-12 w-12 rounded-xl border border-zinc-200 shadow-xs"
                    style={{ backgroundColor: item.primary_color.hex }}
                  />
                )}
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-1">
                <p className="truncate text-xs font-semibold capitalize text-zinc-950">
                  {item.primary_color.name} {item.category}
                </p>
                <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600">
                  {item.source}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] capitalize text-zinc-500">
                {item.family} · {item.fit}
              </p>
            </Link>
          ))}
        </div>
        )}
        </>
      )}

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-garment-title"
          onClick={(e) => {
            // Tapping the dimmed backdrop closes the sheet
            if (e.target === e.currentTarget && !savingEdit) setEditing(null);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="edit-garment-title" className="text-base font-bold text-zinc-950">
                Edit Garment Tags
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditing(null)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-zinc-700">Category</span>
                <select
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({ ...editing, category: e.target.value })
                  }
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-300 px-3 text-sm"
                >
                  {TAXONOMY.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.family})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="font-semibold text-zinc-700">Fit</span>
                <select
                  value={editing.fit}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      fit: e.target.value as WardrobeItemView["fit"],
                    })
                  }
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-300 px-3 text-sm"
                >
                  {TAXONOMY.fits.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="font-semibold text-zinc-700">Pattern</span>
                <select
                  value={editing.pattern}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      pattern: e.target.value as WardrobeItemView["pattern"],
                    })
                  }
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-300 px-3 text-sm"
                >
                  {TAXONOMY.patterns.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="font-semibold text-zinc-700">Primary Colour Name</span>
                <input
                  type="text"
                  value={editColorName}
                  onChange={(e) => setEditColorName(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-300 px-3 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Link href={lookHref("/create/outfit", [editing.id])} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900">
                <Layers className="h-4 w-4" /> Style this
              </Link>
              <Link href={lookHref("/create/tryon", [editing.id])} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900">
                <Sparkles className="h-4 w-4" /> Try it on
              </Link>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void saveEdit(editing)}
                className="min-h-[44px] flex-1 rounded-xl bg-zinc-950 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save Tag Edits"}
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void removeItem(editing.id)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-semibold text-rose-800 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
