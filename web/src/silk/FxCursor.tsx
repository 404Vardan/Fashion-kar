"use client";

import { useEffect, useRef } from "react";

/**
 * Landing-page cursor: a dot, a lagging ring that grows over links (with a label from
 * data-cursor), and a gold thread that trails behind the pointer like a needle's thread.
 * Magnetic: elements with .ft-magnetic lean toward the pointer. Off on touch and reduced motion.
 */
export function FxCursor() {
  const ring = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const N = 28;
    const pts = Array.from({ length: N }, () => ({ x: innerWidth / 2, y: innerHeight / 2, px: innerWidth / 2, py: innerHeight / 2 }));
    let mx = innerWidth / 2, my = innerHeight / 2, rx = mx, ry = my, scale = 1, targetScale = 1;
    let raf = 0, idle = 0;
    let magnet: HTMLElement | null = null;
    document.documentElement.classList.add("ft-has-cursor");

    const size = () => {
      const d = Math.min(devicePixelRatio || 1, 2);
      cv.width = innerWidth * d; cv.height = innerHeight * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };
    size();

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX; my = e.clientY; idle = 0;
      document.documentElement.classList.add("ft-cursor-on");
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("a, button, [data-cursor]");
      targetScale = el ? 2.6 : 1;
      if (label.current) label.current.textContent = el?.dataset.cursor ?? "";
      ring.current?.classList.toggle("is-hover", Boolean(el));
      const m = (e.target as HTMLElement | null)?.closest<HTMLElement>(".ft-magnetic");
      if (magnet && magnet !== m) magnet.style.transform = "";
      magnet = m ?? null;
      if (m) {
        const r = m.getBoundingClientRect();
        m.style.transform = `translate(${(mx - (r.left + r.width / 2)) * 0.28}px, ${(my - (r.top + r.height / 2)) * 0.35}px)`;
      }
    };
    const onLeave = () => { if (magnet) magnet.style.transform = ""; magnet = null; };
    const onDown = () => ring.current?.classList.add("is-down");
    const onUp = () => ring.current?.classList.remove("is-down");

    const loop = () => {
      raf = requestAnimationFrame(loop);
      idle++;
      rx += (mx - rx) * 0.16; ry += (my - ry) * 0.16;
      scale += (targetScale - scale) * 0.18;
      if (ring.current) ring.current.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%) scale(${scale})`;
      if (dot.current) dot.current.style.transform = `translate3d(${mx}px, ${my}px, 0) translate(-50%, -50%)`;
      // Verlet rope: the head follows the pointer, the rest hangs and sways
      pts[0].x = mx; pts[0].y = my;
      for (let i = 1; i < N; i++) {
        const p = pts[i];
        const vx = (p.x - p.px) * 0.9, vy = (p.y - p.py) * 0.9;
        p.px = p.x; p.py = p.y;
        p.x += vx; p.y += vy + 0.35;
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < N; i++) {
          const a = pts[i - 1], b = pts[i];
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const diff = (d - 7) / d;
          if (i > 1) { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; }
          b.x -= dx * diff * (i > 1 ? 0.5 : 1); b.y -= dy * diff * (i > 1 ? 0.5 : 1);
        }
      }
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      const fade = Math.max(0, 1 - idle / 90);
      if (fade > 0) {
        ctx.lineCap = "round";
        for (let i = 1; i < N; i++) {
          const k = 1 - i / N;
          ctx.strokeStyle = `rgba(245, 165, 36, ${0.85 * k * fade})`;
          ctx.lineWidth = 2.2 * k + 0.4;
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
      }
    };
    raf = requestAnimationFrame(loop);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove("ft-has-cursor", "ft-cursor-on");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", size);
    };
  }, []);

  return (
    <div aria-hidden="true" className="ft-cursor">
      <canvas ref={canvas} className="ft-cursor-thread" />
      <div ref={ring} className="ft-cursor-ring"><span ref={label} /></div>
      <div ref={dot} className="ft-cursor-dot" />
    </div>
  );
}
