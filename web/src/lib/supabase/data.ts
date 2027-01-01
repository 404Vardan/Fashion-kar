"use client";

import { prepareUpload, prepareUploads, UploadRejected } from "@/lib/imagePrep";
import { API_CONFIGURED, apiClient, ApiError, type GarmentAttributes, type OutfitScoreResponse } from "@/lib/api/client";
import {
  CURRENT_CONSENT_VERSION,
  DEFAULT_CONSENTS,
  hasValidBetaConsents,
  INITIAL_DEMO_WARDROBE,
  type ConsentState,
  type DemoWardrobeItem,
} from "@/lib/demo-store";
import { TAXONOMY } from "@/lib/taxonomy";
import { createSupabaseBrowserClient } from "./client";
import { identify, track } from "@/lib/analytics";

export interface WardrobeItemView extends DemoWardrobeItem {
  cutout_url?: string | null;
  status: "pending" | "ready" | "failed";
  field_sources: Record<string, string>;
  set_id?: string | null;
}

export interface SavedOutfitView {
  id: string;
  name: string;
  occasion: string;
  score_label: string;
  explanation?: string | null;
  source: "manual" | "recreate" | "stylist";
  item_ids: string[];
  created_at: string;
}

export interface AuthProfileContext {
  mode: "supabase" | "demo" | "unauthenticated";
  userId: string | null;
  email: string | null;
  consents: ConsentState;
  hasRequiredConsents: boolean;
  needsReprompt: boolean;
}

const DEMO_PREVIEW_KEY = "ft_demo_preview";
const DEMO_WARDROBE_STORAGE = "ft_demo_wardrobe_v1";
const DEMO_OUTFITS_STORAGE = "ft_demo_outfits_v1";

export function isDemoPreviewEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      window.sessionStorage.setItem(DEMO_PREVIEW_KEY, "1");
      return true;
    }
    return window.sessionStorage.getItem(DEMO_PREVIEW_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemoPreviewEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.sessionStorage.setItem(DEMO_PREVIEW_KEY, "1");
    } else {
      window.sessionStorage.removeItem(DEMO_PREVIEW_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function demoItemToView(item: DemoWardrobeItem): WardrobeItemView {
  return {
    ...item,
    status: "ready",
    field_sources: {},
    cutout_url: null,
  };
}

function makeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "upload.png";
}

export async function getAuthAndProfile(): Promise<AuthProfileContext> {
  const supabase = createSupabaseBrowserClient();
  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData?.session?.user ?? null;
    if (user) {
      const [{ data: consentRows, error: consentErr }, { data: profileRow }] = await Promise.all([
        supabase
          .from("privacy_consents")
          .select("purpose, granted, consent_version, granted_at, revoked_at")
          .eq("user_id", user.id),
        supabase
          .from("profiles")
          .select("style_tags")
          .eq("user_id", user.id)
          .maybeSingle(),
      ]);

      if (consentErr) {
        throw new Error(`Could not load privacy consents: ${consentErr.message}`);
      }

      const byPurpose = new Map<string, { granted: boolean; consent_version: string; granted_at?: string | null; revoked_at?: string | null }>();
      for (const row of consentRows ?? []) {
        byPurpose.set(row.purpose, row);
      }

      const ageRow = byPurpose.get("age_18_plus");
      const aiRow = byPurpose.get("ai_processing");
      const trainRow = byPurpose.get("optional_training");

      const versionMismatch =
        (ageRow && ageRow.consent_version !== CURRENT_CONSENT_VERSION) ||
        (aiRow && aiRow.consent_version !== CURRENT_CONSENT_VERSION);

      const consents: ConsentState = {
        age_18_plus: Boolean(ageRow?.granted && !ageRow?.revoked_at),
        ai_processing: Boolean(aiRow?.granted && !aiRow?.revoked_at),
        optional_training: Boolean(trainRow?.granted && !trainRow?.revoked_at),
        consent_version: versionMismatch ? CURRENT_CONSENT_VERSION : ageRow?.consent_version || CURRENT_CONSENT_VERSION,
        granted_at: ageRow?.granted_at ?? null,
        style_tags: Array.isArray(profileRow?.style_tags) && profileRow.style_tags.length > 0
          ? profileRow.style_tags
          : DEFAULT_CONSENTS.style_tags,
      };

      const valid = !versionMismatch && Boolean(consents.age_18_plus && consents.ai_processing);
      identifyOnce(user.id, false);
      return {
        mode: "supabase",
        userId: user.id,
        email: user.email ?? null,
        consents,
        hasRequiredConsents: valid,
        needsReprompt: Boolean(versionMismatch),
      };
    }
  }

  if (isDemoPreviewEnabled()) {
    let consents = DEFAULT_CONSENTS;
    let needsReprompt = false;
    try {
      const raw = window.localStorage.getItem("ft_consents");
      if (raw) {
        const parsed = JSON.parse(raw) as ConsentState;
        if (parsed.consent_version !== CURRENT_CONSENT_VERSION) {
          needsReprompt = true;
          consents = { ...parsed, consent_version: CURRENT_CONSENT_VERSION };
        } else {
          consents = parsed;
        }
      }
    } catch {
      // ignore
    }
    identifyOnce(null, true);
    return {
      mode: "demo",
      userId: "demo-user",
      email: "demo-preview@fashiontwin.local",
      consents,
      hasRequiredConsents: hasValidBetaConsents(consents),
      needsReprompt,
    };
  }

  return {
    mode: "unauthenticated",
    userId: null,
    email: null,
    consents: DEFAULT_CONSENTS,
    hasRequiredConsents: false,
    needsReprompt: false,
  };
}

let identified: string | null | undefined;
/** Tell analytics who is signed in, once per change (internal UUID only). */
function identifyOnce(userId: string | null, isDemo: boolean) {
  const key = isDemo ? "demo" : userId;
  if (identified === key) return;
  identified = key;
  identify(userId, isDemo);
}

export async function saveProfileAndConsents(updated: ConsentState): Promise<void> {
  const nowIso = new Date().toISOString();
  const normalized: ConsentState = {
    ...updated,
    consent_version: CURRENT_CONSENT_VERSION,
    granted_at: nowIso,
  };
  if (normalized.age_18_plus && normalized.ai_processing) {
    track("onboarding_completed", { style_count: normalized.style_tags?.length ?? 0 });
  }

  const supabase = createSupabaseBrowserClient();
  if (supabase) {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (user) {
      const uid = user.id;
      const { error: cErr } = await supabase.from("privacy_consents").upsert(
        [
          {
            user_id: uid,
            purpose: "age_18_plus",
            granted: normalized.age_18_plus,
            consent_version: CURRENT_CONSENT_VERSION,
            granted_at: normalized.age_18_plus ? nowIso : null,
            revoked_at: normalized.age_18_plus ? null : nowIso,
          },
          {
            user_id: uid,
            purpose: "ai_processing",
            granted: normalized.ai_processing,
            consent_version: CURRENT_CONSENT_VERSION,
            granted_at: normalized.ai_processing ? nowIso : null,
            revoked_at: normalized.ai_processing ? null : nowIso,
          },
          {
            user_id: uid,
            purpose: "optional_training",
            granted: normalized.optional_training,
            consent_version: CURRENT_CONSENT_VERSION,
            granted_at: normalized.optional_training ? nowIso : null,
            revoked_at: normalized.optional_training ? null : nowIso,
          },
        ],
        { onConflict: "user_id,purpose" }
      );
      if (cErr) {
        throw new Error(`Failed to save consents: ${cErr.message}`);
      }

      const { error: pErr } = await supabase
        .from("profiles")
        .upsert(
          {
            user_id: uid,
            style_tags: normalized.style_tags,
            onboarding_completed: normalized.age_18_plus && normalized.ai_processing,
          },
          { onConflict: "user_id" }
        );
      if (pErr) {
        throw new Error(`Failed to save profile preferences: ${pErr.message}`);
      }
      if (normalized.age_18_plus && normalized.ai_processing && API_CONFIGURED) {
        // the API sends it at most once per account, so repeat saves are harmless
        void apiClient.sendWelcomeEmail().catch(() => undefined);
      }
      return;
    }
  }

  window.localStorage.setItem("ft_consents", JSON.stringify(normalized));
}

export async function listWardrobeItems(): Promise<{
  mode: AuthProfileContext["mode"];
  items: WardrobeItemView[];
}> {
  const ctx = await getAuthAndProfile();
  if (ctx.mode === "unauthenticated") {
    return { mode: "unauthenticated", items: [] };
  }

  if (ctx.mode === "demo") {
    try {
      const raw = window.localStorage.getItem(DEMO_WARDROBE_STORAGE);
      if (raw) {
        return { mode: "demo", items: JSON.parse(raw) as WardrobeItemView[] };
      }
    } catch {
      // ignore
    }
    return { mode: "demo", items: INITIAL_DEMO_WARDROBE.map(demoItemToView) };
  }

  const supabase = createSupabaseBrowserClient()!;
  const [{ data: rows, error: wErr }, { data: imgRows, error: imgErr }] = await Promise.all([
    supabase
      .from("wardrobe_items")
      .select(
        "id, set_id, slot, family, category, primary_color, pattern, fit, formality, style_tags, occasion_tags, source, field_sources, status"
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("garment_images")
      .select("wardrobe_item_id, kind, storage_bucket, storage_path"),
  ]);

  if (wErr) {
    throw new Error(`Could not load wardrobe: ${wErr.message}`);
  }
  if (imgErr) {
    throw new Error(`Could not load garment images: ${imgErr.message}`);
  }

  const preferredImg = new Map<string, { bucket: string; path: string }>();
  for (const img of imgRows ?? []) {
    if (!img.wardrobe_item_id) continue;
    const prev = preferredImg.get(img.wardrobe_item_id);
    if (!prev || img.kind === "cutout") {
      preferredImg.set(img.wardrobe_item_id, {
        bucket: img.storage_bucket,
        path: img.storage_path,
      });
    }
  }

  const pathsByBucket: Record<string, string[]> = { cutouts: [], originals: [] };
  for (const img of preferredImg.values()) {
    if (pathsByBucket[img.bucket]) {
      pathsByBucket[img.bucket].push(img.path);
    }
  }

  const signedMap = new Map<string, string>();
  for (const bucket of ["cutouts", "originals"] as const) {
    const paths = pathsByBucket[bucket];
    if (paths.length === 0) continue;
    const { data: signedList } = await supabase.storage
      .from(bucket)
      .createSignedUrls(paths, 3600);
    for (const entry of signedList ?? []) {
      if (entry.path && entry.signedUrl) {
        signedMap.set(`${bucket}/${entry.path}`, entry.signedUrl);
      }
    }
  }

  const items: WardrobeItemView[] = (rows ?? []).map((r) => {
    const img = preferredImg.get(r.id);
    const signedUrl = img ? signedMap.get(`${img.bucket}/${img.path}`) ?? null : null;
    const pc =
      r.primary_color && typeof r.primary_color === "object"
        ? (r.primary_color as { name: string; hex: string })
        : { name: "neutral", hex: "#9ca3af" };

    return {
      id: r.id,
      set_id: r.set_id ?? null,
      slot: r.slot as GarmentAttributes["slot"],
      family: r.family as GarmentAttributes["family"],
      category: r.category,
      primary_color: pc,
      pattern: (r.pattern || "solid") as GarmentAttributes["pattern"],
      fit: (r.fit || "unknown") as GarmentAttributes["fit"],
      formality: Number(r.formality ?? 2),
      style_tags: Array.isArray(r.style_tags) ? r.style_tags : [],
      occasion_tags: Array.isArray(r.occasion_tags) ? r.occasion_tags : [],
      source: (r.source === "user" ? "user" : "ai") as "ai" | "user",
      field_sources:
        r.field_sources && typeof r.field_sources === "object"
          ? (r.field_sources as Record<string, string>)
          : {},
      status: (r.status || "ready") as WardrobeItemView["status"],
      cutout_url: signedUrl,
    };
  });

  return { mode: "supabase", items };
}

async function pollJobUntilDone(
  jobId: string,
  onProgress?: (pct: number) => void,
  timeoutMs = 30000
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const job = await apiClient.getJob(jobId);
    onProgress?.(job.progress);
    if (job.status === "succeeded") return;
    if (job.status === "failed" || job.status === "cancelled") {
      throw new ApiError(
        500,
        job.error_message || "Garment analysis failed. Please retry."
      );
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new ApiError(408, "Job timed out waiting for analysis. Please retry.");
}

export async function uploadAndAnalyzeGarments(
  rawFiles: File[],
  onProgress?: (pct: number) => void
): Promise<WardrobeItemView[]> {
  const started = Date.now();
  try {
    const items = await runGarmentUpload(rawFiles, onProgress);
    track("garment_analysis_succeeded", { duration_ms: Date.now() - started, item_count: rawFiles.length });
    return items;
  } catch (err) {
    // a photo we refused before upload is not an analysis failure
    if (!(err instanceof UploadRejected)) {
      track("garment_analysis_failed", { error_code: err instanceof ApiError ? `http_${err.status}` : "client" });
    }
    throw err;
  }
}

async function runGarmentUpload(
  rawFiles: File[],
  onProgress?: (pct: number) => void
): Promise<WardrobeItemView[]> {
  // Check and shrink first, so a bad or huge photo fails here with a clear message
  const files = await prepareUploads(rawFiles);
  const ctx = await getAuthAndProfile();
  if (ctx.mode !== "unauthenticated") {
    track("garment_upload_started", { item_count: files.length, source: "gallery" });
  }
  if (ctx.mode === "unauthenticated") {
    throw new Error("Please sign in on the Profile tab before uploading garments.");
  }

  if (ctx.mode === "demo") {
    const accepted = await apiClient.analyzeGarments({
      image_ids: files.map((f) => f.name),
      idempotency_key: `demo-upload-${Date.now()}`,
    });
    await pollJobUntilDone(accepted.job_id, onProgress);
    const existing = (await listWardrobeItems()).items;
    const added: WardrobeItemView[] = files.map((_, idx) => ({
      id: `demo-uploaded-${Date.now()}-${idx}`,
      slot: "top",
      family: "western",
      category: "shirt",
      primary_color: { name: "white", hex: "#F8F9FA" },
      pattern: "solid",
      fit: "oversized",
      formality: 2,
      style_tags: ["minimalist", "casual"],
      occasion_tags: ["casual", "college"],
      source: "ai",
      field_sources: {},
      status: "ready",
      cutout_url: null,
    }));
    const merged = [...added, ...existing];
    window.localStorage.setItem(DEMO_WARDROBE_STORAGE, JSON.stringify(merged));
    return merged;
  }

  if (!ctx.hasRequiredConsents || !ctx.userId) {
    throw new Error(
      "18+ and photo processing consents are required in Profile before uploading."
    );
  }

  const supabase = createSupabaseBrowserClient()!;
  const uploadedItemIds: string[] = [];
  onProgress?.(10);

  for (let idx = 0; idx < files.length; idx++) {
    const file = files[idx];
    const itemId = makeUuid();
    const storagePath = `${ctx.userId}/${itemId}-${sanitizeFileName(file.name)}`;

    const { error: upErr } = await supabase.storage
      .from("originals")
      .upload(storagePath, file, {
        contentType: file.type || "image/png",
        upsert: false,
      });
    if (upErr) {
      throw new Error(`Storage upload failed: ${upErr.message}`);
    }

    const { error: itemErr } = await supabase.from("wardrobe_items").insert({
      id: itemId,
      user_id: ctx.userId,
      slot: "top",
      family: "universal",
      category: "shirt",
      primary_color: { name: "white", hex: "#F8F9FA" },
      pattern: "solid",
      fit: "unknown",
      formality: 2,
      status: "pending",
    });
    if (itemErr) {
      throw new Error(`Database insert failed: ${itemErr.message}`);
    }

    const { error: imgErr } = await supabase.from("garment_images").insert({
      user_id: ctx.userId,
      wardrobe_item_id: itemId,
      kind: "original",
      storage_bucket: "originals",
      storage_path: storagePath,
      mime_type: file.type || "image/png",
    });
    if (imgErr) {
      throw new Error(`Image record insert failed: ${imgErr.message}`);
    }

    uploadedItemIds.push(itemId);
    onProgress?.(15 + Math.round(((idx + 1) / files.length) * 35));
  }

  const accepted = await apiClient.analyzeGarments({
    image_ids: uploadedItemIds,
    idempotency_key: `garments-${uploadedItemIds.join(",")}`,
  });
  await pollJobUntilDone(accepted.job_id, (p) =>
    onProgress?.(50 + Math.round(p * 0.5))
  );

  const refreshed = await listWardrobeItems();
  return refreshed.items;
}

export async function updateWardrobeItemTags(
  item: WardrobeItemView,
  edits: {
    category: string;
    fit: WardrobeItemView["fit"];
    pattern?: WardrobeItemView["pattern"];
    colorName?: string;
  }
): Promise<WardrobeItemView> {
  const changed: [string, boolean][] = [
    ["category", edits.category !== item.category],
    ["fit", edits.fit !== item.fit],
    ["pattern", Boolean(edits.pattern && edits.pattern !== item.pattern)],
    ["primary_color", Boolean(edits.colorName && edits.colorName.trim().toLowerCase() !== item.primary_color.name)],
  ];
  for (const [field, did] of changed) if (did) track("garment_tag_edited", { field_name: field });
  const catMeta = TAXONOMY.categories.find((c) => c.id === edits.category);
  const nextSlot = (catMeta?.slot ?? item.slot) as GarmentAttributes["slot"];
  const nextFamily = (catMeta?.family ?? item.family) as GarmentAttributes["family"];
  const nextFieldSources: Record<string, string> = {
    ...item.field_sources,
    category: "user",
    slot: "user",
    family: "user",
    fit: "user",
    ...(edits.pattern ? { pattern: "user" } : {}),
    ...(edits.colorName ? { primary_color: "user" } : {}),
  };
  const nextColor = edits.colorName
    ? { ...item.primary_color, name: edits.colorName.trim().toLowerCase() || item.primary_color.name }
    : item.primary_color;

  const updated: WardrobeItemView = {
    ...item,
    category: edits.category,
    slot: nextSlot,
    family: nextFamily,
    fit: edits.fit,
    pattern: edits.pattern ?? item.pattern,
    primary_color: nextColor,
    source: "user",
    field_sources: nextFieldSources,
  };

  const ctx = await getAuthAndProfile();
  if (ctx.mode === "demo") {
    const current = (await listWardrobeItems()).items;
    const nextList = current.map((x) => (x.id === item.id ? updated : x));
    window.localStorage.setItem(DEMO_WARDROBE_STORAGE, JSON.stringify(nextList));
    return updated;
  }

  if (ctx.mode === "supabase") {
    const supabase = createSupabaseBrowserClient()!;
    const { error } = await supabase
      .from("wardrobe_items")
      .update({
        category: updated.category,
        slot: updated.slot,
        family: updated.family,
        fit: updated.fit,
        pattern: updated.pattern,
        primary_color: updated.primary_color,
        source: "user",
        field_sources: updated.field_sources,
      })
      .eq("id", item.id);
    if (error) {
      throw new Error(`Could not save tag edits: ${error.message}`);
    }
  }
  return updated;
}

/**
 * Deletes demo data kept in this browser. An empty list (not a removed key) is written so the
 * sample wardrobe doesn't come back on the next load.
 */
export function clearDemoData(scope: "photos" | "account"): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DEMO_WARDROBE_STORAGE, "[]");
  if (scope === "account") {
    window.localStorage.setItem(DEMO_OUTFITS_STORAGE, "[]");
    window.localStorage.removeItem("ft_plans_v1"); // outfit calendar (lib/plans.ts)
  }
}

export async function deleteWardrobeItem(itemId: string): Promise<void> {
  const ctx = await getAuthAndProfile();
  if (ctx.mode === "demo") {
    const current = (await listWardrobeItems()).items;
    window.localStorage.setItem(
      DEMO_WARDROBE_STORAGE,
      JSON.stringify(current.filter((x) => x.id !== itemId))
    );
    return;
  }

  if (ctx.mode === "supabase") {
    const supabase = createSupabaseBrowserClient()!;
    const { data: imgs } = await supabase
      .from("garment_images")
      .select("storage_bucket, storage_path")
      .eq("wardrobe_item_id", itemId);

    for (const bucket of ["originals", "cutouts"] as const) {
      const paths = (imgs ?? [])
        .filter((i) => i.storage_bucket === bucket)
        .map((i) => i.storage_path);
      if (paths.length > 0) {
        await supabase.storage.from(bucket).remove(paths);
      }
    }

    const { error } = await supabase.from("wardrobe_items").delete().eq("id", itemId);
    if (error) {
      throw new Error(`Could not delete item: ${error.message}`);
    }
  }
}

export async function listOutfits(): Promise<SavedOutfitView[]> {
  const ctx = await getAuthAndProfile();
  if (ctx.mode === "unauthenticated") return [];
  if (ctx.mode === "demo") {
    try {
      const raw = window.localStorage.getItem(DEMO_OUTFITS_STORAGE);
      return raw ? (JSON.parse(raw) as SavedOutfitView[]) : [];
    } catch {
      return [];
    }
  }

  const supabase = createSupabaseBrowserClient()!;
  const [{ data: outfitRows, error: oErr }, { data: itemRows, error: oiErr }] = await Promise.all([
    supabase
      .from("outfits")
      .select("id, name, occasion, score_label, explanation, source, created_at")
      .order("created_at", { ascending: false }),
    supabase.from("outfit_items").select("outfit_id, wardrobe_item_id"),
  ]);

  if (oErr) throw new Error(`Could not load outfits: ${oErr.message}`);
  if (oiErr) throw new Error(`Could not load outfit items: ${oiErr.message}`);

  const itemsByOutfit = new Map<string, string[]>();
  for (const row of itemRows ?? []) {
    const arr = itemsByOutfit.get(row.outfit_id) ?? [];
    arr.push(row.wardrobe_item_id);
    itemsByOutfit.set(row.outfit_id, arr);
  }

  return (outfitRows ?? []).map((o) => ({
    id: o.id,
    name: o.name,
    occasion: o.occasion || "casual",
    score_label: o.score_label || "Works well",
    explanation: o.explanation,
    source: (o.source || "manual") as SavedOutfitView["source"],
    item_ids: itemsByOutfit.get(o.id) ?? [],
    created_at: o.created_at,
  }));
}

export async function saveOutfit(params: {
  name: string;
  occasion: string;
  items: Array<{ id: string; slot: GarmentAttributes["slot"] }>;
  score: OutfitScoreResponse;
  source?: "manual" | "recreate" | "stylist";
}): Promise<SavedOutfitView> {
  const ctx = await getAuthAndProfile();
  track("outfit_saved", {
    item_count: params.items.length,
    score_label: params.score.qualitative_label,
    source: params.source ?? "manual",
  });
  const outfitId = makeUuid();
  const nowIso = new Date().toISOString();
  const saved: SavedOutfitView = {
    id: outfitId,
    name: params.name,
    occasion: params.occasion,
    score_label: params.score.qualitative_label,
    explanation: params.score.explanation ?? null,
    source: params.source ?? "manual",
    item_ids: params.items.map((i) => i.id),
    created_at: nowIso,
  };

  if (ctx.mode === "demo") {
    const existing = await listOutfits();
    window.localStorage.setItem(DEMO_OUTFITS_STORAGE, JSON.stringify([saved, ...existing]));
    return saved;
  }

  if (ctx.mode !== "supabase" || !ctx.userId) {
    throw new Error("Sign in and accept required consents before saving outfits.");
  }

  const supabase = createSupabaseBrowserClient()!;
  const { error: oErr } = await supabase.from("outfits").insert({
    id: outfitId,
    user_id: ctx.userId,
    name: params.name,
    occasion: params.occasion,
    score_total: params.score.total_score,
    score_label: params.score.qualitative_label,
    score_breakdown: { dimensions: params.score.dimensions, fired_rules: params.score.fired_rules },
    personal_adjustment: params.score.personal_adjustment,
    explanation: params.score.explanation ?? null,
    source: params.source ?? "manual",
  });
  if (oErr) throw new Error(`Could not save outfit: ${oErr.message}`);

  if (params.items.length > 0) {
    const { error: oiErr } = await supabase.from("outfit_items").insert(
      params.items.map((item) => ({
        user_id: ctx.userId!,
        outfit_id: outfitId,
        wardrobe_item_id: item.id,
        slot: item.slot,
      }))
    );
    if (oiErr) throw new Error(`Could not save outfit pieces: ${oiErr.message}`);
  }

  return saved;
}

export async function uploadInspirationImage(
  rawFile: File,
  sourceHint: "pinterest" | "instagram" | "tiktok" | "other"
): Promise<string> {
  const file = await prepareUpload(rawFile);
  track("inspiration_uploaded", { source_hint: sourceHint === "tiktok" ? "other" : sourceHint });
  const ctx = await getAuthAndProfile();
  if (ctx.mode !== "supabase" || !ctx.userId) {
    return file.name;
  }
  const supabase = createSupabaseBrowserClient()!;
  const inspId = makeUuid();
  const storagePath = `${ctx.userId}/${inspId}-${sanitizeFileName(file.name)}`;
  const { error: upErr } = await supabase.storage
    .from("inspirations")
    .upload(storagePath, file, {
      contentType: file.type || "image/png",
      upsert: false,
    });
  if (upErr) {
    throw new Error(`Inspiration upload failed: ${upErr.message}`);
  }
  const { error: rowErr } = await supabase.from("inspiration_uploads").insert({
    id: inspId,
    user_id: ctx.userId,
    storage_bucket: "inspirations",
    storage_path: storagePath,
    source_hint: sourceHint,
    status: "pending",
  });
  if (rowErr) {
    throw new Error(`Inspiration record failed: ${rowErr.message}`);
  }
  return inspId;
}
