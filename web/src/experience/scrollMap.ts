import { ACTS } from "./actsData";

/**
 * Maps page scroll to the master timeline so each act's DOM section and its
 * 3D keyframes stay in lockstep, even though acts own unequal timeline ranges
 * (Act 3 spans four garments).
 *
 * Each act section has sticky copy. The scroll range is split at the moments
 * when the outgoing and incoming copy are equally on screen, which depends on
 * where the copy sits in the viewport (centred on desktop, bottom on mobile).
 * Inside each act's scroll segment, scroll maps linearly onto its
 * [scrollStart, scrollEnd] timeline range.
 */

/**
 * Section height per act, in viewport heights: proportional to its timeline
 * range, plus a dwell so every act's copy stays pinned while its visual forms.
 */
export function actSectionHeightVh(actIndex: number): number {
  const act = ACTS[actIndex];
  const span = act.scrollEnd - act.scrollStart;
  return Math.max(100, Math.round(span * 750)) + 60;
}

/** Share of an act's timeline spent while its copy scrolls in or out (each side). */
const EDGE_SHARE = 0.12;

interface ActKnots {
  /** Scroll positions: segment start, pin start, pin end, segment end. */
  scroll: [number, number, number, number];
  /** Timeline progress at the same four knots. */
  progress: [number, number, number, number];
}

function readKnots(): ActKnots[] | null {
  const nodes = ACTS.map((a) => document.getElementById(a.id));
  if (nodes.some((n) => !n)) return null;
  const bounds = readBoundaries(nodes as HTMLElement[]);
  const vh = window.innerHeight;
  const scrollY = window.scrollY;
  return ACTS.map((act, i) => {
    const r = nodes[i]!.getBoundingClientRect();
    const top = r.top + scrollY;
    const a = bounds[i];
    const d = bounds[i + 1];
    const b = Math.min(d, Math.max(a, top));
    const c = Math.min(d, Math.max(b, top + r.height - vh));
    const span = act.scrollEnd - act.scrollStart;
    const pb = b > a ? act.scrollStart + span * EDGE_SHARE : act.scrollStart;
    const pc = d > c ? act.scrollEnd - span * EDGE_SHARE : act.scrollEnd;
    return { scroll: [a, b, c, d], progress: [act.scrollStart, pb, pc, act.scrollEnd] };
  });
}

function interp(x: number, xs: number[], ys: number[]): number {
  for (let k = 0; k < xs.length - 1; k++) {
    if (x <= xs[k + 1] || k === xs.length - 2) {
      const len = xs[k + 1] - xs[k];
      const t = len > 0 ? Math.min(1, Math.max(0, (x - xs[k]) / len)) : 1;
      return ys[k] + t * (ys[k + 1] - ys[k]);
    }
  }
  return ys[ys.length - 1];
}

/** Scroll positions where each act's segment begins; length ACTS.length + 1. */
function readBoundaries(nodes: HTMLElement[]): number[] {
  const vh = window.innerHeight;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
  const scrollY = window.scrollY;

  // Fraction of the viewport above the copy's centre when its act is pinned.
  let copyCentre = 0.5;
  const copy = nodes[1].querySelector<HTMLElement>("[data-act-copy]");
  const pinned = copy?.parentElement;
  if (copy && pinned) {
    const c = copy.getBoundingClientRect();
    const p = pinned.getBoundingClientRect();
    if (p.height > 0) {
      copyCentre = Math.min(0.95, Math.max(0.05, (c.top + c.height / 2 - p.top) / p.height));
    }
  }
  const lead = vh * (1 - copyCentre);

  const bounds = [0];
  for (let i = 1; i < nodes.length; i++) {
    const top = nodes[i].getBoundingClientRect().top + scrollY;
    const b = Math.min(maxScroll, Math.max(bounds[i - 1], top - lead));
    bounds.push(b);
  }
  const last = nodes[nodes.length - 1].getBoundingClientRect();
  const filmEnd = last.top + scrollY + last.height - vh;
  bounds.push(Math.min(maxScroll, Math.max(bounds[bounds.length - 1], filmEnd)));
  return bounds;
}

export interface ScrollTimelinePosition {
  progress: number;
  actIndex: number;
}

export function progressFromScroll(scrollY = window.scrollY): ScrollTimelinePosition {
  const knots = readKnots();
  if (!knots) {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const f = Math.min(1, Math.max(0, scrollY / maxScroll));
    return { progress: f, actIndex: Math.min(ACTS.length - 1, Math.floor(f * ACTS.length)) };
  }
  let i = ACTS.length - 1;
  for (let k = 0; k < ACTS.length; k++) {
    if (scrollY < knots[k].scroll[3]) {
      i = k;
      break;
    }
  }
  return { progress: interp(scrollY, knots[i].scroll, knots[i].progress), actIndex: i };
}

/** Inverse of progressFromScroll: the scrollY at which the timeline reaches `progress`. */
export function scrollForProgress(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  const knots = readKnots();
  if (!knots) {
    return p * Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }
  let i = ACTS.length - 1;
  for (let k = 0; k < ACTS.length; k++) {
    if (p <= ACTS[k].scrollEnd) {
      i = k;
      break;
    }
  }
  return interp(p, knots[i].progress, knots[i].scroll);
}
