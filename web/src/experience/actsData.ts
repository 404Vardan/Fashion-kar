import type { KeyframeId } from "./targets";

export interface ActDefinition {
  id: string;
  number: string;
  title: string;
  /** Hindi name of the act, shown beside the English title. */
  hindi: string;
  headline: string;
  subcopy: string;
  tags: string[];
  poster: string;
  scrollStart: number;
  scrollEnd: number;
  shotProgress: number;
}

export const ACTS: readonly ActDefinition[] = [
  {
    id: "act-1-thread",
    number: "01",
    title: "Thread",
    hindi: "धागा",
    headline: "Everything you wear begins as thread.",
    subcopy: "Raw silk filaments drifting in curl currents before form.",
    tags: ["Silk", "Cotton", "Zari"],
    poster: "/posters/act-1.svg",
    scrollStart: 0.0,
    scrollEnd: 0.14,
    shotProgress: 0.04,
  },
  {
    id: "act-2-cloth",
    number: "02",
    title: "Cloth",
    hindi: "कपड़ा",
    headline: "Scroll, and it weaves.",
    subcopy: "Warp meets weft with ikat resist dots suspended in the weave.",
    tags: ["Warp and weft", "Ikat resist dots"],
    poster: "/posters/act-2.svg",
    scrollStart: 0.14,
    scrollEnd: 0.27,
    shotProgress: 0.20,
  },
  {
    id: "act-3-garment",
    number: "03",
    title: "Garment",
    hindi: "पोशाक",
    headline: "Cloth becomes what you own.",
    subcopy: "Western tailoring and Indian drape share one taxonomy.",
    tags: ["Shirt", "Trousers", "Saree", "Jacket"],
    poster: "/posters/act-3.svg",
    scrollStart: 0.27,
    scrollEnd: 0.58,
    shotProgress: 0.305,
  },
  {
    id: "act-4-recognise",
    number: "04",
    title: "Recognise",
    hindi: "पहचान",
    headline: "See it anywhere. Find it in your wardrobe.",
    subcopy:
      "Upload a screenshot. Pieces split by slot and highlight exact or close matches you already own—no fit guarantees, just honest wardrobe matching.",
    tags: ["Top: exact match, 91%", "Bottom: close match, 84%", "Accessory: missing"],
    poster: "/posters/act-4.svg",
    scrollStart: 0.58,
    scrollEnd: 0.74,
    shotProgress: 0.70,
  },
  {
    id: "act-5-twin",
    number: "05",
    title: "Twin",
    hindi: "जोड़ी",
    headline: "Try the whole look.",
    subcopy:
      "Compare recreated combinations side by side—from everyday shirts to kurtas and sarees.",
    tags: ["Option A: the exact look", "Option B: an alternative you own", "Option C: what to shop for"],
    poster: "/posters/act-5.svg",
    scrollStart: 0.74,
    scrollEnd: 0.90,
    shotProgress: 0.785,
  },
  {
    id: "act-6-wear",
    number: "06",
    title: "Wear",
    hindi: "पहनो",
    headline: "Discover it. Style it. Try it. Wear it. Share it.",
    subcopy: "Open your digital wardrobe and recreate your first look in ~30 seconds.",
    tags: ["Closed beta, 18+", "Private by default"],
    poster: "/posters/act-6.svg",
    scrollStart: 0.90,
    scrollEnd: 1.0,
    shotProgress: 0.96,
  },
] as const;

export const ACT_SHOT_PROGRESS = {
  act1: 0.04,
  act2: 0.20,
  act3a_shirt: 0.305,
  act3b_trousers: 0.38,
  act3c_saree: 0.455,
  act3d_jacket: 0.53,
  act4: 0.70,
  act5: 0.785,
  act6: 0.96,
} as const;

export interface TimelineSegment {
  start: number;
  end: number;
  keyframeA: KeyframeId;
  keyframeB: KeyframeId;
  isHold: boolean;
}

/**
 * Every act & garment includes an explicit settled hold plateau (`isHold: true`,
 * `keyframeA === keyframeB`, ~25%+ of its act) where turbulence drops near zero
 * so silhouettes read cleanly at rest.
 */
export const TIMELINE_SEGMENTS: readonly TimelineSegment[] = [
  { start: 0.0, end: 0.08, keyframeA: "act1_thread", keyframeB: "act1_thread", isHold: false },
  { start: 0.08, end: 0.14, keyframeA: "act1_thread", keyframeB: "act2_cloth", isHold: false },
  { start: 0.14, end: 0.24, keyframeA: "act2_cloth", keyframeB: "act2_cloth", isHold: true },
  { start: 0.24, end: 0.28, keyframeA: "act2_cloth", keyframeB: "act3_shirt", isHold: false },
  { start: 0.28, end: 0.33, keyframeA: "act3_shirt", keyframeB: "act3_shirt", isHold: true },
  { start: 0.33, end: 0.36, keyframeA: "act3_shirt", keyframeB: "act3_trousers", isHold: false },
  { start: 0.36, end: 0.41, keyframeA: "act3_trousers", keyframeB: "act3_trousers", isHold: true },
  { start: 0.41, end: 0.435, keyframeA: "act3_trousers", keyframeB: "act3_saree", isHold: false },
  { start: 0.435, end: 0.485, keyframeA: "act3_saree", keyframeB: "act3_saree", isHold: true },
  { start: 0.485, end: 0.51, keyframeA: "act3_saree", keyframeB: "act3_jacket", isHold: false },
  { start: 0.51, end: 0.56, keyframeA: "act3_jacket", keyframeB: "act3_jacket", isHold: true },
  { start: 0.56, end: 0.60, keyframeA: "act3_jacket", keyframeB: "act4_frame", isHold: false },
  { start: 0.60, end: 0.67, keyframeA: "act4_frame", keyframeB: "act4_grid", isHold: false },
  { start: 0.67, end: 0.74, keyframeA: "act4_grid", keyframeB: "act4_grid", isHold: true },
  { start: 0.74, end: 0.77, keyframeA: "act4_grid", keyframeB: "act5_twin1", isHold: false },
  { start: 0.77, end: 0.82, keyframeA: "act5_twin1", keyframeB: "act5_twin1", isHold: true },
  { start: 0.82, end: 0.85, keyframeA: "act5_twin1", keyframeB: "act5_twin2", isHold: false },
  { start: 0.85, end: 0.88, keyframeA: "act5_twin2", keyframeB: "act5_twin3", isHold: false },
  { start: 0.88, end: 0.93, keyframeA: "act5_twin3", keyframeB: "act6_ring", isHold: false },
  { start: 0.93, end: 1.0, keyframeA: "act6_ring", keyframeB: "act6_ring", isHold: true },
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
  const morphT = seg.isHold
    ? 0.0
    : clamp01((p - seg.start) / Math.max(1e-5, seg.end - seg.start));

  // Settled hold plateaus keep noise near zero (0.006); turbulence flares only during morphs or Act 1
  let noiseAmp = 0.006;
  if (p < 0.08) {
    noiseAmp = 0.65;
  } else if (!seg.isHold) {
    noiseAmp = 0.04 + 0.24 * Math.sin(morphT * Math.PI);
  }

  const clothWave = smoothstep(0.14, 0.17, p) * (1 - smoothstep(0.24, 0.28, p)) * 0.45;
  const weaveAlign = smoothstep(0.14, 0.20, p) * (1 - smoothstep(0.56, 0.60, p));
  const ikatMix = smoothstep(0.15, 0.20, p) * (1 - smoothstep(0.52, 0.58, p));
  const turmericMix =
    smoothstep(0.15, 0.20, p) * (1 - smoothstep(0.56, 0.60, p)) +
    smoothstep(0.82, 0.87, p) * (1 - smoothstep(0.92, 0.96, p));

  const dofStrength = smoothstep(0.15, 0.19, p) * (1 - smoothstep(0.24, 0.28, p)) * 0.45;
  const focusDist = p >= 0.14 && p <= 0.27 ? 3.5 : 4.2;

  const act4Local = clamp01((p - 0.58) / 0.16);
  const scanY = 1.4 - act4Local * 2.8;
  const snapImpulse = smoothstep(0.59, 0.64, p) * (1 - smoothstep(0.73, 0.77, p));
  const vermilionMix = smoothstep(0.61, 0.66, p) * (1 - smoothstep(0.74, 0.78, p));

  const figureYaw =
    p >= 0.76 && p <= 0.91 ? ((p - 0.76) / 0.15) * 0.42 - 0.14 : 0.0;

  const camZ =
    p < 0.14
      ? 4.4
      : p < 0.27
      ? 3.6
      : p < 0.58
      ? 3.85
      : p < 0.74
      ? 4.35
      : p < 0.90
      ? 4.05
      : 4.2;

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
