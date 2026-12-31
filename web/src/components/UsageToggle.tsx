"use client";

import { useEffect, useState } from "react";
import { analyticsAvailable, analyticsEnabled, setAnalyticsEnabled } from "@/lib/analytics";

/** Profile switch for anonymous usage stats. Hidden when analytics isn't set up on this build. */
export function UsageToggle() {
  const [state, setState] = useState<{ available: boolean; gpc: boolean; on: boolean } | null>(null);

  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    setState({
      available: analyticsAvailable(),
      gpc: nav.globalPrivacyControl === true || nav.doNotTrack === "1",
      on: analyticsEnabled(),
    });
  }, []);

  if (!state || (!state.available && !state.gpc)) return null;

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4">
      <label className="flex items-start justify-between gap-3">
        <span>
          <span className="block text-sm font-bold text-zinc-950">Share anonymous usage</span>
          <span className="mt-0.5 block text-xs text-zinc-600">
            {state.gpc
              ? "Off, because your browser asks sites not to track you."
              : "Counts like “an outfit was saved” help us fix what’s confusing. Never your photos, prompts, name or email."}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="mt-1 h-5 w-5 shrink-0 accent-zinc-950"
          disabled={state.gpc}
          checked={state.on}
          onChange={(e) => {
            setAnalyticsEnabled(e.target.checked);
            setState({ ...state, on: e.target.checked });
          }}
        />
      </label>
    </section>
  );
}
