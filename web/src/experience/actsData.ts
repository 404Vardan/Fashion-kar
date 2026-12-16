import type { KeyframeId } from "./targets";

export interface ActDefinition {
  id: string;
  number: string;
  title: string;
  headline: string;
  subcopy: string;
  tags: string[];
  poster: string;
  scrollStart: number;
  scrollEnd: number;
}

export const ACTS: readonly ActDefinition[] = [
  {
    id: "act-1-thread",
    number: "01",
    title: "Thread",
    headline: "Everything you wear begins as thread.",
    subcopy: "Raw silk filaments drifting in curl currents before form.",
    tags: ["material: silk", "ground: #0B0E1A", "state: unbound"],
    poster: "/posters/act-1.svg",
    scrollStart: 0.0,
    scrollEnd: 0.16,
  },
  {
    id: "act-2-cloth",
    number: "02",
    title: "Cloth",
    headline: "Scroll, and it weaves.",
    subcopy: "Warp meets weft with ikat resist dots suspended in the weave.",
    tags: ["weave: warp × weft", "motif: ikat", "accent: #D9A441"],
    poster: "/posters/act-2.svg",
    scrollStart: 0.16,
    scrollEnd: 0.34,
  },
  {
    id: "act-3-garment",
    number: "03",
    title: "Garment",
    headline: "Cloth becomes what you own.",
    subcopy: "Western tailoring and Indian drape share one taxonomy.",
    tags: ["slot: shirt → trousers → saree → jacket", "family: western | indian"],
    poster: "/posters/act-3.svg",
    scrollStart: 0.34,
    scrollEnd: 0.56,
  },
  {
    id: "act-4-recognise",
    number: "04",
    title: "Recognise",
    headline: "See it anywhere. Find it in your wardrobe.",
    subcopy:
      "Upload a screenshot. Pieces split by slot and highlight exact or close matches you already own—no fit guarantees, just honest wardrobe matching.",
    tags: [
      "slot: top · match: 0.91 (exact)",
      "slot: bottom · match: 0.84 (close)",
      "slot: accessory · missing (Option C)",
    ],
    poster: "/posters/act-4.svg",
    scrollStart: 0.56,
    scrollEnd: 0.76,
  },
  {
    id: "act-5-twin",
    number: "05",
    title: "Twin",
    headline: "Try the whole look.",
    subcopy:
      "Compare recreated combinations side by side—from everyday shirts to kurtas and sarees.",
    tags: ["options: A exact · B alternative · C shop list", "compat: deterministic"],
    poster: "/posters/act-5.svg",
    scrollStart: 0.76,
    scrollEnd: 0.91,
  },
  {
    id: "act-6-wear",
    number: "06",
    title: "Wear",
    headline: "Discover it. Style it. Try it. Wear it. Share it.",
    subcopy: "Open your digital wardrobe and recreate your first look in ~30 seconds.",
    tags: ["release: R1", "privacy: private by default"],
    poster: "/posters/act-6.svg",
    scrollStart: 0.91,
    scrollEnd: 1.0,
  },
] as const;

export interface TimelineSegment {
  start: number;
  end: number;
  keyframeA: KeyframeId;
  keyframeB: KeyframeId;
}

export const TIMELINE_SEGMENTS: readonly TimelineSegment[] = [
  { start: 0.0, end: 0.16, keyframeA: "act1_thread", keyframeB: "act2_cloth" },
  { start: 0.16, end: 0.28, keyframeA: "act2_cloth", keyframeB: "act2_cloth" },
  { start: 0.28, end: 0.37, keyframeA: "act2_cloth", keyframeB: "act3_shirt" },
  { start: 0.37, end: 0.44, keyframeA: "act3_shirt", keyframeB: "act3_trousers" },
  { start: 0.44, end: 0.51, keyframeA: "act3_trousers", keyframeB: "act3_saree" },
  { start: 0.51, end: 0.58, keyframeA: "act3_saree", keyframeB: "act3_jacket" },
  { start: 0.58, end: 0.65, keyframeA: "act3_jacket", keyframeB: "act4_frame" },
  { start: 0.65, end: 0.76, keyframeA: "act4_frame", keyframeB: "act4_grid" },
  { start: 0.76, end: 0.82, keyframeA: "act4_grid", keyframeB: "act5_twin1" },
  { start: 0.82, end: 0.87, keyframeA: "act5_twin1", keyframeB: "act5_twin2" },
  { start: 0.87, end: 0.92, keyframeA: "act5_twin2", keyframeB: "act5_twin3" },
  { start: 0.92, end: 1.0, keyframeA: "act5_twin3", keyframeB: "act6_ring" },
];

export interface TimelineState {
  progress: number;
  actIndex: number;
  segmentIndex: number;
  keyframeA: KeyframeId;
  keyframeB: KeyframeId;
  morphT: number;
  noiseAmp: number;
  clothWave: number;
  weaveAlign: number;
  ikatMix: number;
  turmericMix: number;
  vermilionMix: number;
  dofStrength: number;
  focusDist: number;
  scanY: number;
  snapImpulse: number;
  figureYaw: number;
  cameraPos: [number, number, number];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function evaluateMasterTimeline(rawProgress: number): TimelineState {
  const p = clamp01(rawProgress);

  let actIndex = ACTS.length - 1;
  for (let i = 0; i < ACTS.length; i++) {
    if (p <= ACTS[i].scrollEnd || i === ACTS.length - 1) {
      actIndex = i;
      break;
    }
  }

  let segmentIndex = TIMELINE_SEGMENTS.length - 1;
  for (let i = 0; i < TIMELINE_SEGMENTS.length; i++) {
    if (p <= TIMELINE_SEGMENTS[i].end || i === TIMELINE_SEGMENTS.length - 1) {
      segmentIndex = i;
      break;
    }
  }

  const seg = TIMELINE_SEGMENTS[segmentIndex];
  const morphT = clamp01((p - seg.start) / Math.max(1e-5, seg.end - seg.start));

  // Curl turbulence: strong in Act 1, settled during woven cloth & wardrobe lock
  const noiseAmp =
    p < 0.16
      ? 1.15 - p * 3.8
      : p > 0.92
      ? 0.35 + (p - 0.92) * 2.5
      : 0.22;

  const clothWave = smoothstep(0.12, 0.2, p) * (1 - smoothstep(0.3, 0.38, p));
  const weaveAlign = smoothstep(0.14, 0.24, p) * (1 - smoothstep(0.56, 0.64, p));
  const ikatMix = smoothstep(0.18, 0.25, p) * (1 - smoothstep(0.52, 0.58, p));
  const turmericMix =
    smoothstep(0.18, 0.26, p) * (1 - smoothstep(0.56, 0.62, p)) +
    smoothstep(0.8, 0.88, p) * (1 - smoothstep(0.93, 0.98, p));

  // Act 2 near-cloth depth-of-field softening
  const dofStrength = smoothstep(0.16, 0.22, p) * (1 - smoothstep(0.32, 0.38, p)) * 0.55;
  const focusDist = p >= 0.16 && p <= 0.34 ? 3.2 : 4.2;

  // Act 4 scan line sweeps top-to-bottom (+1.35 -> -1.35) and triggers sharp match snap
  const act4Local = clamp01((p - 0.58) / 0.18);
  const scanY = 1.4 - act4Local * 2.8;
  const snapImpulse = smoothstep(0.6, 0.66, p) * (1 - smoothstep(0.76, 0.82, p));
  const vermilionMix = smoothstep(0.63, 0.69, p) * (1 - smoothstep(0.77, 0.83, p));

  // Act 5 gentle rotation of abstract thread figure
  const figureYaw =
    p >= 0.76 && p <= 0.93 ? ((p - 0.76) / 0.17) * Math.PI * 0.65 - 0.25 : 0.0;

  // Camera glides closer during Act 2 weave, widens for Act 4 split
  const camZ =
    p < 0.16
      ? 4.6 - p * 5.0
      : p < 0.34
      ? 3.25
      : p < 0.58
      ? 3.9
      : p < 0.76
      ? 4.45
      : p < 0.92
      ? 4.05
      : 4.35;

  return {
    progress: p,
    actIndex,
    segmentIndex,
    keyframeA: seg.keyframeA,
    keyframeB: seg.keyframeB,
    morphT,
    noiseAmp,
    clothWave,
    weaveAlign,
    ikatMix: clamp01(ikatMix),
    turmericMix: clamp01(turmericMix),
    vermilionMix: clamp01(vermilionMix),
    dofStrength,
    focusDist,
    scanY,
    snapImpulse,
    figureYaw,
    cameraPos: [0, 0, camZ],
  };
}
