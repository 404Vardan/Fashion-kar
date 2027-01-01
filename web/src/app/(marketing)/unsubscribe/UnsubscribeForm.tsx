"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";

const NAMES: Record<string, string> = {
  closet_ready: "“Closet ready” emails",
  weekly_outfit: "the weekly outfit idea",
};

/**
 * Needs a click: link scanners in mail apps open every link, and they must not unsubscribe people.
 * Mail apps' own one-click unsubscribe goes straight to the API instead.
 */
export function UnsubscribeForm() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [what, setWhat] = useState<string>("");

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token"));
  }, []);

  if (token === null) return null;
  if (!token) {
    return <p className="text-[15px] text-(--thread)">This link is missing its code. Use the link from the email, or turn emails off in your profile.</p>;
  }
  if (state === "done") {
    return (
      <div className="space-y-3 text-[15px]">
        <p>Done. You won&rsquo;t get {NAMES[what] ?? "these emails"} any more.</p>
        <p className="text-(--thread)">
          Account and billing emails still come. You can change this any time in{" "}
          <Link href="/profile" className="underline">
            your profile
          </Link>
          .
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-[15px] text-(--thread)">Stop getting this kind of email from Fashion Twin?</p>
      <button
        type="button"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            setWhat((await apiClient.unsubscribe(token)).unsubscribed);
            setState("done");
          } catch {
            setState("error");
          }
        }}
        className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-(--zari) px-6 font-semibold text-(--sindoor-night) hover:bg-(--zari-hi) disabled:opacity-60"
      >
        {state === "busy" ? "Unsubscribing…" : "Unsubscribe"}
      </button>
      {state === "error" && (
        <p role="alert" className="text-sm text-(--silk)">
          That link didn&rsquo;t work. It may be from an old email; you can turn emails off in{" "}
          <Link href="/profile" className="underline">
            your profile
          </Link>{" "}
          instead.
        </p>
      )}
    </div>
  );
}
