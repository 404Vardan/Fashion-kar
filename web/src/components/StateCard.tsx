"use client";

import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

export function OfflineBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2 bg-amber-100 px-4 py-2 text-xs font-medium text-amber-950"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>You are offline. Cached wardrobe views remain available.</span>
    </div>
  );
}

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="fx-weave h-20 w-full rounded-2xl"
        />
      ))}
    </div>
  );
}

export function ErrorBanner({
  message,
  isQuota = false,
  isPaused = false,
  onRetry,
  title,
}: {
  message: string;
  isQuota?: boolean;
  isPaused?: boolean;
  onRetry?: () => void;
  /** Overrides the heading, e.g. for a photo we can't use (where Retry wouldn't help) */
  title?: string;
}) {
  return (
    <div
      role="alert"
      className={`rounded-2xl border p-4 text-sm ${
        isQuota || isPaused
          ? "border-amber-300 bg-amber-50 text-amber-950"
          : "border-rose-200 bg-rose-50 text-rose-950"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="flex-1">
          <p className="font-semibold">
            {title ??
              (isPaused
              ? "Temporarily paused — please try again later"
              : isQuota
                ? "Daily limit reached"
                : "Something went wrong")}
          </p>
          <p className="mt-0.5 text-xs opacity-90">{message}</p>
        </div>
      </div>
      {onRetry && !isQuota && !isPaused && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}
