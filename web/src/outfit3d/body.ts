import * as THREE from "three";

/**
 * A fashion mannequin modelled in code: one lathe-turned torso, egg head, lathe limbs. Units are
 * metres-ish, feet at y = 0, 1.75 tall. Garments reuse the same measurements (torsoR, limb
 * paths), so every garment sits just outside the body without any authored 3D assets.
 */

export const DEPTH = 0.72; // cross-sections are ellipses: z = x * DEPTH

// (y, radius) down the torso, neck to crotch
const TORSO: [number, number][] = [
  [1.63, 0.048],
  [1.55, 0.054],
  [1.51, 0.075],
  [1.48, 0.125],
  [1.45, 0.172],
  [1.415, 0.197],
  [1.36, 0.199],
  [1.28, 0.186],
  [1.18, 0.158],
  [1.11, 0.15],
  [1.02, 0.172],
  [0.95, 0.186],
  [0.9, 0.172],
];

// Smooth (Catmull-Rom) profile sampled densely once, so lathed bodies have no banding
const TORSO_TABLE: [number, number][] = (() => {
  const curve = new THREE.SplineCurve(TORSO.map(([y, r]) => new THREE.Vector2(r, y)));
  const raw = curve.getSpacedPoints(400).map((v) => [v.y, v.x] as [number, number]);
  // light moving average removes the spline's small overshoots (they show up as creases)
  return raw.map(([y], i) => {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(raw.length - 1, i + 6); k++) {
      sum += raw[k][1];
      n++;
    }
    return [y, sum / n] as [number, number];
  });
})();

export function torsoR(y: number): number {
  const t = TORSO_TABLE;
  if (y >= t[0][0]) return t[0][1];
  for (let i = 0; i < t.length - 1; i++) {
    const [y0, r0] = t[i];
    const [y1, r1] = t[i + 1];
    if (y <= y0 && y >= y1) return r0 + ((r1 - r0) * (y0 - y)) / Math.max(1e-6, y0 - y1);
  }
  return t[t.length - 1][1];
}

export interface Limb {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** radius at t (0 = top joint, 1 = end) */
  r: (t: number) => number;
}

const lerpProfile = (pts: [number, number][]) => (t: number) => {
  for (let i = 0; i < pts.length - 1; i++) {
    const [t0, r0] = pts[i];
    const [t1, r1] = pts[i + 1];
    if (t >= t0 && t <= t1) {
      const k = (t - t0) / (t1 - t0);
      const s = k * k * (3 - 2 * k);
      return r0 + (r1 - r0) * s;
    }
  }
  return pts[pts.length - 1][1];
};

export const armR = lerpProfile([
  [0, 0.05],
  [0.15, 0.046],
  [0.45, 0.036],
  [0.55, 0.035],
  [0.92, 0.027],
  [1, 0.024],
]);
export const legR = lerpProfile([
  [0, 0.092],
  [0.12, 0.088],
  [0.48, 0.056],
  [0.56, 0.054],
  [0.68, 0.058],
  [0.95, 0.037],
  [1, 0.035],
]);

export const ARMS: Limb[] = [-1, 1].map((s) => ({
  from: new THREE.Vector3(0.182 * s, 1.415, 0),
  to: new THREE.Vector3(0.265 * s, 0.84, 0.02),
  r: armR,
}));
export const LEGS: Limb[] = [-1, 1].map((s) => ({
  from: new THREE.Vector3(0.088 * s, 0.94, 0),
  to: new THREE.Vector3(0.1 * s, 0.07, -0.01),
  r: legR,
}));

/** Fabric folds: soft vertical pleats that deepen towards the hem (amp in metres). */
export interface Folds {
  amp: number;
  /** folds start below this height (or this t along a limb) */
  from: number;
  count?: number;
}

function foldOffset(phi: number, depth01: number, f: Folds, seed = 0): number {
  const k = Math.min(1, Math.max(0, depth01));
  const n = f.count ?? 9;
  // two irregular frequencies so the pleats don't look machined
  const w = Math.sin(phi * n + seed) * 0.65 + Math.sin(phi * (n * 0.53) + 1.7 + seed) * 0.35;
  return f.amp * k * k * w;
}

/** Lathe a radius profile along a limb segment (local y runs from `to` to `from`). */
export function limbGeometry(
  limb: Limb,
  scale: (t: number, r: number) => number = (_t, r) => r,
  t0 = 0,
  t1 = 1,
  segs = 28,
  folds?: Folds
): THREE.BufferGeometry {
  const len = limb.from.distanceTo(limb.to);
  const pts: THREE.Vector2[] = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = t1 - ((t1 - t0) * i) / n; // bottom to top
    pts.push(new THREE.Vector2(Math.max(0.002, scale(t, limb.r(t))), len * (1 - t)));
  }
  const g = new THREE.LatheGeometry(pts, segs);
  if (folds) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const t = 1 - pos.getY(i) / len;
      const r = Math.hypot(x, z);
      if (r < 1e-5) continue;
      const phi = Math.atan2(x, z);
      const d = (t - folds.from) / Math.max(0.01, t1 - folds.from);
      const nr = r + foldOffset(phi, d, folds, limb.from.x);
      pos.setX(i, (x / r) * nr);
      pos.setZ(i, (z / r) * nr);
    }
    g.computeVertexNormals();
  }
  g.scale(1, 1, 0.92);
  const dir = new THREE.Vector3().subVectors(limb.from, limb.to).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  g.applyQuaternion(q);
  g.translate(limb.to.x, limb.to.y, limb.to.z);
  return g;
}

/** Lathe a torso-shaped profile: pts are (y, r); optional open front gap (radians) and folds. */
export function latheY(pts: [number, number][], gap = 0, segs = 96, folds?: Folds): THREE.BufferGeometry {
  const sorted = [...pts].sort((a, b) => a[0] - b[0]);
  const v = sorted.map(([y, r]) => new THREE.Vector2(Math.max(0.001, r), y));
  const g = new THREE.LatheGeometry(v, segs, gap / 2, Math.PI * 2 - gap);
  if (folds) {
    const lowest = sorted[0][0];
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);
      const r = Math.hypot(x, z);
      if (r < 1e-5) continue;
      const phi = Math.atan2(x, z);
      const d = (folds.from - y) / Math.max(0.01, folds.from - lowest);
      const nr = r + foldOffset(phi, d, folds);
      pos.setX(i, (x / r) * nr);
      pos.setZ(i, (z / r) * nr);
    }
    g.computeVertexNormals();
  }
  g.scale(1, 1, DEPTH);
  return g;
}

export type FigureStyle = "ghost" | "form";

/**
 * The figure under the clothes. "ghost" is the invisible mannequin of product photography: it
 * writes depth only, so garments look worn and you see into the neckline, with no doll showing.
 * "form" is a linen-covered tailor's form.
 */
export function buildMannequin(style: FigureStyle = "ghost"): THREE.Group {
  const group = new THREE.Group();
  group.name = "mannequin";
  const skin =
    style === "ghost"
      ? new THREE.MeshBasicMaterial({ colorWrite: false })
      : new THREE.MeshPhysicalMaterial({
          color: "#e7dccb",
          roughness: 0.92,
          sheen: 0.6,
          sheenRoughness: 0.8,
          sheenColor: new THREE.Color("#fff5e6"),
        });
  const torsoPts: [number, number][] = [[1.64, 0.0]];
  for (let y = 1.63; y >= 0.9; y -= 0.008) torsoPts.push([y, torsoR(y)]);
  torsoPts.push([0.88, 0.0]);
  const torso = new THREE.Mesh(latheY(torsoPts), skin);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 40, 28), skin);
  head.scale.set(0.84, 1.12, 0.94);
  head.position.set(0, 1.735, 0.006);
  const parts: THREE.Mesh[] = [torso];
  if (style === "form") parts.push(head);
  for (const l of [...ARMS, ...LEGS]) parts.push(new THREE.Mesh(limbGeometry(l), skin));
  if (style === "form") {
    for (const a of ARMS) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 14), skin);
      h.scale.set(0.75, 1.5, 0.9);
      h.position.copy(a.to).add(new THREE.Vector3(Math.sign(a.to.x) * 0.006, -0.04, 0));
      parts.push(h);
    }
    for (const l of LEGS) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), skin);
      f.scale.set(0.82, 0.55, 2.1);
      f.position.set(l.to.x, 0.03, 0.045);
      parts.push(f);
    }
  }
  for (const p of parts) {
    p.castShadow = style === "form";
    p.receiveShadow = style === "form";
    // ghost body must fill the depth buffer before any garment draws
    p.renderOrder = -10;
    group.add(p);
  }
  return group;
}
