/**
 * Procedural 3D target texture samplers for Fashion Twin ("Cloth is Data").
 * Zero external 3D model files: every garment, drape, frame, and human figure
 * uses a strict 40% silhouette-contour / 60% interior-weave split (`i % 5 < 2`)
 * with clear negative-space cutouts so garments read unmistakably at rest.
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

type Pt3 = [number, number, number];
type PolySegment = { x0: number; y0: number; x1: number; y1: number; z0?: number; z1?: number };

function samplePolyline(
  rng: () => number,
  segs: PolySegment[],
  jitter = 0.008
): Pt3 {
  let totalLen = 0;
  const lengths = segs.map((s) => {
    const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0, (s.z1 ?? 0) - (s.z0 ?? 0));
    totalLen += len;
    return len;
  });
  let r = rng() * Math.max(1e-6, totalLen);
  let s = segs[segs.length - 1];
  for (let i = 0; i < segs.length; i++) {
    r -= lengths[i];
    if (r <= 0) {
      s = segs[i];
      break;
    }
  }
  const t = rng();
  const z0 = s.z0 ?? 0;
  const z1 = s.z1 ?? 0;
  return [
    s.x0 + (s.x1 - s.x0) * t + (rng() - 0.5) * jitter,
    s.y0 + (s.y1 - s.y0) * t + (rng() - 0.5) * jitter,
    z0 + (z1 - z0) * t + (rng() - 0.5) * jitter,
  ];
}

function sampleQuad(
  rng: () => number,
  tl: [number, number],
  tr: [number, number],
  br: [number, number],
  bl: [number, number],
  depth = 0.07
): Pt3 {
  const u = rng();
  const v = rng();
  const topX = tl[0] + (tr[0] - tl[0]) * u;
  const topY = tl[1] + (tr[1] - tl[1]) * u;
  const botX = bl[0] + (br[0] - bl[0]) * u;
  const botY = bl[1] + (br[1] - bl[1]) * u;
  return [
    topX + (botX - topX) * v,
    topY + (botY - topY) * v,
    (rng() - 0.5) * depth + Math.sin(u * Math.PI) * 0.04,
  ];
}

function sampleEllipseContour(
  rng: () => number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  z = 0
): Pt3 {
  const a = rng() * Math.PI * 2;
  return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, z + (rng() - 0.5) * 0.02];
}

function sampleOvoid(
  rng: () => number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): Pt3 {
  const u = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  return [
    cx + rx * s * Math.cos(theta),
    cy + ry * u,
    cz + rz * s * Math.sin(theta),
  ];
}

function sampleMiniShirt(rng: () => number, cx: number, cy: number, scale: number, isContour: boolean): Pt3 {
  if (isContour) {
    return samplePolyline(rng, [
      { x0: cx - 0.14 * scale, y0: cy + 0.34 * scale, x1: cx + 0.14 * scale, y1: cy + 0.34 * scale },
      { x0: cx - 0.14 * scale, y0: cy + 0.34 * scale, x1: cx - 0.36 * scale, y1: cy + 0.24 * scale },
      { x0: cx - 0.36 * scale, y0: cy + 0.24 * scale, x1: cx - 0.48 * scale, y1: cy - 0.08 * scale },
      { x0: cx - 0.48 * scale, y0: cy - 0.08 * scale, x1: cx - 0.34 * scale, y1: cy - 0.14 * scale },
      { x0: cx - 0.34 * scale, y0: cy - 0.14 * scale, x1: cx - 0.24 * scale, y1: cy + 0.08 * scale },
      { x0: cx - 0.24 * scale, y0: cy + 0.08 * scale, x1: cx - 0.22 * scale, y1: cy - 0.36 * scale },
      { x0: cx - 0.22 * scale, y0: cy - 0.36 * scale, x1: cx + 0.22 * scale, y1: cy - 0.36 * scale },
      { x0: cx + 0.22 * scale, y0: cy - 0.36 * scale, x1: cx + 0.24 * scale, y1: cy + 0.08 * scale },
      { x0: cx + 0.24 * scale, y0: cy + 0.08 * scale, x1: cx + 0.34 * scale, y1: cy - 0.14 * scale },
      { x0: cx + 0.34 * scale, y0: cy - 0.14 * scale, x1: cx + 0.48 * scale, y1: cy - 0.08 * scale },
      { x0: cx + 0.48 * scale, y0: cy - 0.08 * scale, x1: cx + 0.36 * scale, y1: cy + 0.24 * scale },
      { x0: cx + 0.36 * scale, y0: cy + 0.24 * scale, x1: cx + 0.14 * scale, y1: cy + 0.34 * scale },
      { x0: cx, y0: cy + 0.24 * scale, x1: cx, y1: cy - 0.36 * scale },
    ], 0.004);
  }
  return sampleQuad(
    rng,
    [cx - 0.22 * scale, cy + 0.28 * scale],
    [cx + 0.22 * scale, cy + 0.28 * scale],
    [cx + 0.21 * scale, cy - 0.34 * scale],
    [cx - 0.21 * scale, cy - 0.34 * scale],
    0.04
  );
}

function sampleMiniTrousers(rng: () => number, cx: number, cy: number, scale: number, isContour: boolean): Pt3 {
  if (isContour) {
    return samplePolyline(rng, [
      { x0: cx - 0.24 * scale, y0: cy + 0.36 * scale, x1: cx + 0.24 * scale, y1: cy + 0.36 * scale },
      { x0: cx - 0.24 * scale, y0: cy + 0.36 * scale, x1: cx - 0.26 * scale, y1: cy - 0.38 * scale },
      { x0: cx - 0.26 * scale, y0: cy - 0.38 * scale, x1: cx - 0.07 * scale, y1: cy - 0.38 * scale },
      { x0: cx - 0.07 * scale, y0: cy - 0.38 * scale, x1: cx, y1: cy + 0.1 * scale },
      { x0: cx, y0: cy + 0.1 * scale, x1: cx + 0.07 * scale, y1: cy - 0.38 * scale },
      { x0: cx + 0.07 * scale, y0: cy - 0.38 * scale, x1: cx + 0.26 * scale, y1: cy - 0.38 * scale },
      { x0: cx + 0.26 * scale, y0: cy - 0.38 * scale, x1: cx + 0.24 * scale, y1: cy + 0.36 * scale },
    ], 0.004);
  }
  const left = rng() < 0.5;
  const sx = left ? -1 : 1;
  return sampleQuad(
    rng,
    [cx + sx * 0.03 * scale, cy + 0.28 * scale],
    [cx + sx * 0.23 * scale, cy + 0.28 * scale],
    [cx + sx * 0.24 * scale, cy - 0.36 * scale],
    [cx + sx * 0.08 * scale, cy - 0.36 * scale],
    0.04
  );
}

function sampleMiniSneaker(rng: () => number, cx: number, cy: number, scale: number, isContour: boolean): Pt3 {
  if (isContour) {
    return samplePolyline(rng, [
      { x0: cx - 0.32 * scale, y0: cy - 0.14 * scale, x1: cx + 0.34 * scale, y1: cy - 0.14 * scale },
      { x0: cx + 0.34 * scale, y0: cy - 0.14 * scale, x1: cx + 0.32 * scale, y1: cy - 0.02 * scale },
      { x0: cx + 0.32 * scale, y0: cy - 0.02 * scale, x1: cx + 0.05 * scale, y1: cy + 0.12 * scale },
      { x0: cx + 0.05 * scale, y0: cy + 0.12 * scale, x1: cx - 0.15 * scale, y1: cy + 0.18 * scale },
      { x0: cx - 0.15 * scale, y0: cy + 0.18 * scale, x1: cx - 0.32 * scale, y1: cy + 0.06 * scale },
      { x0: cx - 0.32 * scale, y0: cy + 0.06 * scale, x1: cx - 0.32 * scale, y1: cy - 0.14 * scale },
    ], 0.004);
  }
  return sampleQuad(
    rng,
    [cx - 0.28 * scale, cy + 0.08 * scale],
    [cx + 0.16 * scale, cy + 0.05 * scale],
    [cx + 0.3 * scale, cy - 0.12 * scale],
    [cx - 0.3 * scale, cy - 0.12 * scale],
    0.04
  );
}

/**
 * Generates an RGBA Float32Array of length `texSize * texSize * 4`.
 * 40% of particles (`i % 5 < 2`) are dedicated to sharp silhouette contours & seams.
 */
export function generateTargetBuffer(id: KeyframeId, texSize: number): Float32Array {
  const count = texSize * texSize;
  const out = new Float32Array(count * 4);
  const rng = mulberry32(
    id.split("").reduce((acc, ch) => ((acc * 31) ^ ch.charCodeAt(0)) >>> 0, 2166136261)
  );

  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    const isContour = i % 5 < 2; // 40% contour/seam particles
    let x = 0;
    let y = 0;
    let z = 0;
    let role = 0.0;

    if (id === "act1_thread") {
      const u = i / count;
      const strand = Math.floor(u * 16);
      const t = (u * 16 - strand) * 2 - 1;
      const phase = strand * 0.42;
      x = t * 2.4 + (rng() - 0.5) * 0.08;
      y =
        Math.sin(t * 2.2 + phase) * 0.62 +
        Math.cos(strand * 1.15) * 0.38 +
        (rng() - 0.5) * (isContour ? 0.03 : 0.14);
      z = Math.cos(t * 1.6 + phase) * 0.42 + (rng() - 0.5) * 0.12;
    } else if (id === "act2_cloth") {
      // Exact grid (no jitter) so warp and weft line up into a real weave
      const gx = (i % texSize + 0.5) / texSize;
      const gy = (Math.floor(i / texSize) + 0.5) / texSize;
      const u = gx * 2 - 1;
      const v = gy * 2 - 1;
      if (isContour && rng() < 0.35) {
        // Crisp selvedge borders & top rod hem
        [x, y, z] = samplePolyline(rng, [
          { x0: -1.45, y0: 1.25, x1: 1.45, y1: 1.25 },
          { x0: -1.45, y0: 1.25, x1: -1.35, y1: -1.25 },
          { x0: 1.45, y0: 1.25, x1: 1.35, y1: -1.25 },
          { x0: -1.35, y0: -1.25, x1: 1.35, y1: -1.25 },
        ], 0.006);
        role = 0.85;
      } else {
        x = u * 1.42;
        const sag = (1 - u * u) * 0.14 * (1 - gy);
        y = v * 1.25 - sag;
        z = Math.sin(u * 4.0 + v * 1.4) * 0.12 * (1 - gy * 0.35);
        if (Math.abs(u) > 0.72 || Math.abs(v) > 0.78) role = 0.85;
      }
    } else if (id === "act3_shirt") {
      if (isContour) {
        [x, y, z] = samplePolyline(rng, [
          // Spread collar & V-neck opening
          { x0: -0.22, y0: 0.96, x1: 0.0, y1: 0.76 },
          { x0: 0.22, y0: 0.96, x1: 0.0, y1: 0.76 },
          { x0: -0.22, y0: 0.96, x1: -0.14, y1: 1.04 },
          { x0: 0.22, y0: 0.96, x1: 0.14, y1: 1.04 },
          { x0: -0.14, y0: 1.04, x1: 0.14, y1: 1.04 },
          // Shoulders
          { x0: -0.22, y0: 0.96, x1: -0.62, y1: 0.80 },
          { x0: 0.22, y0: 0.96, x1: 0.62, y1: 0.80 },
          // Left sleeve (angled 32 deg out with wide gap from torso)
          { x0: -0.62, y0: 0.80, x1: -1.04, y1: -0.24 },
          { x0: -1.04, y0: -0.24, x1: -0.80, y1: -0.32 },
          { x0: -0.80, y0: -0.32, x1: -0.48, y1: 0.36 },
          // Right sleeve
          { x0: 0.62, y0: 0.80, x1: 1.04, y1: -0.24 },
          { x0: 1.04, y0: -0.24, x1: 0.80, y1: -0.32 },
          { x0: 0.80, y0: -0.32, x1: 0.48, y1: 0.36 },
          // Torso side seams & curved shirttail hem
          { x0: -0.48, y0: 0.36, x1: -0.46, y1: -0.80 },
          { x0: 0.48, y0: 0.36, x1: 0.46, y1: -0.80 },
          { x0: -0.46, y0: -0.80, x1: 0.0, y1: -0.88 },
          { x0: 0.0, y0: -0.88, x1: 0.46, y1: -0.80 },
          // Center button placket + chest pocket
          { x0: -0.025, y0: 0.76, x1: -0.025, y1: -0.86 },
          { x0: 0.025, y0: 0.76, x1: 0.025, y1: -0.86 },
          { x0: 0.14, y0: 0.46, x1: 0.34, y1: 0.46 },
          { x0: 0.14, y0: 0.46, x1: 0.14, y1: 0.22 },
          { x0: 0.34, y0: 0.46, x1: 0.34, y1: 0.22 },
          { x0: 0.14, y0: 0.22, x1: 0.34, y1: 0.22 },
        ], 0.008);
      } else {
        const p = rng();
        if (p < 0.64) {
          [x, y, z] = sampleQuad(rng, [-0.47, 0.80], [0.47, 0.80], [0.45, -0.82], [-0.45, -0.82], 0.09);
        } else if (p < 0.82) {
          [x, y, z] = sampleQuad(rng, [-0.60, 0.78], [-0.48, 0.38], [-0.81, -0.30], [-1.02, -0.23], 0.06);
        } else {
          [x, y, z] = sampleQuad(rng, [0.48, 0.38], [0.60, 0.78], [1.02, -0.23], [0.81, -0.30], 0.06);
        }
      }
    } else if (id === "act3_trousers") {
      if (isContour) {
        [x, y, z] = samplePolyline(rng, [
          // Structured waistband
          { x0: -0.44, y0: 0.96, x1: 0.44, y1: 0.96 },
          { x0: -0.42, y0: 0.82, x1: 0.42, y1: 0.82 },
          { x0: -0.44, y0: 0.96, x1: -0.42, y1: 0.82 },
          { x0: 0.44, y0: 0.96, x1: 0.42, y1: 0.82 },
          // Center fly & rise
          { x0: 0.0, y0: 0.96, x1: 0.0, y1: 0.34 },
          // Left outer seam, cuff, and separated inner inseam
          { x0: -0.44, y0: 0.82, x1: -0.46, y1: 0.30 },
          { x0: -0.46, y0: 0.30, x1: -0.34, y1: -1.08 },
          { x0: -0.34, y0: -1.08, x1: -0.14, y1: -1.08 },
          { x0: -0.14, y0: -1.08, x1: 0.0, y1: 0.34 },
          // Right outer seam, cuff, and separated inner inseam
          { x0: 0.44, y0: 0.82, x1: 0.46, y1: 0.30 },
          { x0: 0.46, y0: 0.30, x1: 0.34, y1: -1.08 },
          { x0: 0.34, y0: -1.08, x1: 0.14, y1: -1.08 },
          { x0: 0.14, y0: -1.08, x1: 0.0, y1: 0.34 },
          // Vertical center knife-pleat creases
          { x0: -0.24, y0: 0.80, x1: -0.24, y1: -1.06 },
          { x0: 0.24, y0: 0.80, x1: 0.24, y1: -1.06 },
        ], 0.008);
      } else {
        const p = rng();
        if (p < 0.12) {
          [x, y, z] = sampleQuad(rng, [-0.43, 0.95], [0.43, 0.95], [0.42, 0.82], [-0.42, 0.82], 0.06);
        } else if (p < 0.56) {
          [x, y, z] = sampleQuad(rng, [-0.45, 0.82], [-0.02, 0.34], [-0.15, -1.06], [-0.33, -1.06], 0.07);
        } else {
          [x, y, z] = sampleQuad(rng, [0.02, 0.34], [0.45, 0.82], [0.33, -1.06], [0.15, -1.06], 0.07);
        }
      }
    } else if (id === "act3_saree") {
      if (isContour) {
        const segIdx = rng();
        if (segIdx < 0.24) {
          // Choli blouse + short sleeves
          [x, y, z] = samplePolyline(rng, [
            { x0: -0.34, y0: 0.82, x1: -0.14, y1: 0.82 },
            { x0: -0.14, y0: 0.82, x1: 0.0, y1: 0.64 },
            { x0: 0.0, y0: 0.64, x1: 0.14, y1: 0.82 },
            { x0: 0.14, y0: 0.82, x1: 0.34, y1: 0.82 },
            { x0: -0.34, y0: 0.82, x1: -0.58, y1: 0.62 },
            { x0: -0.58, y0: 0.62, x1: -0.48, y1: 0.52 },
            { x0: 0.34, y0: 0.82, x1: 0.58, y1: 0.62 },
            { x0: 0.58, y0: 0.62, x1: 0.48, y1: 0.52 },
            { x0: -0.32, y0: 0.42, x1: 0.32, y1: 0.42 },
          ], 0.007);
        } else if (segIdx < 0.66) {
          // Flared skirt + 7 fan pleats + zari bottom border
          [x, y, z] = samplePolyline(rng, [
            { x0: -0.34, y0: 0.24, x1: 0.34, y1: 0.24 },
            { x0: -0.34, y0: 0.24, x1: -0.56, y1: -1.10 },
            { x0: 0.34, y0: 0.24, x1: 0.56, y1: -1.10 },
            { x0: -0.56, y0: -1.10, x1: 0.56, y1: -1.10 },
            { x0: -0.54, y0: -0.96, x1: 0.54, y1: -0.96 },
            { x0: -0.14, y0: 0.24, x1: -0.22, y1: -1.10 },
            { x0: -0.05, y0: 0.24, x1: -0.07, y1: -1.10 },
            { x0: 0.05, y0: 0.24, x1: 0.07, y1: -1.10 },
            { x0: 0.14, y0: 0.24, x1: 0.22, y1: -1.10 },
          ], 0.007);
          if (y < -0.90) role = 0.85;
        } else {
          // Iconic diagonal pallu sash over left shoulder + free-hanging tail on left
          [x, y, z] = samplePolyline(rng, [
            { x0: 0.34, y0: 0.24, x1: -0.34, y1: 0.84, z0: 0.08, z1: 0.08 },
            { x0: 0.16, y0: 0.24, x1: -0.44, y1: 0.78, z0: 0.08, z1: 0.08 },
            { x0: -0.34, y0: 0.84, x1: -0.84, y1: -0.38, z0: 0.04, z1: -0.04 },
            { x0: -0.44, y0: 0.78, x1: -0.62, y1: -0.44, z0: 0.04, z1: -0.04 },
            { x0: -0.84, y0: -0.38, x1: -0.62, y1: -0.44, z0: -0.04, z1: -0.04 },
          ], 0.007);
          role = 0.85;
        }
      } else {
        const p = rng();
        if (p < 0.2) {
          [x, y, z] = sampleQuad(rng, [-0.34, 0.80], [0.34, 0.80], [0.31, 0.42], [-0.31, 0.42], 0.06);
        } else if (p < 0.72) {
          [x, y, z] = sampleQuad(rng, [-0.34, 0.24], [0.34, 0.24], [0.55, -1.08], [-0.55, -1.08], 0.08);
          if (y < -0.92) role = 0.85;
        } else {
          [x, y, z] = sampleQuad(rng, [-0.42, 0.82], [-0.30, 0.84], [-0.62, -0.42], [-0.82, -0.36], 0.05);
          role = 0.85;
        }
      }
    } else if (id === "act3_jacket") {
      if (isContour) {
        [x, y, z] = samplePolyline(rng, [
          // Bandhgala stand collar
          { x0: -0.18, y0: 0.82, x1: 0.18, y1: 0.82 },
          { x0: -0.18, y0: 0.98, x1: 0.18, y1: 0.98 },
          { x0: -0.18, y0: 0.82, x1: -0.18, y1: 0.98 },
          { x0: 0.18, y0: 0.82, x1: 0.18, y1: 0.98 },
          // Structured shoulders
          { x0: -0.18, y0: 0.82, x1: -0.58, y1: 0.78 },
          { x0: 0.18, y0: 0.82, x1: 0.58, y1: 0.78 },
          // Tailored full sleeves (separated from waist)
          { x0: -0.58, y0: 0.78, x1: -0.90, y1: -0.48 },
          { x0: -0.90, y0: -0.48, x1: -0.68, y1: -0.52 },
          { x0: -0.68, y0: -0.52, x1: -0.44, y1: 0.34 },
          { x0: 0.58, y0: 0.78, x1: 0.90, y1: -0.48 },
          { x0: 0.90, y0: -0.48, x1: 0.68, y1: -0.52 },
          { x0: 0.68, y0: -0.52, x1: 0.44, y1: 0.34 },
          // Suppressed waist -> flared hem + center seam + pockets
          { x0: -0.44, y0: 0.34, x1: -0.40, y1: 0.08 },
          { x0: -0.40, y0: 0.08, x1: -0.48, y1: -0.76 },
          { x0: 0.44, y0: 0.34, x1: 0.40, y1: 0.08 },
          { x0: 0.40, y0: 0.08, x1: 0.48, y1: -0.76 },
          { x0: -0.48, y0: -0.76, x1: 0.48, y1: -0.76 },
          { x0: 0.0, y0: 0.82, x1: 0.0, y1: -0.76 },
          { x0: -0.34, y0: -0.30, x1: -0.14, y1: -0.30 },
          { x0: 0.14, y0: -0.30, x1: 0.34, y1: -0.30 },
        ], 0.007);
        if (y > 0.82) role = 0.85;
      } else {
        const p = rng();
        if (p < 0.62) {
          [x, y, z] = sampleQuad(rng, [-0.45, 0.80], [0.45, 0.80], [0.47, -0.74], [-0.47, -0.74], 0.09);
        } else if (p < 0.81) {
          [x, y, z] = sampleQuad(rng, [-0.56, 0.76], [-0.45, 0.36], [-0.69, -0.50], [-0.88, -0.46], 0.06);
        } else {
          [x, y, z] = sampleQuad(rng, [0.45, 0.36], [0.56, 0.76], [0.88, -0.46], [0.69, -0.50], 0.06);
        }
      }
    } else if (id === "act4_frame") {
      const q = i % 4;
      if (q === 0) {
        [x, y, z] = sampleMiniShirt(rng, -0.78, 0.46, 0.72, isContour);
        role = 0.15;
      } else if (q === 1) {
        [x, y, z] = sampleMiniTrousers(rng, -0.78, -0.32, 0.74, isContour);
        role = 0.32;
      } else if (q === 2) {
        [x, y, z] = sampleMiniSneaker(rng, -0.78, -0.92, 0.78, isContour);
        role = 0.48;
      } else if (rng() < 0.65) {
        [x, y, z] = samplePolyline(rng, [
          { x0: -1.48, y0: 1.12, x1: -0.08, y1: 1.12 },
          { x0: -1.48, y0: -1.16, x1: -0.08, y1: -1.16 },
          { x0: -1.48, y0: 1.12, x1: -1.48, y1: -1.16 },
          { x0: -0.08, y0: 1.12, x1: -0.08, y1: -1.16 },
        ], 0.006);
      } else {
        [x, y, z] = sampleEllipseContour(rng, -0.28, 0.04, 0.11, 0.11);
        role = 0.68;
      }
    } else if (id === "act4_grid") {
      const q = i % 4;
      const centers: Array<[number, number, number]> = [
        [0.42, 0.50, 0.15],
        [1.30, 0.50, 0.32],
        [0.42, -0.48, 0.48],
        [1.30, -0.48, 0.68],
      ];
      const [cx, cy, rTag] = centers[q];
      role = rTag;
      if (isContour && rng() < 0.25) {
        // Card frame
        [x, y, z] = samplePolyline(rng, [
          { x0: cx - 0.36, y0: cy + 0.38, x1: cx + 0.36, y1: cy + 0.38 },
          { x0: cx - 0.36, y0: cy - 0.38, x1: cx + 0.36, y1: cy - 0.38 },
          { x0: cx - 0.36, y0: cy + 0.38, x1: cx - 0.36, y1: cy - 0.38 },
          { x0: cx + 0.36, y0: cy + 0.38, x1: cx + 0.36, y1: cy - 0.38 },
        ], 0.005);
      } else if (q === 0) {
        [x, y, z] = sampleMiniShirt(rng, cx, cy, 0.66, isContour);
      } else if (q === 1) {
        [x, y, z] = sampleMiniTrousers(rng, cx, cy, 0.68, isContour);
      } else if (q === 2) {
        [x, y, z] = sampleMiniSneaker(rng, cx, cy, 0.72, isContour);
      } else {
        // Missing wristwatch outline (hollow circle + strap)
        if (rng() < 0.6) {
          [x, y, z] = sampleEllipseContour(rng, cx, cy, 0.14, 0.14);
        } else {
          [x, y, z] = samplePolyline(rng, [
            { x0: cx - 0.06, y0: cy + 0.14, x1: cx - 0.06, y1: cy + 0.28 },
            { x0: cx + 0.06, y0: cy + 0.14, x1: cx + 0.06, y1: cy + 0.28 },
            { x0: cx - 0.06, y0: cy - 0.14, x1: cx - 0.06, y1: cy - 0.28 },
            { x0: cx + 0.06, y0: cy - 0.14, x1: cx + 0.06, y1: cy - 0.28 },
          ], 0.004);
        }
      }
    } else if (id === "act5_twin1" || id === "act5_twin2" || id === "act5_twin3") {
      // Clearly human-shaped, organic faceless thread figure (head, neck, sloped shoulders, tapered waist, separated arms & legs)
      const part = rng();
      if (part < 0.09) {
        // Smooth faceless head & neck
        if (isContour || rng() < 0.55) {
          [x, y, z] = sampleOvoid(rng, 0, 1.09, 0, 0.105, 0.135, 0.115);
        } else {
          [x, y, z] = sampleQuad(rng, [-0.045, 0.96], [0.045, 0.96], [0.058, 0.82], [-0.058, 0.82], 0.04);
        }
      } else if (part < 0.24) {
        // Two clearly separated arms & forearms posed outside waist
        const sx = rng() < 0.5 ? -1 : 1;
        if (isContour) {
          [x, y, z] = samplePolyline(rng, [
            { x0: sx * 0.31, y0: 0.78, x1: sx * 0.46, y1: 0.30 },
            { x0: sx * 0.46, y0: 0.30, x1: sx * 0.41, y1: -0.14 },
            { x0: sx * 0.26, y0: 0.54, x1: sx * 0.37, y1: 0.28 },
            { x0: sx * 0.37, y0: 0.28, x1: sx * 0.35, y1: -0.14 },
          ], 0.006);
        } else {
          [x, y, z] = sampleQuad(
            rng,
            [sx * 0.27, 0.76],
            [sx * 0.33, 0.78],
            [sx * 0.45, -0.12],
            [sx * 0.36, -0.12],
            0.05
          );
        }
      } else if (part < 0.58) {
        // Dressed organic upper torso (sloped shoulders -> chest -> tapered waist -> hips)
        if (id === "act5_twin3") {
          [x, y, z] = isContour
            ? samplePolyline(rng, [
                { x0: -0.06, y0: 0.84, x1: -0.32, y1: 0.78 },
                { x0: 0.06, y0: 0.84, x1: 0.32, y1: 0.78 },
                { x0: -0.26, y0: 0.76, x1: -0.20, y1: 0.28 },
                { x0: -0.20, y0: 0.28, x1: -0.24, y1: 0.08 },
                { x0: 0.26, y0: 0.76, x1: 0.20, y1: 0.28 },
                { x0: 0.20, y0: 0.28, x1: 0.24, y1: 0.08 },
                { x0: 0.22, y0: 0.10, x1: -0.30, y1: 0.79, z0: 0.06, z1: 0.06 },
                { x0: -0.30, y0: 0.79, x1: -0.56, y1: -0.28, z0: 0.04, z1: -0.04 },
              ], 0.007)
            : sampleQuad(rng, [-0.26, 0.76], [0.26, 0.76], [0.22, 0.10], [-0.22, 0.10], 0.07);
          if (x < -0.24) role = 0.85;
        } else {
          const hemY = id === "act5_twin2" ? -0.24 : 0.04;
          [x, y, z] = isContour
            ? samplePolyline(rng, [
                // Sloped shoulders & collar V-neck
                { x0: -0.06, y0: 0.85, x1: -0.32, y1: 0.78 },
                { x0: 0.06, y0: 0.85, x1: 0.32, y1: 0.78 },
                { x0: -0.06, y0: 0.85, x1: 0.0, y1: 0.71 },
                { x0: 0.06, y0: 0.85, x1: 0.0, y1: 0.71 },
                // Tapered torso side seams (chest -> waist -> hem)
                { x0: -0.26, y0: 0.75, x1: -0.20, y1: 0.32 },
                { x0: -0.20, y0: 0.32, x1: -0.24, y1: hemY },
                { x0: 0.26, y0: 0.75, x1: 0.20, y1: 0.32 },
                { x0: 0.20, y0: 0.32, x1: 0.24, y1: hemY },
                { x0: -0.24, y0: hemY, x1: 0.24, y1: hemY },
              ], 0.007)
            : sampleQuad(rng, [-0.26, 0.75], [0.26, 0.75], [0.23, hemY], [-0.23, hemY], 0.08);
          if (id === "act5_twin2" && y > 0.76) role = 0.85;
        }
      } else {
        // Lower silhouette + distinct separated legs & feet
        if (id === "act5_twin3") {
          [x, y, z] = isContour
            ? samplePolyline(rng, [
                { x0: -0.24, y0: 0.08, x1: -0.36, y1: -1.16 },
                { x0: 0.24, y0: 0.08, x1: 0.36, y1: -1.16 },
                { x0: -0.36, y0: -1.16, x1: 0.36, y1: -1.16 },
                { x0: -0.05, y0: 0.08, x1: -0.07, y1: -1.16 },
                { x0: 0.05, y0: 0.08, x1: 0.07, y1: -1.16 },
              ], 0.007)
            : sampleQuad(rng, [-0.24, 0.08], [0.24, 0.08], [0.35, -1.15], [-0.35, -1.15], 0.07);
          if (y < -0.96) role = 0.85;
        } else {
          const sx = rng() < 0.5 ? -1 : 1;
          const topLegY = id === "act5_twin2" ? -0.20 : 0.04;
          if (isContour) {
            [x, y, z] = samplePolyline(rng, [
              { x0: sx * 0.24, y0: topLegY, x1: sx * 0.20, y1: -1.16 },
              { x0: sx * 0.04, y0: -0.10, x1: sx * 0.09, y1: -1.16 },
              { x0: sx * 0.09, y0: -1.16, x1: sx * 0.22, y1: -1.24 },
              { x0: sx * 0.20, y0: -1.16, x1: sx * 0.22, y1: -1.24 },
            ], 0.006);
          } else {
            [x, y, z] = sampleQuad(
              rng,
              [sx * 0.05, topLegY],
              [sx * 0.23, topLegY],
              [sx * 0.19, -1.16],
              [sx * 0.09, -1.16],
              0.06
            );
          }
          if (id === "act5_twin2") role = 0.85;
        }
      }
    } else {
      // act6_ring
      const theta = rng() * Math.PI * 2;
      const band = isContour ? (rng() - 0.5) * 0.04 : (rng() - 0.5) * 0.24;
      const r = 1.24 + band + Math.sin(theta * 3) * 0.03;
      x = Math.cos(theta) * r;
      y = Math.sin(theta) * r;
      z = (rng() - 0.5) * 0.16 + Math.cos(theta * 2) * 0.05;
      if (i % 16 === 0) role = 0.25;
    }

    out[idx] = x;
    out[idx + 1] = y;
    out[idx + 2] = z;
    out[idx + 3] = role;
  }

  return out;
}
