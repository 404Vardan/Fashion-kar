"use client";

import { useEffect } from "react";

/**
 * Small page-wide effects for the silk landing page:
 * - `.ft-spot` cards get a light that follows the cursor and tilt toward it;
 * - `.ft-stitch` lines sew themselves in when they scroll into view.
 */
export function FxSpot() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let active: HTMLElement | null = null;
    let raf = 0;
    let last: PointerEvent | null = null;

    const reset = (el: HTMLElement) => {
      el.style.setProperty("--tx", "0deg");
      el.style.setProperty("--ty", "0deg");
      el.classList.remove("is-lit");
    };

    const apply = () => {
      raf = 0;
      const e = last;
      if (!e) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".ft-spot") ?? null;
      if (active && active !== el) reset(active);
      active = el;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      el.style.setProperty("--mx", `${x}px`);
      el.style.setProperty("--my", `${y}px`);
      el.classList.add("is-lit");
      if (!reduced) {
        el.style.setProperty("--tx", `${((y / r.height) - 0.5) * -7}deg`);
        el.style.setProperty("--ty", `${((x / r.width) - 0.5) * 9}deg`);
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      last = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      if (active) reset(active);
      active = null;
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          // The stitch starts fully clipped (0% visible), so we watch the heading above it
          const stitch = en.target.nextElementSibling;
          if (stitch?.classList.contains("ft-stitch")) stitch.classList.add("is-seen");
          io.unobserve(en.target);
        }
      },
      { threshold: 0.5 }
    );
    document.querySelectorAll(".ft-stitch").forEach((el) => {
      if (el.previousElementSibling) io.observe(el.previousElementSibling);
    });

    return () => {
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return null;
}
