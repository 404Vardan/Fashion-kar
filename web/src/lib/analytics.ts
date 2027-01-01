/**
 * Product analytics, limited to the allowlist in docs/events.md.
 *
 * - Off unless NEXT_PUBLIC_POSTHOG_KEY is set; posthog-js is loaded on first use, never with the
 *   app shell.
 * - Off when the browser sends Global Privacy Control or Do Not Track, or the user turns it off in
 *   Profile.
 * - No autocapture, no session recording, no surveys, no cookies; the anonymous id lives in
 *   sessionStorage (this tab only, gone when it closes), and URLs are sent without their query string.
 * - Every event and property is checked against the allowlist before it leaves the browser:
 *   anything else is dropped, so a photo, prompt or email can't slip into an event by mistake.
 */

type Props = Record<string, string | number | boolean>;

/** Event name -> allowed properties (docs/events.md). */
export const EVENTS = {
  onboarding_completed: ["style_count"],
  garment_upload_started: ["item_count", "source"],
  garment_analysis_succeeded: ["duration_ms", "family", "slot", "item_count"],
  garment_analysis_failed: ["error_code"],
  garment_tag_edited: ["field_name"],
  outfit_saved: ["item_count", "score_label", "source"],
  inspiration_uploaded: ["source_hint"],
  recreate_completed: ["duration_ms", "detected_count", "exact_or_close_count", "missing_count"],
  recreate_option_saved: ["option"],
  stylist_prompt_sent: ["prompt_length_bucket", "returned_outfits"],
  quota_limit_reached: ["feature"],
  data_deletion_requested: ["scope"],
  tryon_completed: ["duration_ms", "garment_count"],
  look_view_changed: ["view"],
  outfit_planned: ["source", "item_count"],
  outfit_marked_worn: [],
  pro_checkout_opened: ["from"],
  pro_upgraded: [],
  pro_cancelled: [],
  $pageview: [],
  // links this tab's anonymous id to the signed-in account (UUID only)
  $identify: [],
} as const satisfies Record<string, readonly string[]>;

export type EventName = keyof typeof EVENTS;

// Set on every event; describe the app, never the person
const GLOBAL_PROPS = ["demo"];
// What posthog-js adds itself and we keep (device class and page path, nothing identifying)
const SDK_PROPS = /^(token|distinct_id)$|^\$(anon_distinct_id|current_url|pathname|host|browser|browser_version|os|device_type|screen_width|screen_height|viewport_width|viewport_height|lib|lib_version|insert_id|time|session_id|window_id|pageview_id|device_id|user_id|process_person_profile|is_identified|referring_domain)$/;

const OPT_OUT_KEY = "ft_analytics_off";
const IDENTIFIED_KEY = "ft_analytics_identified";
const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";

type PostHog = typeof import("posthog-js").default;
let client: Promise<PostHog | null> | null = null;
let demo = false;

function browserSaysNo(): boolean {
  if (typeof navigator === "undefined") return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1";
}

export function analyticsAvailable(): boolean {
  return Boolean(KEY) && !browserSaysNo();
}

export function analyticsEnabled(): boolean {
  if (!analyticsAvailable()) return false;
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) !== "1";
  } catch {
    return true;
  }
}

export function setAnalyticsEnabled(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(OPT_OUT_KEY);
    else window.localStorage.setItem(OPT_OUT_KEY, "1");
  } catch {
    // storage blocked: the choice lasts for this page only
  }
  void client?.then((ph) => (on ? ph?.opt_in_capturing() : ph?.opt_out_capturing()));
  if (on) void load();
}

/** Keep only allowlisted events and properties; strip query strings and hashes from URLs. */
export function scrub(event: string, properties: Record<string, unknown>): Record<string, unknown> | null {
  if (!(event in EVENTS)) return null;
  const allowed = new Set<string>([...EVENTS[event as EventName], ...GLOBAL_PROPS]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(properties)) {
    if (allowed.has(k) || SDK_PROPS.test(k)) out[k] = v;
  }
  if (typeof out.$current_url === "string") {
    try {
      const u = new URL(out.$current_url);
      out.$current_url = u.origin + u.pathname;
    } catch {
      delete out.$current_url;
    }
  }
  return out;
}

function load(): Promise<PostHog | null> {
  if (!analyticsEnabled()) return Promise.resolve(null);
  client ??= import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.init(KEY!, {
        api_host: HOST,
        defaults: "2026-08-30",
        persistence: "sessionStorage", // one id per tab, gone when the tab closes
        autocapture: false,
        capture_pageview: "history_change",
        capture_pageleave: false,
        capture_heatmaps: false,
        rageclick: false,
        disable_session_recording: true,
        capture_exceptions: false, // error reports can carry text from the page
        disable_surveys: true,
        disable_conversations: true,
        disable_product_tours: true,
        save_campaign_params: false,
        save_referrer: false,
        mask_all_text: true,
        mask_all_element_attributes: true,
        mask_personal_data_properties: true,
        person_profiles: "identified_only",
        // end-to-end tests only: headless browsers are otherwise filtered out as bots
        opt_out_useragent_filter: process.env.NEXT_PUBLIC_POSTHOG_E2E === "1",
        before_send: (cap) => {
          if (!cap) return null;
          const props = scrub(cap.event, cap.properties ?? {});
          if (!props) return null;
          cap.properties = props as typeof cap.properties;
          delete (cap as { $set?: unknown }).$set;
          delete (cap as { $set_once?: unknown }).$set_once;
          return cap;
        },
      });
      posthog.register({ demo });
      return posthog;
    })
    .catch(() => null);
  return client;
}

/** Start analytics (records page views from here on). Safe to call more than once. */
export function startAnalytics(): void {
  if (typeof window === "undefined") return;
  void load();
}

export function track<E extends EventName>(event: E, props: Partial<Record<(typeof EVENTS)[E][number], string | number | boolean>> = {}): void {
  if (typeof window === "undefined" || !analyticsEnabled()) return;
  void load().then((ph) => ph?.capture(event, props as Props));
}

/** Link events to the signed-in account by its internal UUID only (never email or name). */
export function identify(userId: string | null, isDemo = false): void {
  demo = isDemo;
  if (typeof window === "undefined" || !analyticsEnabled()) return;
  void load().then((ph) => {
    if (!ph) return;
    ph.register({ demo });
    if (userId) {
      ph.identify(userId);
      sessionStorage.setItem(IDENTIFIED_KEY, "1");
    } else if (sessionStorage.getItem(IDENTIFIED_KEY)) {
      // signed out in this tab: start a fresh anonymous id so the next person isn't merged in
      ph.reset();
      sessionStorage.removeItem(IDENTIFIED_KEY);
    }
  });
}

export function promptLengthBucket(text: string): "short" | "medium" | "long" {
  const n = text.trim().length;
  return n < 40 ? "short" : n < 160 ? "medium" : "long";
}

export function sourceHint(fileName: string): "pinterest" | "instagram" | "other" {
  const f = fileName.toLowerCase();
  return f.includes("pin") ? "pinterest" : f.includes("insta") || f.includes("ig_") ? "instagram" : "other";
}
