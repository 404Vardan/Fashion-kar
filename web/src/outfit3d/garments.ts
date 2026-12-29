import * as THREE from "three";
import { ARMS, DEPTH, LEGS, latheY, limbGeometry, torsoR, type Folds } from "./body";
import { fabricKind, makeFabric } from "./fabric";

/**
 * Garments built from closet attributes alone: category decides the cut (hem, sleeve, flare,
 * open front), fit loosens it, colour/pattern/photo decide the fabric. Every taxonomy category
 * maps to a shape, so any closet item can be worn without a 3D asset.
 */

export interface OutfitPiece {
  id: string;
  slot: string;
  category: string;
  fit?: string | null;
  pattern?: string | null;
  primary_color: { hex: string; name?: string };
  cutout_url?: string | null;
}

export interface GarmentUniforms {
  uTime: { value: number };
  uReveal: { value: number }; // world y above which the garment is shown (drapes on top-down)
  uSwayFrom: { value: number }; // fabric below this y swings
  uSway: { value: number };
}

const LOOSE: Record<string, number> = { slim: 0.004, regular: 0.014, relaxed: 0.026, oversized: 0.042, unknown: 0.014 };

/** Inject drape-on reveal (with a gold seam at the edge) and hem sway into a material. */
function animate(mat: THREE.MeshPhysicalMaterial, u: GarmentUniforms): THREE.MeshPhysicalMaterial {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uTime, uSwayFrom, uSway;
varying float vWy;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float low = max(0.0, uSwayFrom - transformed.y);
float ang = atan(transformed.x, transformed.z);
transformed.x += low * uSway * (sin(uTime * 1.3) * 0.05 + sin(ang * 3.0 + uTime * 2.1) * 0.025);
transformed.z += low * uSway * sin(uTime * 1.1 + ang * 2.0) * 0.03;
vWy = (modelMatrix * vec4(transformed, 1.0)).y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uReveal;
varying float vWy;`
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
if (vWy < uReveal) discard;
float seam = 1.0 - smoothstep(0.0, 0.012, vWy - uReveal);
gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.82, 0.45), seam * step(0.001, 1.9 - uReveal));
// inside of the garment (seen through the neck or hem) sits in shadow, like real cloth
if (!gl_FrontFacing) gl_FragColor.rgb *= 0.55;`
      );
  };
  return mat;
}

function topProfile(hem: number, loose: number, flareTo = 0, neck = 1.52, hang = 0.5): [number, number][] {
  const pts: [number, number][] = [];
  const top = neck;
  for (let y = top; y >= hem - 1e-6; y -= 0.01) {
    const body = torsoR(y);
    // below the chest, loose cloth falls straight instead of following the waist in
    const line = 0.194 - Math.max(0, 1.34 - y) * 0.05;
    const d = line - body;
    const soft = 0.5 * (d + Math.sqrt(d * d + 0.0001)) - 0.005;
    const w = Math.min(1, Math.max(0, (1.34 - y) / 0.1));
    const fall = body + Math.max(0, soft) * w * w * (3 - 2 * w);
    const ease = Math.min(1, Math.max(0, (1.46 - y) / 0.16)); // ease looseness in below the shoulder
    let r = body + (fall - body) * hang + 0.012 + loose * (0.45 + 0.55 * ease * ease * (3 - 2 * ease));
    if (y < 0.95) {
      // below the hips the cloth hangs straight round both legs, then flares
      const k = (0.95 - y) / Math.max(0.01, 0.95 - hem);
      r = Math.max(r, 0.2 + loose) + flareTo * k * k;
    }
    pts.push([y, r]);
  }
  pts.push([hem, pts[pts.length - 1][1] + 0.004]);
  return pts;
}

function sleeves(mat: THREE.Material, len: number, widen: number, loose: number): THREE.Mesh[] {
  if (len <= 0) return [];
  return ARMS.map((a) => {
    // snug at the shoulder seam, easing out down the arm; long sleeves bunch a little at the cuff
    const g = limbGeometry(
      a,
      (t, r) => r * (1.12 + Math.min(1, t / 0.2) * 0.18 + widen * t) + 0.008 + loose * 0.6 * Math.min(1, t / 0.2),
      0.03,
      len,
      32,
      len > 0.5 ? { amp: 0.004 + loose * 0.08, from: 0.35, count: 6 } : undefined
    );
    return new THREE.Mesh(g, mat);
  });
}

function legs(mat: THREE.Material, len: number, shape: (t: number, r: number) => number, folds?: Folds): THREE.Mesh[] {
  return LEGS.map((l) => new THREE.Mesh(limbGeometry(l, shape, 0.02, len, 32, folds), mat));
}

/** Waistband-to-crotch part of trousers/shorts, hugging the hips. */
function seat(mat: THREE.Material, waist: number, loose: number): THREE.Mesh {
  const pts: [number, number][] = [];
  for (let y = waist; y >= 0.86; y -= 0.01) pts.push([y, torsoR(Math.max(y, 0.9)) + 0.012 + loose]);
  pts.push([0.84, 0.17 + loose]);
  return new THREE.Mesh(latheY(pts), mat);
}

/**
 * A strip of cloth along a curve, lying on the body. `pleats` gathers it into lengthwise folds
 * (how a dupatta or pallu really sits), which also breaks up the flat sheen of a plain strip.
 */
function ribbon(curve: THREE.Curve<THREE.Vector3>, width: number, mat: THREE.Material, twist = 0, pleats = 0): THREE.Mesh {
  const n = 120;
  const cols = pleats > 0 ? 14 : 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const side = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    // lie flat on the body: width runs across the path, perpendicular to the outward normal
    const out = new THREE.Vector3(p.x, p.y > 1.45 ? (p.y - 1.4) * 2 : 0, p.z / DEPTH).normalize();
    side.crossVectors(tan, out).normalize();
    side.applyAxisAngle(tan, twist * Math.sin(t * Math.PI));
    const norm = new THREE.Vector3().crossVectors(side, tan).normalize();
    if (norm.dot(out) < 0) norm.negate();
    // cloth gathers where it rests on the shoulder and spreads where it hangs free
    const gather = pleats > 0 ? 0.55 + 0.45 * Math.min(1, Math.abs(p.y - 1.5) / 0.25) : 1;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols - 0.5;
      const fold = pleats > 0 ? Math.sin((u + 0.5) * Math.PI * pleats + t * 3) * 0.006 * gather + 0.004 : Math.sin(t * 40) * 0.003;
      const w = width * gather * u;
      pos.push(p.x + side.x * w + norm.x * fold, p.y + side.y * w + norm.y * fold, p.z + side.z * w + norm.z * fold);
      uv.push(u + 0.5, t);
    }
    if (i < n)
      for (let c = 0; c < cols; c++) {
        const a = i * (cols + 1) + c;
        const b = a + cols + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

const ring = (y: number, r: number, tube: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 64), mat);
  m.rotation.x = Math.PI / 2;
  m.scale.set(1, DEPTH, 1);
  m.position.y = y;
  return m;
};

function plain(hex: string, rough = 0.6, metal = 0): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, metalness: metal });
}

export interface BuiltGarment {
  group: THREE.Group;
  uniforms: GarmentUniforms;
  /** layer: inner pieces first so outer ones sit on top */
  layer: number;
}

export function buildGarment(piece: OutfitPiece): BuiltGarment {
  const u: GarmentUniforms = {
    uTime: { value: 0 },
    uReveal: { value: 2.0 },
    uSwayFrom: { value: 0 },
    uSway: { value: 0 },
  };
  const cat = piece.category;
  const loose = LOOSE[piece.fit || "unknown"] ?? LOOSE.unknown;
  const hex = piece.primary_color.hex || "#cccccc";
  const fabric = (repeat: [number, number] = [2, 1]) =>
    animate(
      makeFabric({ hex, pattern: piece.pattern || "solid", cutoutUrl: piece.cutout_url, kind: fabricKind(cat) }, repeat),
      u
    );
  const meshes: THREE.Object3D[] = [];
  let layer = 1;

  switch (piece.slot) {
    case "top": {
      const spec: Record<string, { hem: number; sleeve: number; widen?: number; flare?: number; neck?: number }> = {
        shirt: { hem: 0.94, sleeve: 0.97 },
        t_shirt: { hem: 0.95, sleeve: 0.3, widen: 0.4 },
        polo: { hem: 0.95, sleeve: 0.3, widen: 0.3 },
        blouse: { hem: 0.99, sleeve: 0.55, widen: 0.5 },
        crop_top: { hem: 1.15, sleeve: 0 },
        sweater: { hem: 0.93, sleeve: 1.0 },
        hoodie: { hem: 0.92, sleeve: 1.0 },
        kurta: { hem: 0.5, sleeve: 0.75, flare: 0.07 },
        short_kurti: { hem: 0.74, sleeve: 0.55, flare: 0.04 },
        choli: { hem: 1.2, sleeve: 0.25 },
      };
      const s = spec[cat] || spec.shirt;
      const mat = fabric([2, s.hem < 0.8 ? 1 : 0.6]);
      const fitted = ["blouse", "crop_top", "choli"].includes(cat) || piece.fit === "slim";
      const hang = fitted ? 0.15 : piece.fit === "oversized" || cat === "hoodie" || cat === "sweater" ? 1 : 0.65;
      const folds: Folds | undefined = fitted
        ? undefined
        : { amp: s.hem < 0.8 ? 0.012 : 0.004 + loose * 0.1, from: s.hem < 0.8 ? 1.0 : 1.2, count: s.hem < 0.8 ? 11 : 8 };
      meshes.push(new THREE.Mesh(latheY(topProfile(s.hem, loose, s.flare || 0, s.neck, hang), 0, 96, folds), mat));
      meshes.push(...sleeves(mat, s.sleeve, s.widen || 0.1, loose));
      if (["shirt", "polo"].includes(cat)) meshes.push(ring(1.535, 0.062, 0.012, mat));
      if (cat === "hoodie") {
        // hood resting down on the back, and drawstrings
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.12, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.6), mat);
        hood.scale.set(1.05, 0.55, 0.75);
        hood.position.set(0, 1.47, -0.1);
        hood.rotation.x = -2.2;
        meshes.push(hood, ring(1.53, 0.075, 0.02, mat));
        const cord = plain("#f2efe8", 0.7);
        for (const sx of [-0.03, 0.03]) {
          const c = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.16, 6), cord);
          c.position.set(sx, 1.42, (torsoR(1.42) + loose + 0.03) * DEPTH);
          meshes.push(c);
        }
      }
      if (s.hem < 0.8) {
        u.uSwayFrom.value = 0.9;
        u.uSway.value = 1;
      }
      layer = 2;
      break;
    }
    case "bottom": {
      const mat = fabric([2, 1]);
      if (cat === "skirt" || cat === "lehenga_skirt") {
        const hem = cat === "skirt" ? 0.56 : 0.04;
        const flare = cat === "skirt" ? 0.09 : 0.32;
        const pts: [number, number][] = [];
        for (let y = 1.1; y >= hem - 1e-6; y -= 0.01) {
          const k = Math.max(0, (0.98 - y) / (0.98 - hem));
          pts.push([y, Math.max(torsoR(Math.max(y, 0.92)) + 0.014 + loose, 0.2) + flare * Math.pow(k, 1.4)]);
        }
        const folds: Folds = cat === "skirt" ? { amp: 0.014, from: 0.95, count: 10 } : { amp: 0.04, from: 0.95, count: 16 };
        meshes.push(new THREE.Mesh(latheY(pts, 0, 128, folds), mat));
        u.uSwayFrom.value = 0.9;
        u.uSway.value = cat === "lehenga_skirt" ? 1.4 : 1;
      } else {
        const len = cat === "shorts" ? 0.36 : cat === "pyjama" || cat === "churidar" ? 1.0 : 0.97;
        const shape: Record<string, (t: number, r: number) => number> = {
          jeans: (_t, r) => r * 1.1 + 0.01 + loose * 0.6,
          leggings: (_t, r) => r * 1.03 + 0.004,
          churidar: (t, r) => r * 1.06 + 0.006 + (t > 0.8 ? Math.sin(t * 90) * 0.003 : 0),
          palazzo: (t, r) => Math.max(r * 1.25, 0.08 + t * 0.08) + loose,
          salwar: (t) => 0.105 + Math.sin(Math.min(1, t) * Math.PI * 0.9) * 0.03 - Math.pow(t, 6) * 0.07 + loose,
          dhoti_pants: (t, r) => r * 1.2 + 0.05 * (1 - t) + 0.01 + loose,
          joggers: (t, r) => r * 1.3 + 0.012 + loose - (t > 0.93 ? 0.012 : 0),
          cargo_pants: (_t, r) => r * 1.45 + 0.014 + loose,
        };
        const f = shape[cat] || ((_t: number, r: number) => r * 1.3 + 0.012 + loose);
        const tight = cat === "leggings" || cat === "churidar";
        const legFolds: Folds | undefined = tight
          ? undefined
          : { amp: cat === "palazzo" || cat === "salwar" ? 0.012 : 0.003 + loose * 0.06, from: 0.55, count: 7 };
        meshes.push(seat(mat, cat === "jeans" ? 1.04 : 1.08, loose), ...legs(mat, len, f, legFolds));
        if (cat === "cargo_pants") {
          for (const l of LEGS) {
            const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.09), mat);
            pocket.position.set(l.from.x * 1.9 + Math.sign(l.from.x) * 0.06, 0.62, 0.0);
            meshes.push(pocket);
          }
        }
        if (cat === "palazzo" || cat === "salwar") {
          u.uSwayFrom.value = 0.6;
          u.uSway.value = 0.6;
        }
      }
      layer = 1;
      break;
    }
    case "one_piece": {
      const mat = fabric([3, 1]);
      if (cat === "jumpsuit") {
        meshes.push(
          new THREE.Mesh(latheY(topProfile(0.9, loose)), mat),
          ...legs(mat, 0.97, (_t, r) => r * 1.35 + 0.012 + loose, { amp: 0.005, from: 0.5, count: 7 })
        );
        meshes.push(...sleeves(mat, 0.3, 0.3, loose));
      } else if (cat === "saree") {
        // fitted blouse, pleated drape to the floor, pallu over the left shoulder
        const bc = new THREE.Color(hex);
        const hsl = { h: 0, s: 0, l: 0 };
        bc.getHSL(hsl);
        bc.setHSL(hsl.h, Math.min(1, hsl.s * 0.9), Math.min(0.75, Math.max(0.32, hsl.l * 0.85)));
        const blouse = animate(makeFabric({ hex: `#${bc.getHexString()}`, pattern: "embroidered", kind: "silk" }, [2, 0.5]), u);
        meshes.push(new THREE.Mesh(latheY(topProfile(1.2, 0.002)), blouse), ...sleeves(blouse, 0.22, 0.2, 0));
        const pts: [number, number][] = [];
        for (let y = 1.1; y >= 0.03; y -= 0.01) {
          const k = Math.max(0, (0.98 - y) / 0.95);
          pts.push([y, Math.max(torsoR(Math.max(y, 0.92)) + 0.016, 0.2) + 0.05 * k * k]);
        }
        // the front pleats: many tight folds that open towards the floor
        meshes.push(new THREE.Mesh(latheY(pts, 0, 160, { amp: 0.018, from: 0.9, count: 22 }), mat));
        const pallu = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.17, 1.02, 0.15),
          new THREE.Vector3(0.02, 1.25, 0.16),
          new THREE.Vector3(-0.13, 1.46, 0.1),
          new THREE.Vector3(-0.17, 1.48, -0.05),
          new THREE.Vector3(-0.2, 1.2, -0.17),
          new THREE.Vector3(-0.22, 0.75, -0.2),
        ]);
        meshes.push(ribbon(pallu, 0.24, mat, 0.15, 9));
        u.uSwayFrom.value = 0.8;
        u.uSway.value = 0.8;
      } else {
        const hem = cat === "ethnic_gown" ? 0.03 : 0.58;
        const folds: Folds = cat === "ethnic_gown" ? { amp: 0.035, from: 0.95, count: 16 } : { amp: 0.016, from: 0.98, count: 11 };
        meshes.push(new THREE.Mesh(latheY(topProfile(hem, loose, cat === "ethnic_gown" ? 0.3 : 0.1), 0, 128, folds), mat));
        meshes.push(...sleeves(mat, cat === "ethnic_gown" ? 0.95 : 0.22, 0.3, loose));
        u.uSwayFrom.value = 0.9;
        u.uSway.value = 1.2;
      }
      layer = 2;
      break;
    }
    case "outer": {
      const spec: Record<string, { hem: number; sleeve: number; gap: number }> = {
        jacket: { hem: 0.95, sleeve: 0.97, gap: 0.5 },
        blazer: { hem: 0.88, sleeve: 0.97, gap: 0.65 },
        coat: { hem: 0.42, sleeve: 1.0, gap: 0.45 },
        cardigan: { hem: 0.9, sleeve: 1.0, gap: 0.55 },
        sherwani: { hem: 0.4, sleeve: 1.0, gap: 0 },
        nehru_jacket: { hem: 0.9, sleeve: 0, gap: 0 },
        bandhgala: { hem: 0.9, sleeve: 1.0, gap: 0 },
      };
      const s = spec[cat] || spec.jacket;
      const mat = fabric([2, 1]);
      const extra = loose + 0.026;
      const folds: Folds | undefined = s.hem < 0.6 ? { amp: 0.012, from: 0.95, count: 9 } : undefined;
      meshes.push(new THREE.Mesh(latheY(topProfile(s.hem, extra, s.hem < 0.6 ? 0.08 : 0, 1.5), s.gap, 96, folds), mat));
      meshes.push(...sleeves(mat, s.sleeve, 0.12, extra + 0.006));
      if (s.gap === 0) {
        // closed Indian collars: a stand-up band and a column of buttons
        meshes.push(ring(1.53, 0.064, 0.016, mat));
        const btn = plain("#d8b45a", 0.3, 0.9);
        for (let i = 0; i < 6; i++) {
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), btn);
          const y = 1.46 - i * 0.075;
          b.position.set(0, y, (torsoR(y) + extra + 0.016) * DEPTH);
          meshes.push(b);
        }
      } else {
        // lapels: turned-back fabric either side of the opening
        for (const sgn of [-1, 1]) {
          const lapel = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.05 * sgn, 1.52, (torsoR(1.5) + extra + 0.006) * DEPTH),
            new THREE.Vector3(0.09 * sgn, 1.38, (torsoR(1.38) + extra + 0.008) * DEPTH),
            new THREE.Vector3(0.06 * sgn, 1.2, (torsoR(1.2) + extra + 0.008) * DEPTH),
          ]);
          meshes.push(ribbon(lapel, 0.045, mat, 0));
        }
      }
      if (s.hem < 0.6) {
        u.uSwayFrom.value = 0.9;
        u.uSway.value = 0.6;
      }
      layer = 3;
      break;
    }
    case "footwear": {
      const leather = fabricKind(cat) === "leather";
      const mat = animate(
        makeFabric({ hex, pattern: cat === "juttis" ? "embroidered" : "solid", kind: leather ? "leather" : "cotton" }, [1, 1]),
        u
      );
      const sole = plain(cat === "sneakers" ? "#f4f1ea" : "#2a211c", 0.8);
      for (const l of LEGS) {
        const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.056, 28, 18), mat);
        const heel = cat === "heels" ? 0.05 : 0;
        shoe.scale.set(0.9, cat === "kolhapuris" || cat === "sandals" ? 0.32 : 0.62, 2.15);
        shoe.position.set(l.to.x, 0.034 + heel * 0.5, 0.05);
        shoe.rotation.x = heel ? -0.25 : 0;
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.014, 0.25), sole);
        s.position.set(l.to.x, 0.007, 0.05);
        meshes.push(shoe, s);
        if (heel) {
          const h = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, heel, 10), sole);
          h.position.set(l.to.x, heel / 2, -0.05);
          meshes.push(h);
        }
        if (cat === "boots") meshes.push(new THREE.Mesh(limbGeometry(l, (_t, r) => r * 1.25 + 0.01, 0.72, 1.0), mat));
      }
      layer = 0;
      break;
    }
    case "accessory": {
      const mat = fabric([1, 3]);
      if (cat === "dupatta" || cat === "scarf") {
        const long = cat === "dupatta";
        // a soft U across the chest, over both shoulders, ends falling down the back
        const z = (y: number, out = 0.03) => (torsoR(y) + out) * DEPTH;
        const drape = long
          ? new THREE.CatmullRomCurve3([
              new THREE.Vector3(0.15, 0.62, -z(1.0, 0.06)),
              new THREE.Vector3(0.17, 1.15, -z(1.15, 0.05)),
              new THREE.Vector3(0.155, 1.43, -0.085),
              new THREE.Vector3(0.15, 1.475, 0.0),
              new THREE.Vector3(0.14, 1.42, z(1.42, 0.03)),
              new THREE.Vector3(0.09, 1.26, z(1.26, 0.05)),
              new THREE.Vector3(0.0, 1.17, z(1.17, 0.06)),
              new THREE.Vector3(-0.09, 1.26, z(1.26, 0.05)),
              new THREE.Vector3(-0.14, 1.42, z(1.42, 0.03)),
              new THREE.Vector3(-0.15, 1.475, 0.0),
              new THREE.Vector3(-0.155, 1.43, -0.085),
              new THREE.Vector3(-0.17, 1.15, -z(1.15, 0.05)),
              new THREE.Vector3(-0.15, 0.62, -z(1.0, 0.06)),
            ])
          : new THREE.CatmullRomCurve3([
              new THREE.Vector3(0.05, 1.22, z(1.22, 0.04)),
              new THREE.Vector3(0.07, 1.42, z(1.42, 0.03)),
              new THREE.Vector3(0.08, 1.55, 0.06),
              new THREE.Vector3(0.0, 1.57, -0.075),
              new THREE.Vector3(-0.08, 1.55, 0.06),
              new THREE.Vector3(-0.04, 1.44, z(1.44, 0.035)),
              new THREE.Vector3(-0.02, 1.25, z(1.25, 0.045)),
            ]);
        meshes.push(ribbon(drape, long ? 0.16 : 0.1, mat, 0, long ? 7 : 4));
        u.uSwayFrom.value = 1.2;
        u.uSway.value = 0.5;
      } else if (cat === "belt") {
        meshes.push(ring(1.04, torsoR(1.04) + 0.03, 0.014, plain(hex, 0.45)));
        const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.01), plain("#d4af5a", 0.25, 1));
        buckle.position.set(0, 1.04, (torsoR(1.04) + 0.045) * DEPTH);
        meshes.push(buckle);
      } else if (cat === "cap") {
        const c = new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat);
        c.position.set(0, 1.77, 0.004);
        c.scale.set(0.9, 0.85, 1);
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.006, 24, 1, false, -Math.PI / 2, Math.PI), mat);
        brim.position.set(0, 1.775, 0.07);
        meshes.push(c, brim);
      } else if (cat === "sunglasses") {
        const lens = plain("#111111", 0.1, 0.6);
        for (const s of [-1, 1]) {
          const l = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 10), lens);
          l.scale.set(1.2, 0.8, 0.4);
          l.position.set(0.035 * s, 1.75, 0.092);
          meshes.push(l);
        }
      } else if (cat === "watch") {
        const w = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 8, 24), plain(hex, 0.3, 0.7));
        w.position.copy(ARMS[0].to).add(new THREE.Vector3(0.003, 0.05, 0));
        w.rotation.x = Math.PI / 2;
        meshes.push(w);
      } else if (cat === "tie") {
        const t = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 1.52, 0.135),
          new THREE.Vector3(0, 1.35, 0.16),
          new THREE.Vector3(0, 1.12, 0.13),
        ]);
        meshes.push(ribbon(t, 0.06, mat));
      } else {
        // jewellery: a gold necklace with a pendant
        const gold = plain("#d8b45a", 0.25, 1);
        const n = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.006, 8, 48), gold);
        n.position.set(0, 1.47, 0.05);
        n.rotation.x = Math.PI / 2 - 0.5;
        const p = new THREE.Mesh(new THREE.OctahedronGeometry(0.02), plain(hex === "#cccccc" ? "#b0204a" : hex, 0.2, 0.3));
        p.position.set(0, 1.39, 0.125);
        meshes.push(n, p);
      }
      layer = 4;
      break;
    }
    case "bag": {
      const mat = fabric([1, 1]);
      const size: Record<string, [number, number, number]> = {
        backpack: [0.26, 0.34, 0.12],
        tote: [0.28, 0.3, 0.08],
        handbag: [0.22, 0.16, 0.08],
        sling_bag: [0.18, 0.13, 0.06],
        potli: [0.12, 0.15, 0.12],
      };
      const [w, h, d] = size[cat] || size.handbag;
      const bag = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
        cat === "potli" ? new THREE.SphereGeometry(0.075, 24, 16) : new THREE.BoxGeometry(w, h, d, 4, 4, 4),
        mat
      );
      if (cat === "backpack") bag.position.set(0, 1.18, -0.21);
      else bag.position.set(0.34, 0.74, 0.03);
      if (cat === "potli") bag.scale.set(1, 1.15, 1);
      meshes.push(bag);
      layer = 5;
      break;
    }
    default:
      break;
  }

  const group = new THREE.Group();
  group.name = `${piece.slot}:${cat}`;
  for (const m of meshes) {
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return { group, uniforms: u, layer };
}

export function disposeGroup(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const mm = mat as THREE.MeshPhysicalMaterial;
      mm.map?.dispose(); // weave normal maps are shared and stay cached
      mm.dispose();
    }
  });
}

/** One garment per slot (last chosen wins); a one-piece and top/bottom replace each other. */
export function dressable(pieces: OutfitPiece[]): OutfitPiece[] {
  const bySlot = new Map<string, OutfitPiece>();
  const order = pieces.map((p) => p.slot);
  for (const p of pieces) bySlot.set(p.slot, p);
  if (bySlot.has("one_piece")) {
    if (order.lastIndexOf("one_piece") > Math.max(order.lastIndexOf("top"), order.lastIndexOf("bottom"))) {
      bySlot.delete("top");
      bySlot.delete("bottom");
    } else bySlot.delete("one_piece");
  }
  return [...bySlot.values()];
}
