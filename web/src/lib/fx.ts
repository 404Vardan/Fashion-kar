/**
 * Small interaction effects for the app screens.
 *
 * Everything here uses the Web Animations API on a handful of short-lived DOM nodes: no WebGL,
 * no animation library, nothing kept in memory once an effect ends. Every effect turns into a
 * no-op for people who ask the OS for reduced motion.
 */

const PALETTE = ["#E8317A", "#0F7C83", "#F5A524", "#F6ECDD", "#7A1F4B"];
const SHAPES = ["sequin", "petal", "thread"] as const;
const MAX_LIVE_PARTICLES = 48; // hard cap so rapid taps can never pile up nodes

let liveParticles = 0;

export function prefersReducedMotion(): boolean {
  return (
    typeof window === "undefined" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function centreOf(origin?: Element | null): { x: number; y: number } {
  if (origin) {
    const r = origin.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/**
 * Sequins, petals and loose threads bursting from an element: for saves and other wins.
 */
export function celebrate(origin?: Element | null, count = 16): void {
  if (prefersReducedMotion()) return;
  const n = Math.min(count, MAX_LIVE_PARTICLES - liveParticles);
  if (n <= 0) return;
  const { x, y } = centreOf(origin);

  for (let i = 0; i < n; i++) {
    const el = document.createElement("span");
    const shape = SHAPES[i % SHAPES.length];
    el.className = `fx-particle fx-${shape}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty("--fx-c", PALETTE[i % PALETTE.length]);
    document.body.appendChild(el);
    liveParticles++;

    // Spread evenly around the circle with some jitter, biased upward, then fall a little
    const angle = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    const dist = 56 + Math.random() * 76;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 28;
    const spin = (Math.random() - 0.5) * 540;
    const anim = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.2) rotate(0deg)", opacity: 1 },
        {
          transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${spin / 2}deg)`,
          opacity: 1,
          offset: 0.55,
        },
        {
          transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + 38}px)) scale(0.6) rotate(${spin}deg)`,
          opacity: 0,
        },
      ],
      { duration: 820 + Math.random() * 260, easing: "cubic-bezier(.16,.84,.3,1)" }
    );
    const done = () => {
      el.remove();
      liveParticles--;
    };
    anim.onfinish = done;
    anim.oncancel = done;
  }
}

/**
 * A thin ring that spreads from the point of a tap, like a dropped stitch loop.
 */
export function tapRing(x: number, y: number, dark = false): void {
  if (prefersReducedMotion() || liveParticles >= MAX_LIVE_PARTICLES) return;
  const el = document.createElement("span");
  el.className = "fx-ring";
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  if (dark) el.style.setProperty("--fx-c", "#F6ECDD");
  document.body.appendChild(el);
  liveParticles++;
  const anim = el.animate(
    [
      { transform: "translate(-50%, -50%) scale(0.15)", opacity: 0.85 },
      { transform: "translate(-50%, -50%) scale(1)", opacity: 0 },
    ],
    { duration: 520, easing: "cubic-bezier(.2,.7,.2,1)" }
  );
  const done = () => {
    el.remove();
    liveParticles--;
  };
  anim.onfinish = done;
  anim.oncancel = done;
}

/**
 * Unravel an element before it is removed: it pulls apart into threads and fades.
 * Resolves when the animation ends, or at once with reduced motion.
 */
export function unravel(el: Element | null): Promise<void> {
  if (!el || prefersReducedMotion()) return Promise.resolve();
  const anim = (el as HTMLElement).animate(
    [
      { clipPath: "inset(0 0 0 0)", filter: "blur(0px)", opacity: 1, transform: "scale(1)" },
      { clipPath: "inset(0 0 45% 0)", filter: "blur(1px)", opacity: 0.7, transform: "scale(0.97) rotate(-1deg)", offset: 0.5 },
      { clipPath: "inset(0 0 100% 0)", filter: "blur(4px)", opacity: 0, transform: "scale(0.9) rotate(2deg)" },
    ],
    { duration: 420, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" }
  );
  return anim.finished.then(
    () => undefined,
    () => undefined
  );
}

/**
 * Count a number up inside an element, e.g. an outfit score arriving.
 */
export function countUp(el: HTMLElement | null, to: number, suffix = ""): void {
  if (!el) return;
  if (prefersReducedMotion()) {
    el.textContent = `${Math.round(to)}${suffix}`;
    return;
  }
  const start = performance.now();
  const duration = 900;
  const step = (now: number) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = `${Math.round(to * eased)}${suffix}`;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
