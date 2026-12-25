"use client";

import type { InspirationResultResponse } from "@/lib/api/client";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAuthAndProfile } from "@/lib/supabase/data";

/**
 * Saved looks: every Recreate result, so Discover can show your inspiration board.
 *
 * Signed-in users: read from Supabase. The worker stores each result in public.jobs (owner
 * readable) and the screenshot lives in the private inspirations bucket.
 * Demo / signed-out: kept in this browser only, with a small thumbnail, capped at MAX_LOCAL.
 */

export type LookSource = "pinterest" | "instagram" | "tiktok" | "other";

export interface SavedLook {
  id: string; // inspiration id
  title: string;
  source_hint: LookSource;
  created_at: string;
  thumb_url: string | null;
  result: InspirationResultResponse | null; // null when only the job id is known (open fetches it)
}

const LOCAL_KEY = "ft_looks_v1";
const MAX_LOCAL = 12;
const THUMB_WIDTH = 220;

export function lookTitle(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
  if (!base || /^[0-9a-f-]{20,}$/i.test(base)) return "Saved look";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** How much of a look you can already wear from your wardrobe: exact and close matches count. */
export function lookCoverage(result: InspirationResultResponse | null): {
  owned: number;
  total: number;
  pct: number;
} {
  const garments = result?.detected_garments ?? [];
  const owned = garments.filter(
    (g) => g.best_match.label === "exact" || g.best_match.label === "close"
  ).length;
  const total = garments.length;
  return { owned, total, pct: total ? Math.round((owned / total) * 100) : 0 };
}

function readLocal(): SavedLook[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as SavedLook[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(looks: SavedLook[]): void {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(looks.slice(0, MAX_LOCAL)));
  } catch {
    // Storage full: drop the oldest half and try once more without thumbnails
    try {
      const trimmed = looks.slice(0, Math.ceil(MAX_LOCAL / 2)).map((l) => ({ ...l, thumb_url: null }));
      window.localStorage.setItem(LOCAL_KEY, JSON.stringify(trimmed));
    } catch {
      // give up quietly; the look still showed on screen
    }
  }
}

/** A small JPEG thumbnail; the full photo is never kept in storage or memory. */
async function makeThumb(file: File): Promise<string | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { resizeWidth: THUMB_WIDTH, resizeQuality: "medium" });
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

/** Remember a finished Recreate. Signed-in users' looks are already in Supabase. */
export async function recordLook(params: {
  inspirationId: string;
  imageName: string;
  sourceHint: LookSource;
  file?: File | null;
  result: InspirationResultResponse;
}): Promise<void> {
  const ctx = await getAuthAndProfile();
  if (ctx.mode === "supabase") return;
  const look: SavedLook = {
    id: params.inspirationId,
    title: lookTitle(params.file?.name || params.imageName),
    source_hint: params.sourceHint,
    created_at: new Date().toISOString(),
    thumb_url: params.file ? await makeThumb(params.file) : null,
    result: params.result,
  };
  writeLocal([look, ...readLocal().filter((l) => l.id !== look.id)]);
}

interface JobRow {
  payload: { inspiration_id?: string; image_id?: string; source_hint?: LookSource } | null;
  result: (Partial<InspirationResultResponse> & { inspiration_id?: string }) | null;
  created_at: string;
}

export async function listLooks(): Promise<SavedLook[]> {
  const ctx = await getAuthAndProfile();
  if (ctx.mode !== "supabase") return readLocal();

  const supabase = createSupabaseBrowserClient()!;
  const { data: jobs, error } = await supabase
    .from("jobs")
    .select("payload, result, created_at")
    .eq("job_type", "inspiration_recreate")
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(24);
  if (error) throw new Error(`Could not load saved looks: ${error.message}`);
  const rows = (jobs ?? []) as JobRow[];

  // Screenshots the user uploaded (sample looks have none)
  const imageIds = rows
    .map((r) => r.payload?.image_id)
    .filter((id): id is string => Boolean(id && /^[0-9a-f-]{36}$/i.test(id)));
  const thumbs = new Map<string, string>();
  const names = new Map<string, string>();
  if (imageIds.length) {
    const { data: uploads } = await supabase
      .from("inspiration_uploads")
      .select("id, storage_path")
      .in("id", imageIds);
    const paths = (uploads ?? []).map((u) => u.storage_path as string);
    if (paths.length) {
      const { data: signed } = await supabase.storage.from("inspirations").createSignedUrls(paths, 3600);
      const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
      for (const u of uploads ?? []) {
        const url = byPath.get(u.storage_path);
        if (url) thumbs.set(u.id, url);
        names.set(u.id, String(u.storage_path).split("/").pop()?.replace(/^[0-9a-f-]{37}/i, "") || "");
      }
    }
  }

  return rows.map((r) => {
    const inspirationId = String(r.result?.inspiration_id || r.payload?.inspiration_id || "");
    const imageId = r.payload?.image_id || "";
    const hasDetail = Array.isArray(r.result?.detected_garments) && Array.isArray(r.result?.options);
    return {
      id: inspirationId,
      title: lookTitle(names.get(imageId) || imageId),
      source_hint: r.payload?.source_hint || "other",
      created_at: r.created_at,
      thumb_url: thumbs.get(imageId) ?? null,
      result: hasDetail
        ? {
            inspiration_id: inspirationId,
            status: "ready",
            detected_garments: r.result!.detected_garments!,
            options: r.result!.options!,
          }
        : null,
    };
  });
}

/** Forget a look kept in this browser (signed-in looks are removed with Profile → delete data). */
export function forgetLocalLook(id: string): void {
  writeLocal(readLocal().filter((l) => l.id !== id));
}

export function clearLocalLooks(): void {
  try {
    window.localStorage.removeItem(LOCAL_KEY);
  } catch {
    // ignore
  }
}
