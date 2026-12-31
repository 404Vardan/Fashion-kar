"use client";

import { useEffect } from "react";
import { startAnalytics } from "@/lib/analytics";

/** Starts privacy-limited analytics after the page is interactive (no-op without a key). */
export function AnalyticsStart() {
  useEffect(() => {
    const id = window.setTimeout(startAnalytics, 1500);
    return () => window.clearTimeout(id);
  }, []);
  return null;
}
