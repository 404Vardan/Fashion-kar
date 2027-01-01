import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { components, paths } from "./schema";

export type GarmentAttributes = components["schemas"]["GarmentAttributes"];
export type OutfitScoreResponse = components["schemas"]["OutfitScoreResponse"];
export type InspirationResultResponse =
  components["schemas"]["InspirationResultResponse"];
export type JobStatusResponse = components["schemas"]["JobStatusResponse"];
export type StylistSuggestResponse =
  components["schemas"]["StylistSuggestResponse"];
export type JobAcceptedResponse = components["schemas"]["JobAcceptedResponse"];

type GarmentAnalyzeBody =
  paths["/v1/garments/analyze"]["post"]["requestBody"]["content"]["application/json"];
type InspirationCreateBody =
  paths["/v1/inspirations"]["post"]["requestBody"]["content"]["application/json"];
type OutfitScoreBody =
  paths["/v1/outfits/score"]["post"]["requestBody"]["content"]["application/json"];
type StylistSuggestBody =
  paths["/v1/stylist/suggest"]["post"]["requestBody"]["content"]["application/json"];
type DeleteDataBody =
  paths["/v1/me/delete-data"]["post"]["requestBody"]["content"]["application/json"];

/**
 * On Vercel the API is deployed in the same project (vercel.json services) and served from
 * this site's own /api path, so the browser calls it same-origin. Vercel sets
 * NEXT_PUBLIC_VERCEL_ENV on every deployment. Elsewhere, NEXT_PUBLIC_API_BASE_URL points at
 * the API, falling back to the local dev server.
 */
const ON_VERCEL = Boolean(process.env.NEXT_PUBLIC_VERCEL_ENV);

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || (ON_VERCEL ? "/api" : "http://localhost:8000");

/**
 * False on a deployed build with no API to call (not on Vercel and no NEXT_PUBLIC_API_BASE_URL).
 * Screens use it to explain that AI features aren't connected yet instead of firing requests at
 * localhost from a visitor's browser.
 */
export const API_CONFIGURED =
  Boolean(process.env.NEXT_PUBLIC_API_BASE_URL) || ON_VERCEL || process.env.NODE_ENV !== "production";

export const API_NOT_CONNECTED_MESSAGE =
  "The AI service isn't connected on this preview yet. Your wardrobe and outfits still work.";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 25000
): Promise<T> {
  if (!API_CONFIGURED) {
    throw new ApiError(503, API_NOT_CONNECTED_MESSAGE);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let authHeader: Record<string, string> = { "x-demo-user-id": "demo-user" };
    if (typeof window !== "undefined") {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.access_token) {
          authHeader = { Authorization: `Bearer ${data.session.access_token}` };
        }
      }
    }

    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...authHeader,
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        const d = body?.detail;
        if (typeof d === "string") detail = d;
        // FastAPI validation errors are a list of {loc, msg}; show the first one readably
        else if (Array.isArray(d) && d[0]?.msg) detail = String(d[0].msg).replace(/^Value error, /, "");
        else if (d && typeof d === "object" && typeof d.message === "string") detail = d.message;
      } catch {
        // ignore JSON parse error
      }
      const ref = res.headers.get("x-request-id");
      if (res.status >= 500 && ref) detail = `${detail} (ref ${ref.slice(0, 8)})`;
      if (res.status === 429) {
        // which feature hit its daily cap: the first path part after /v1 (e.g. "tryon")
        const feature = path.replace(/^\/v1\//, "").split(/[/?]/)[0] || "unknown";
        void import("@/lib/analytics").then(({ track }) => track("quota_limit_reached", { feature }));
      }
      throw new ApiError(res.status, detail);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === "AbortError") {
      throw new ApiError(408, "Request timed out. Please retry.");
    }
    throw new ApiError(
      0,
      "Unable to reach Fashion Twin API. Check your connection or local server."
    );
  } finally {
    clearTimeout(timer);
  }
}

export interface TryOnBody {
  person_image_b64: string;
  garments: { image_b64?: string; description?: string }[];
  consent: boolean;
}

export interface TryOnResponse {
  image_b64: string;
  mime_type: string;
  model: string;
  demo: boolean;
}

export const apiClient = {
  health: () =>
    apiFetch<
      paths["/v1/health"]["get"]["responses"]["200"]["content"]["application/json"]
    >("/v1/health"),

  analyzeGarments: (body: GarmentAnalyzeBody) =>
    apiFetch<JobAcceptedResponse>("/v1/garments/analyze", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  createInspiration: (body: InspirationCreateBody) =>
    apiFetch<JobAcceptedResponse>("/v1/inspirations", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getInspirationResult: (inspirationId: string) =>
    apiFetch<InspirationResultResponse>(
      `/v1/inspirations/${encodeURIComponent(inspirationId)}/result`
    ),

  scoreOutfit: (body: OutfitScoreBody) =>
    apiFetch<OutfitScoreResponse>("/v1/outfits/score", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  suggestStylist: (body: StylistSuggestBody) =>
    apiFetch<StylistSuggestResponse>("/v1/stylist/suggest", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getJob: (jobId: string) =>
    apiFetch<JobStatusResponse>(`/v1/jobs/${encodeURIComponent(jobId)}`),

  // Image generation can take a while: allow up to 2 minutes
  tryOn: (body: TryOnBody) =>
    apiFetch<TryOnResponse>("/v1/tryon", { method: "POST", body: JSON.stringify(body) }, 120000),

  deleteData: (body: DeleteDataBody) =>
    apiFetch<JobAcceptedResponse>("/v1/me/delete-data", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  adminOverview: (days: number) => apiFetch<AdminOverview>(`/v1/admin/overview?days=${days}`),

  billingMe: () => apiFetch<BillingStatus>("/v1/billing/me"),

  emailPrefs: () => apiFetch<EmailPrefs>("/v1/me/email-preferences"),
  setEmailPrefs: (body: Partial<Pick<EmailPrefs, "closet_ready" | "weekly_outfit">>) =>
    apiFetch<EmailPrefs>("/v1/me/email-preferences", { method: "PUT", body: JSON.stringify(body) }),
  sendWelcomeEmail: () => apiFetch<{ queued: boolean }>("/v1/me/welcome-email", { method: "POST" }),
  unsubscribe: (token: string) =>
    apiFetch<{ unsubscribed: string }>("/v1/email/unsubscribe", { method: "POST", body: JSON.stringify({ token }) }),
  billingSubscribe: () =>
    apiFetch<{ subscription_id: string; key_id: string; price_inr: number }>("/v1/billing/subscribe", { method: "POST" }),
  billingVerify: (body: RazorpaySubscriptionResult) =>
    apiFetch<{ plan: "pro"; status: string }>("/v1/billing/verify", { method: "POST", body: JSON.stringify(body) }),
  billingCancel: () =>
    apiFetch<{ plan: "pro"; cancel_at_cycle_end: boolean; current_end: string | null }>("/v1/billing/cancel", {
      method: "POST",
    }),
};

export interface EmailPrefs {
  closet_ready: boolean;
  weekly_outfit: boolean;
  /** false until Resend is set up on the API */
  available: boolean;
}

export interface BillingStatus {
  plan: "free" | "pro";
  status: string | null;
  current_end: string | null;
  cancel_at_cycle_end: boolean;
  price_inr: number;
  /** false until Razorpay keys are set on the API */
  available: boolean;
  limits: Record<"garment_analyze" | "inspiration_recreate" | "stylist_suggest" | "tryon", number>;
}

/** What Razorpay Checkout returns after a successful subscription payment. */
export interface RazorpaySubscriptionResult {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
}

/** Operator dashboard numbers (GET /v1/admin/overview): aggregates only. */
export interface AdminOverview {
  generated_at: string;
  totals: {
    users: number;
    consented_users: number;
    garments: number;
    outfits: number;
    inspirations: number;
    active_7d: number;
    users_with_5_garments: number;
  };
  daily: {
    day: string;
    signups: number;
    active_users: number;
    garments: number;
    outfits: number;
    inspirations: number;
    ai_spend_usd: number;
  }[];
  jobs: {
    last_24h: Partial<Record<"queued" | "running" | "succeeded" | "failed" | "cancelled", number>>;
    waiting: number;
    oldest_waiting_seconds: number;
    recent_failures: { type: string; error_code: string; at: string }[];
  };
  ai: { today_usd: number; month_usd: number; month_by_feature: Record<string, number>; month_failed_calls: number };
  caps: { daily_usd: number; monthly_usd: number };
}
