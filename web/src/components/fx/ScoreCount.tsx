"use client";

import { useEffect, useRef } from "react";
import { countUp } from "@/lib/fx";

/** A score that counts up from 0 when it appears or changes. */
export function ScoreCount({ value, suffix = "/100" }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    countUp(ref.current, value, suffix);
  }, [value, suffix]);
  return (
    <span ref={ref} className="tabular-nums">
      {Math.round(value)}
      {suffix}
    </span>
  );
}
