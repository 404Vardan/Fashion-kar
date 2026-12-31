"use client";

import { UploadRejected, IMAGE_ACCEPT } from "@/lib/imagePrep";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { Check, Layers, RefreshCw, ShoppingBag, Sparkles, Upload } from "lucide-react";
import { lookHref } from "@/lib/lookLinks";
import { shopLinks } from "@/lib/shop";
import { MatchBurst } from "@/components/fx/MatchBurst";
import { celebrate } from "@/lib/fx";
import { recordLook } from "@/lib/looks";
import {
  apiClient,
  API_CONFIGURED,
  ApiError,
  type InspirationResultResponse,
} from "@/lib/api/client";
import { ApiNotice } from "@/components/ApiNotice";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import {
  listWardrobeItems,
  saveOutfit,
  uploadInspirationImage,
  type WardrobeItemView,
} from "@/lib/supabase/data";
import { SHOW_NUMERIC_SCORES } from "@/lib/taxonomy";

const LABEL_BADGE: Record<string, string> = {
  exact: "bg-emerald-100 text-emerald-900 border-emerald-200",
  close: "bg-sky-100 text-sky-900 border-sky-200",
  substitute: "bg-amber-100 text-amber-900 border-amber-200",
  missing: "bg-rose-100 text-rose-900 border-rose-200",
};

export default function RecreatePage() {
  const [sourceHint, setSourceHint] = useState<"pinterest" | "instagram" | "other">("pinterest");
  const [selectedName, setSelectedName] = useState("pinterest-smart-casual.jpg");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [wardrobeById, setWardrobeById] = useState<Record<string, WardrobeItemView>>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingOption, setSavingOption] = useState(false);
  const [error, setError] = useState<{ msg: string; quota: boolean; paused: boolean; rejected?: boolean } | null>(null);
  const [result, setResult] = useState<InspirationResultResponse | null>(null);
  const [activeOption, setActiveOption] = useState<"A" | "B" | "C">("A");
  const [savedOption, setSavedOption] = useState<string | null>(null);
  const [showMatchSnap, setShowMatchSnap] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);

  // Thumbnail of the chosen screenshot. The object URL is released when the file changes or the
  // page closes, so a big photo is not held in memory after it is gone.
  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewLoaded(false);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  useEffect(() => {
    void listWardrobeItems()
      .then((res) => {
        const map: Record<string, WardrobeItemView> = {};
        for (const item of res.items) map[item.id] = item;
        setWardrobeById(map);
      })
      .catch(() => {
        // ignore pre-fetch error; recreate still handles API errors cleanly
      });
  }, []);

  async function runRecreate(imageId: string, fileToUpload?: File | null) {
    setLoading(true);
    setError(null);
    setResult(null);
    setSavedOption(null);
    setProgress(15);

    try {
      let resolvedImageId = imageId;
      if (fileToUpload) {
        resolvedImageId = await uploadInspirationImage(fileToUpload, sourceHint);
      }

      const accepted = await apiClient.createInspiration({
        image_id: resolvedImageId,
        source_hint: sourceHint,
        idempotency_key: `ui-${resolvedImageId}-${Date.now()}`,
      });
      setProgress(55);

      const start = Date.now();
      let job = await apiClient.getJob(accepted.job_id);
      while (job.status === "queued" || job.status === "running") {
        if (Date.now() - start > 30000) {
          throw new ApiError(408, "Inspiration analysis timed out. Please retry.");
        }
        await new Promise((r) => setTimeout(r, 400));
        job = await apiClient.getJob(accepted.job_id);
        setProgress(Math.max(55, job.progress));
      }

      if (job.status === "failed") {
        throw new ApiError(
          500,
          job.error_message || "Inspiration analysis failed. Please retry."
        );
      }

      const inspirationId = String(job.result?.inspiration_id || "");
      if (!inspirationId) {
        throw new ApiError(500, "Missing inspiration result ID.");
      }

      const detail = await apiClient.getInspirationResult(inspirationId);
      setProgress(100);
      setResult(detail);
      setActiveOption("A");
      const hasMatch = detail.detected_garments.some(
        (g) => g.best_match.label === "exact" || g.best_match.label === "close"
      );
      setShowMatchSnap(hasMatch);
      const labels = detail.detected_garments.map((g) => g.best_match.label);
      track("recreate_completed", {
        duration_ms: Date.now() - start,
        detected_count: labels.length,
        exact_or_close_count: labels.filter((l) => l === "exact" || l === "close").length,
        missing_count: labels.filter((l) => l === "missing").length,
      });
      // Keep it for the Discover board; a failure here must not hide the result
      void recordLook({
        inspirationId,
        imageName: fileToUpload?.name || imageId,
        sourceHint,
        file: fileToUpload,
        result: detail,
      }).catch(() => undefined);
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
          msg: err instanceof Error ? err.message : "Unexpected error running recreate.",
          quota: false,
          paused: false,
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveCurrentOption() {
    if (!currentOpt) return;
    track("recreate_option_saved", { option: currentOpt.option });
    if (!currentOpt.items || currentOpt.items.length === 0 || !currentOpt.outfit_score) {
      setSavedOption(currentOpt.option);
      return;
    }
    setSavingOption(true);
    setError(null);
    try {
      const pieces = currentOpt.items
        .filter((i) => Boolean(i.wardrobe_item_id))
        .map((i) => ({
          id: i.wardrobe_item_id!,
          slot: wardrobeById[i.wardrobe_item_id!]?.slot ?? "top",
        }));
      await saveOutfit({
        name: `Recreated Option ${currentOpt.option}`,
        occasion: currentOpt.outfit_score.qualitative_label || "casual",
        items: pieces,
        score: currentOpt.outfit_score,
        source: "recreate",
      });
      setSavedOption(currentOpt.option);
      celebrate(saveButtonRef.current);
    } catch (err) {
      setError({
        msg: err instanceof Error ? err.message : "Could not save recreated outfit.",
        quota: false,
        paused: false,
      });
    } finally {
      setSavingOption(false);
    }
  }

  const currentOpt = result?.options.find((o) => o.option === activeOption);

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Hero Workflow
        </p>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">
          Recreate from Screenshot
        </h1>
      </header>

      <ApiNotice feature="Recreate" />

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
        <div className="flex gap-2">
          {(["pinterest", "instagram", "other"] as const).map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setSourceHint(src)}
              className={`min-h-[44px] flex-1 rounded-xl border px-2 text-xs font-semibold capitalize ${
                sourceHint === src
                  ? "fx-picked border-zinc-950 bg-zinc-950 text-white"
                  : "border-zinc-200 bg-zinc-50 text-zinc-700"
              }`}
            >
              {src}
            </button>
          ))}
        </div>

        <label className="flex min-h-[96px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-4 text-center hover:border-zinc-400">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Chosen screenshot"
              decoding="async"
              onLoad={() => setPreviewLoaded(true)}
              data-loaded={previewLoaded}
              className="fx-develop h-20 w-20 rounded-xl border border-zinc-200 object-cover"
            />
          ) : (
            <Upload className="h-5 w-5 text-zinc-600" />
          )}
          <span className="mt-2 text-xs font-semibold text-zinc-800">
            Choose screenshot ({selectedName})
          </span>
          <span className="mt-0.5 text-[11px] text-zinc-500">
            PNG, JPG, or WebP from Pinterest / Instagram
          </span>
          <input
            type="file"
            accept={IMAGE_ACCEPT}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setSelectedName(file.name);
                setSelectedFile(file);
              }
            }}
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={loading || !API_CONFIGURED}
            onClick={() => void runRecreate(selectedName, selectedFile)}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            Analyze & Match
          </button>
          <button
            type="button"
            disabled={loading || !API_CONFIGURED}
            onClick={() => void runRecreate("indian-festive-kurta-look", null)}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 disabled:opacity-50"
          >
            Try Indian Kurta Sample
          </button>
        </div>
      </section>

      {loading && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-700">
              <span>Detecting garments & matching wardrobe...</span>
              <span>{progress ?? 0}%</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-100">
              <div
                className="h-full bg-zinc-950 transition-all"
                style={{ width: `${progress ?? 20}%` }}
              />
            </div>
          </div>
          <LoadingSkeleton rows={2} />
        </div>
      )}

      {error && (
        <ErrorBanner
          message={error.msg}
          isQuota={error.quota}
          isPaused={error.paused}
          title={error.rejected ? "This photo can’t be used" : undefined}
          onRetry={error.rejected ? undefined : () => runRecreate(selectedName)}
        />
      )}

      {result && (
        <div className="space-y-5">
          {showMatchSnap && (
            <MatchBurst onDone={() => setShowMatchSnap(false)} />
          )}
          <section className="fx-stagger space-y-2.5">
            <h2 className="text-sm font-semibold text-zinc-900">
              Detected Garments ({result.detected_garments.length})
            </h2>
            {result.detected_garments.map((g) => (
              <div
                key={g.extracted_garment_id}
                className="rounded-2xl border border-zinc-200 bg-white p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-4 w-4 rounded-full border border-zinc-300"
                      style={{ backgroundColor: g.attributes.primary_color.hex }}
                    />
                    <span className="text-sm font-semibold capitalize text-zinc-950">
                      {g.attributes.primary_color.name} {g.attributes.category}
                    </span>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                      LABEL_BADGE[g.best_match.label] || LABEL_BADGE.missing
                    }`}
                  >
                    {g.best_match.label}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-600">
                  {g.best_match.reason}
                </p>
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <div className="grid grid-cols-3 gap-2" role="tablist">
              {(["A", "B", "C"] as const).map((opt) => (
                <button
                  key={opt}
                  role="tab"
                  type="button"
                  aria-selected={activeOption === opt}
                  onClick={() => setActiveOption(opt)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                    activeOption === opt
                      ? "fx-picked border-zinc-950 bg-zinc-950 text-white"
                      : "border-zinc-200 bg-white text-zinc-700"
                  }`}
                >
                  Option {opt}
                </button>
              ))}
            </div>

            {currentOpt && (
              <div
                key={currentOpt.option}
                className="fx-arrive rounded-2xl border border-zinc-200 bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-950">
                    {currentOpt.title}
                  </h3>
                  {currentOpt.outfit_score && (
                    <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-800">
                      {currentOpt.outfit_score.qualitative_label}
                      {SHOW_NUMERIC_SCORES
                        ? ` (${Math.round(currentOpt.outfit_score.total_score)}/100)`
                        : ""}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-600">{currentOpt.summary}</p>

                {currentOpt.items && currentOpt.items.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {currentOpt.items.map((item, idx) => {
                      const signedThumb = item.wardrobe_item_id
                        ? wardrobeById[item.wardrobe_item_id]?.cutout_url
                        : null;
                      return (
                        <div
                          key={`${item.wardrobe_item_id}-${idx}`}
                          className="flex flex-col items-center rounded-xl border border-zinc-100 bg-zinc-50 p-3 text-center"
                        >
                          {signedThumb ? (
                            <img
                              loading="lazy"
                              decoding="async"
                              src={signedThumb}
                              alt={item.category || "Piece"}
                              className="h-12 w-12 rounded-xl border border-zinc-200 object-contain bg-white"
                            />
                          ) : (
                            <div
                              className="h-12 w-12 rounded-xl border border-zinc-200 shadow-xs"
                              style={{
                                backgroundColor:
                                  item.primary_color?.hex || "#e4e4e7",
                              }}
                            />
                          )}
                          <p className="mt-2 text-[11px] font-semibold capitalize text-zinc-900">
                            {item.category || "Piece"}
                          </p>
                          <p className="text-[10px] capitalize text-zinc-500">
                            {item.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {currentOpt.missing_pieces && currentOpt.missing_pieces.length > 0 && (
                  <ul className="space-y-2">
                    {currentOpt.missing_pieces.map((mp, idx) => (
                      <li key={idx} className="rounded-xl bg-zinc-50 px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="capitalize text-zinc-800">{mp.description}</span>
                          <span className="text-[11px] font-medium capitalize text-zinc-500">{mp.slot}</span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <ShoppingBag className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                          {shopLinks(mp).map((l) => (
                            <a
                              key={l.store}
                              href={l.href}
                              target="_blank"
                              rel="noopener noreferrer sponsored"
                              className="rounded-full border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:border-zinc-950"
                            >
                              {l.store}
                            </a>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {(currentOpt.items ?? []).some((i) => i.wardrobe_item_id) && (
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href={lookHref("/create/outfit", (currentOpt.items ?? []).map((i) => i.wardrobe_item_id))}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900"
                    >
                      <Layers className="h-4 w-4" /> Open in builder
                    </Link>
                    <Link
                      href={lookHref("/create/tryon", (currentOpt.items ?? []).map((i) => i.wardrobe_item_id).slice(0, 3))}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-900"
                    >
                      <Sparkles className="h-4 w-4" /> Try it on
                    </Link>
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    ref={saveButtonRef}
                    type="button"
                    disabled={savingOption}
                    onClick={() => void handleSaveCurrentOption()}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-3 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    {savingOption
                      ? "Saving..."
                      : savedOption === currentOpt.option
                        ? "Saved to Outfits"
                        : `Save Option ${currentOpt.option}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => void runRecreate(selectedName, selectedFile)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 px-3 text-xs font-semibold text-zinc-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Re-run
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
