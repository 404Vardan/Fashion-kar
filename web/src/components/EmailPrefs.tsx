"use client";

import { useEffect, useState } from "react";
import { API_CONFIGURED, apiClient, type EmailPrefs as Prefs } from "@/lib/api/client";

const OPTIONS: { key: "closet_ready" | "weekly_outfit"; title: string; note: string }[] = [
  { key: "closet_ready", title: "Closet ready", note: "When three or more photos finish tagging in the background." },
  { key: "weekly_outfit", title: "Weekly outfit idea", note: "One look from your own closet, once a week." },
];

/** Profile switches for the optional emails. Hidden until email is set up on the API. */
export function EmailPrefs() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!API_CONFIGURED) return;
    apiClient.emailPrefs().then(setPrefs).catch(() => setPrefs(null));
  }, []);

  if (!prefs?.available) return null;

  return (
    <section aria-label="Emails" className="rounded-2xl border border-zinc-200 bg-white p-4">
      <h2 className="text-sm font-bold text-zinc-950">Emails</h2>
      <p className="mt-0.5 text-xs text-zinc-600">Account and billing emails always come; these are up to you.</p>
      <div className="mt-3 space-y-3">
        {OPTIONS.map((o) => (
          <label key={o.key} className="flex items-start justify-between gap-3">
            <span>
              <span className="block text-xs font-semibold text-zinc-900">{o.title}</span>
              <span className="block text-[11px] text-zinc-500">{o.note}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="mt-0.5 h-5 w-5 shrink-0 accent-zinc-950"
              checked={prefs[o.key]}
              onChange={async (e) => {
                const on = e.target.checked;
                const before = prefs;
                setPrefs({ ...prefs, [o.key]: on });
                setError(null);
                try {
                  setPrefs(await apiClient.setEmailPrefs({ [o.key]: on }));
                } catch {
                  setPrefs(before);
                  setError("Couldn't save that. Please try again.");
                }
              }}
            />
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    </section>
  );
}
