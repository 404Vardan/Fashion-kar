"use client";

import { useEffect } from "react";
import { tapRing } from "@/lib/fx";

function isDark(el: Element): boolean {
  const m = getComputedStyle(el).backgroundColor.match(/\d+(\.\d+)?/g);
  if (!m || (m[3] !== undefined && Number(m[3]) === 0)) return false;
  const [r, g, b] = m.map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}

/**
 * One delegated listener for the whole app shell: tapping any button or link drops a stitch
 * ring at the finger. Renders nothing.
 */
export function FxLayer() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = (e.target as Element | null)?.closest(
        "button:not(:disabled), a[href], [role='button']"
      );
      if (!target) return;
      tapRing(e.clientX, e.clientY, isDark(target));
    };
    document.addEventListener("pointerdown", onDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);
  return null;
}
