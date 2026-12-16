/**
 * Procedural 3D target texture samplers for Fashion Twin ("Cloth is Data").
 * Zero external 3D model files: every garment, drape, frame, and abstract
 * thread silhouette is generated from deterministic parametric geometry.
 */

export type KeyframeId =
  | "act1_thread"
  | "act2_cloth"
  | "act3_shirt"
  | "act3_trousers"
  | "act3_saree"
  | "act3_jacket"
  | "act4_frame"
  | "act4_grid"
  | "act5_twin1"
  | "act5_twin2"
  | "act5_twin3"
  | "act6_ring";

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleCylinder(
  rng: () => number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  r0: number,
  r1: number,
  foldAmp = 0.02
): [number, number, number] {
  const t = rng();
  const theta = rng() * Math.PI * 2;
  const r = r0 + (r1 - r0) * t + Math.sin(theta * 5 + t * 8) * foldAmp;
  const cx = x0 + (x1 - x0) * t;
  const cy = y0 + (y1 - y0) * t;
  const cz = z0 + (z1 - z0) * t;
  return [cx + Math.cos(theta) * r, cy, cz + Math.sin(theta) * r * 0.72];
}

function sampleBoxShell(
  rng: () => number,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number
): [number, number, number] {
  const face = rng();
  const u = rng() - 0.5;
  const v = rng() - 0.5;
  if (face < 0.4) {
    return [cx + u * w, cy + v * h, cz + (rng() < 0.5 ? 0.5 : -0.5) * d];
  }
  if (face < 0.7) {
    return [cx + (rng() < 0.5 ? 0.5 : -0.5) * w, cy + v * h, cz + u * d];
  }
  return [cx + u * w, cy + (rng() < 0.5 ? 0.5 : -0.5) * h, cz + v * d];
}

function sampleOvoid(
  rng: () => number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): [number, number, number] {
  const u = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  return [
    cx + rx * s * Math.cos(theta),
    cy + ry * u,
    cz + rz * s * Math.sin(theta),
  ];
}

/**
 * Generates an RGBA Float32Array of length `texSize * texSize * 4`.
 * xyz = target position in world space; w = semantic role tag:
 *   0.00       = neutral ivory silk
 *   0.15/0.32/0.48 = Act 4 matched wardrobe slots (exact / close -> vermilion flash)
 *   0.68       = Act 4 missing slot (Option C -> dim hollow outline)
 *   0.85       = Indian textile / saree pallu border -> turmeric #D9A441 accent
 */
export function generateTargetBuffer(id: KeyframeId, texSize: number): Float32Array {
  const count = texSize * texSize;
  const out = new Float32Array(count * 4);
  const rng = mulberry32(
    id.split("").reduce((acc, ch) => ((acc * 31) ^ ch.charCodeAt(0)) >>> 0, 2166136261)
  );

  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    let x = 0;
    let y = 0;
    let z = 0;
    let role = 0.0;

    if (id === "act1_thread") {
      const u = i / count;
      const strand = Math.floor(u * 14);
      const t = (u * 14 - strand) * 2 - 1;
      const phase = strand * 0.45;
      x = t * 3.1 + (rng() - 0.5) * 0.14;
      y =
        Math.sin(t * 2.1 + phase) * 0.65 +
        Math.cos(strand * 1.1) * 0.42 +
        (rng() - 0.5) * 0.18;
      z = Math.cos(t * 1.7 + phase) * 0.55 + (rng() - 0.5) * 0.18;
      if (i % 9 === 0) {
        // Soft horizontal silk band where title sits
        x = (rng() - 0.5) * 2.6;
        y = (rng() - 0.5) * 0.35;
        z = (rng() - 0.5) * 0.25;
      }
    } else if (id === "act2_cloth") {
      const gx = (i % texSize) / texSize;
      const gy = Math.floor(i / texSize) / texSize;
      const u = gx * 2 - 1;
      const v = gy * 2 - 1;
      x = u * 1.85 + (rng() - 0.5) * 0.015;
      // Gentle catenary drape from top rod
      const sag = (1 - u * u) * 0.16 * (1 - gy);
      y = v * 1.55 - sag;
      z = Math.sin(u * 4.2 + v * 1.5) * 0.14 * (1 - gy * 0.4);
      if (Math.abs(u) > 0.72 || Math.abs(v) > 0.78) role = 0.85;
    } else if (id === "act3_shirt") {
      const p = rng();
      if (p < 0.56) {
        // Torso
        [x, y, z] = sampleCylinder(rng, 0, -0.78, 0, 0, 0.72, 0, 0.58, 0.52, 0.025);
      } else if (p < 0.76) {
        // Left sleeve
        [x, y, z] = sampleCylinder(rng, -0.48, 0.62, 0, -1.18, -0.15, 0.05, 0.2, 0.14, 0.015);
      } else if (p < 0.94) {
        // Right sleeve
        [x, y, z] = sampleCylinder(rng, 0.48, 0.62, 0, 1.18, -0.15, 0.05, 0.2, 0.14, 0.015);
      } else {
        // Collar
        [x, y, z] = sampleCylinder(rng, 0, 0.72, 0.02, 0, 0.92, 0.02, 0.26, 0.22, 0.01);
      }
    } else if (id === "act3_trousers") {
      const p = rng();
      if (p < 0.18) {
        [x, y, z] = sampleCylinder(rng, 0, 0.62, 0, 0, 0.92, 0, 0.48, 0.44, 0.015);
      } else if (p < 0.59) {
        [x, y, z] = sampleCylinder(rng, -0.25, -1.05, 0, -0.23, 0.62, 0, 0.22, 0.29, 0.02);
      } else {
        [x, y, z] = sampleCylinder(rng, 0.25, -1.05, 0, 0.23, 0.62, 0, 0.22, 0.29, 0.02);
      }
    } else if (id === "act3_saree") {
      const p = rng();
      if (p < 0.52) {
        // Pleated lower skirt drape
        const t = rng();
        const theta = (rng() - 0.5) * Math.PI * 1.45;
        const pleat = Math.sin(theta * 14) * 0.045;
        const r = 0.42 + (1 - t) * 0.34 + pleat;
        x = Math.sin(theta) * r;
        y = -1.08 + t * 1.15;
        z = Math.cos(theta) * r * 0.75;
        if (t < 0.12) role = 0.85;
      } else if (p < 0.7) {
        // Fitted choli bodice
        [x, y, z] = sampleCylinder(rng, 0, 0.25, 0, 0, 0.75, 0, 0.4, 0.44, 0.01);
      } else {
        // Flowing diagonal shoulder pallu drape with turmeric zari border
        const t = rng();
        const w = (rng() - 0.5) * 0.58;
        x = -0.35 + t * 0.92 + w * 0.4;
        y = 0.05 + t * 0.82 - (t * t) * 0.2 + w * 0.12;
        z = 0.34 - t * 0.68 + Math.sin(t * 6.0) * 0.06;
        if (Math.abs(w) > 0.21 || t > 0.84) role = 0.85;
      }
    } else if (id === "act3_jacket") {
      const p = rng();
      if (p < 0.58) {
        [x, y, z] = sampleCylinder(rng, 0, -0.72, 0, 0, 0.78, 0, 0.62, 0.58, 0.018);
      } else if (p < 0.76) {
        [x, y, z] = sampleCylinder(rng, -0.55, 0.66, 0, -1.12, -0.22, 0.08, 0.21, 0.16, 0.012);
      } else if (p < 0.94) {
        [x, y, z] = sampleCylinder(rng, 0.55, 0.66, 0, 1.12, -0.22, 0.08, 0.21, 0.16, 0.012);
      } else {
        // Structured bandhgala mandarin collar
        [x, y, z] = sampleCylinder(rng, 0, 0.78, 0, 0, 0.98, 0, 0.24, 0.23, 0.005);
        role = 0.85;
      }
    } else if (id === "act4_frame") {
      const q = i % 4;
      if (q === 0) {
        // Top inside screenshot
        [x, y, z] = sampleBoxShell(rng, -0.82, 0.42, 0, 0.92, 0.75, 0.08);
        role = 0.15;
      } else if (q === 1) {
        // Bottom inside screenshot
        [x, y, z] = sampleBoxShell(rng, -0.82, -0.38, 0, 0.72, 0.82, 0.08);
        role = 0.32;
      } else if (q === 2) {
        // Footwear inside screenshot
        [x, y, z] = sampleBoxShell(rng, -0.82, -0.98, 0.04, 0.64, 0.26, 0.12);
        role = 0.48;
      } else {
        // Outer frame border + missing watch slot
        if (rng() < 0.55) {
          const side = Math.floor(rng() * 4);
          const t = (rng() - 0.5) * 2;
          if (side === 0) { x = -0.82 + t * 0.78; y = 1.15; }
          else if (side === 1) { x = -0.82 + t * 0.78; y = -1.25; }
          else if (side === 2) { x = -1.6; y = t * 1.2 - 0.05; }
          else { x = -0.04; y = t * 1.2 - 0.05; }
          z = 0;
        } else {
          [x, y, z] = sampleOvoid(rng, -0.35, 0.02, 0.06, 0.14, 0.14, 0.04);
          role = 0.68;
        }
      }
    } else if (id === "act4_grid") {
      const q = i % 4;
      const cellCenters: Array<[number, number, number]> = [
        [0.45, 0.52, 0.15],   // Matched Top (exact)
        [1.38, 0.52, 0.32],   // Matched Bottom (exact)
        [0.45, -0.52, 0.48],  // Matched Footwear (close)
        [1.38, -0.52, 0.68],  // Missing Accessory (Option C)
      ];
      const [cx, cy, rTag] = cellCenters[q];
      role = rTag;
      if (q === 0) {
        [x, y, z] = sampleCylinder(rng, cx, cy - 0.28, 0, cx, cy + 0.28, 0, 0.26, 0.22, 0.01);
      } else if (q === 1) {
        const leg = rng() < 0.5 ? -0.11 : 0.11;
        [x, y, z] = sampleCylinder(rng, cx + leg, cy - 0.32, 0, cx + leg, cy + 0.28, 0, 0.09, 0.12, 0.01);
      } else if (q === 2) {
        [x, y, z] = sampleBoxShell(rng, cx, cy - 0.05, 0, 0.46, 0.2, 0.18);
      } else {
        // Dashed hollow missing outline
        const ang = rng() * Math.PI * 2;
        x = cx + Math.cos(ang) * 0.26;
        y = cy + Math.sin(ang) * 0.26;
        z = 0;
      }
    } else if (id === "act5_twin1" || id === "act5_twin2" || id === "act5_twin3") {
      const p = rng();
      if (p < 0.1) {
        // Abstract faceless smooth ovoid head & neck (no facial features)
        [x, y, z] = sampleOvoid(rng, 0, 1.18, 0, 0.14, 0.19, 0.16);
      } else if (p < 0.55) {
        // Upper garment layer
        const rTop = id === "act5_twin1" ? 0.46 : id === "act5_twin2" ? 0.42 : 0.38;
        [x, y, z] = sampleCylinder(rng, 0, 0.05, 0, 0, 0.88, 0, rTop * 0.88, rTop, 0.02);
        if (id === "act5_twin3" && rng() < 0.35) role = 0.85;
      } else {
        // Lower garment layer
        if (id === "act5_twin3") {
          const theta = rng() * Math.PI * 2;
          const t = rng();
          x = Math.sin(theta) * (0.34 + (1 - t) * 0.22);
          y = -1.25 + t * 1.3;
          z = Math.cos(theta) * (0.28 + (1 - t) * 0.18);
          if (t < 0.14) role = 0.85;
        } else {
          const leg = rng() < 0.5 ? -0.18 : 0.18;
          const rLeg = id === "act5_twin1" ? 0.18 : 0.12;
          [x, y, z] = sampleCylinder(rng, leg, -1.22, 0, leg * 0.85, 0.08, 0, rLeg, rLeg * 1.25, 0.015);
          if (id === "act5_twin2") role = 0.85;
        }
      }
    } else {
      // act6_ring
      const theta = rng() * Math.PI * 2;
      const band = (rng() - 0.5) * 0.26;
      const r = 1.32 + band + Math.sin(theta * 3) * 0.04;
      x = Math.cos(theta) * r;
      y = Math.sin(theta) * r;
      z = (rng() - 0.5) * 0.22 + Math.cos(theta * 2) * 0.06;
      if (i % 18 === 0) role = 0.25;
    }

    out[idx] = x;
    out[idx + 1] = y;
    out[idx + 2] = z;
    out[idx + 3] = role;
  }

  return out;
}
