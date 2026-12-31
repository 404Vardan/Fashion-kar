"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IMAGE_ACCEPT, prepareUpload } from "@/lib/imagePrep";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { readItemsParam } from "@/lib/lookLinks";
import { Camera, Check, Download, ShieldCheck, Shirt, Sparkles } from "lucide-react";
import { API_CONFIGURED, apiClient, ApiError, type TryOnResponse } from "@/lib/api/client";
import { ApiNotice } from "@/components/ApiNotice";
import { ErrorBanner, LoadingSkeleton } from "@/components/StateCard";
import { listWardrobeItems, type WardrobeItemView } from "@/lib/supabase/data";

const MAX_GARMENTS = 3;

/** Downscale an image to a JPEG data URL, so the request stays small (serverless body limit). */
async function toJpegDataUrl(src: Blob, maxSide: number): Promise<string> {
  const bitmap = await createImageBitmap(src);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not read this image.");
  // White behind transparent cutouts, so garments don't turn black as JPEG
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.88);
}

function describe(item: WardrobeItemView): string {
  const pattern = item.pattern && item.pattern !== "solid" ? `${item.pattern} ` : "";
  return `${item.primary_color.name} ${pattern}${item.category.replace(/_/g, " ")} (${item.family} ${item.slot})`;
}

export default function TryOnPage() {
  const [wardrobe, setWardrobe] = useState<WardrobeItemView[]>([]);
  const [loadingWardrobe, setLoadingWardrobe] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; quota: boolean; paused: boolean } | null>(null);
  const [result, setResult] = useState<TryOnResponse | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoadingWardrobe(true);
    try {
      const res = await listWardrobeItems();
      const usable = res.items.filter((i) => i.status !== "failed");
      setWardrobe(usable);
      const handed = readItemsParam().filter((id) => usable.some((i) => i.id === id));
      if (handed.length) setSelected(handed.slice(0, MAX_GARMENTS));
    } catch (err) {
      setError({ msg: err instanceof Error ? err.message : "Could not load wardrobe.", quota: false, paused: false });
    } finally {
      setLoadingWardrobe(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);
    try {
      setPhoto(await toJpegDataUrl(await prepareUpload(file), 1024));
    } catch (err) {
      setError({ msg: err instanceof Error ? err.message : "Could not read that photo.", quota: false, paused: false });
    }
  }

  function toggle(id: string) {
    setResult(null);
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_GARMENTS ? prev : [...prev, id]
    );
  }

  async function garmentPayload(item: WardrobeItemView) {
    // Prefer the closet photo; fall back to a description (demo items, or a photo we can't fetch)
    if (item.cutout_url) {
      try {
        const blob = await (await fetch(item.cutout_url)).blob();
        return { image_b64: await toJpegDataUrl(blob, 768), description: describe(item) };
      } catch {
        // use the description below
      }
    }
    return { description: describe(item) };
  }

  async function run() {
    if (!photo || selected.length === 0 || !consent) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const items = wardrobe.filter((i) => selected.includes(i.id));
      const garments = await Promise.all(items.map(garmentPayload));
      const t0 = Date.now();
      setResult(await apiClient.tryOn({ person_image_b64: photo, garments, consent }));
      track("tryon_completed", { duration_ms: Date.now() - t0, garment_count: garments.length });
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ msg: err.message, quota: err.status === 429, paused: err.status === 503 });
      } else {
        setError({ msg: err instanceof Error ? err.message : "Try-on failed.", quota: false, paused: false });
      }
    } finally {
      setBusy(false);
    }
  }

  const resultSrc = result ? `data:${result.mime_type};base64,${result.image_b64}` : null;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Try it on</h1>
        <p className="text-xs text-zinc-500">See yourself in up to three pieces from your closet.</p>
      </header>

      <ApiNotice feature="Virtual try-on" />

      {/* 1 · Photo */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">1 · Your photo</h2>
        <input
          ref={fileRef}
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          onChange={(e) => void pickPhoto(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-zinc-300 bg-white p-3 text-left hover:border-zinc-500"
        >
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="Your photo" className="h-20 w-16 rounded-xl object-cover" />
          ) : (
            <span className="flex h-20 w-16 items-center justify-center rounded-xl bg-zinc-100">
              <Camera className="h-6 w-6 text-zinc-500" />
            </span>
          )}
          <span className="text-xs text-zinc-600">
            <span className="block font-semibold text-zinc-900">{photo ? "Change photo" : "Choose a photo"}</span>
            Full or half body, facing the camera, good light. Only you in the picture.
          </span>
        </button>
      </section>

      {/* 2 · Garments */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          2 · Pieces to try ({selected.length}/{MAX_GARMENTS})
        </h2>
        {loadingWardrobe ? (
          <LoadingSkeleton rows={2} />
        ) : wardrobe.length === 0 ? (
          <div className="space-y-3 rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center">
            <Shirt className="mx-auto h-7 w-7 text-zinc-400" />
            <p className="text-xs font-medium text-zinc-600">Add clothes to your wardrobe first.</p>
            <Link
              href="/wardrobe"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-950 px-4 text-xs font-semibold text-white"
            >
              Go to Wardrobe
            </Link>
          </div>
        ) : (
          <div className="fx-stagger grid grid-cols-3 gap-2">
            {wardrobe.map((item) => {
              const on = selected.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggle(item.id)}
                  aria-pressed={on}
                  className={`relative flex flex-col overflow-hidden rounded-2xl border text-left transition-colors ${
                    on ? "fx-picked border-zinc-950 ring-2 ring-zinc-950" : "border-zinc-200 bg-white"
                  }`}
                >
                  {item.cutout_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.cutout_url} alt="" className="aspect-square w-full bg-zinc-50 object-contain" />
                  ) : (
                    <span className="aspect-square w-full" style={{ backgroundColor: item.primary_color.hex }} />
                  )}
                  <span className="truncate px-2 py-1.5 text-[11px] font-semibold capitalize text-zinc-900">
                    {item.primary_color.name} {item.category.replace(/_/g, " ")}
                  </span>
                  {on && (
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-zinc-950 p-1 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 3 · Consent and go */}
      <label className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 bg-white p-3 text-xs text-zinc-700">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-zinc-950"
        />
        <span>
          <span className="flex items-center gap-1 font-semibold text-zinc-900">
            <ShieldCheck className="h-3.5 w-3.5" /> Use my photo for this try-on
          </span>
          It is sent to our AI provider for this one image and never saved by Fashion Twin.{" "}
          <Link href="/privacy" className="underline">Privacy</Link>
        </span>
      </label>

      {error && <ErrorBanner message={error.msg} isQuota={error.quota} isPaused={error.paused} onRetry={() => void run()} />}

      <button
        type="button"
        disabled={busy || !photo || selected.length === 0 || !consent || !API_CONFIGURED}
        onClick={() => void run()}
        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-zinc-950 px-4 text-sm font-semibold text-white disabled:opacity-50"
      >
        <Sparkles className="h-4 w-4" />
        {busy ? "Dressing you… (up to a minute)" : "Try it on"}
      </button>

      {busy && <div className="animate-pulse aspect-[3/4] w-full rounded-2xl bg-zinc-100" aria-hidden="true" />}

      {result && resultSrc && (
        <section className="fx-arrive space-y-2.5">
          {result.demo ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              Demo mode: no try-on model is connected, so there is no render yet. Add a Gemini key on the
              server to see real results.
            </p>
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={resultSrc} alt="You wearing the selected pieces" className="w-full rounded-2xl border border-zinc-200" />
              <a
                href={resultSrc}
                download="fashion-twin-tryon.jpg"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-300 text-xs font-semibold text-zinc-900"
              >
                <Download className="h-4 w-4" /> Save image
              </a>
              <p className="text-center text-[11px] text-zinc-500">
                AI preview: fit and drape are approximate, not a sizing guarantee.
              </p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
