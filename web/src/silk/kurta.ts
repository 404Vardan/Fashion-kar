import * as THREE from "three";

/**
 * A kurta modelled in code for the "three colourways" section: a lathe-turned body with a flared
 * hem, two three-quarter sleeves, shot-silk shading, a zari border at the hem, cuffs and neck,
 * a gold placket and scattered chikankari butis. It takes the stage's live colourway, so it
 * changes colour with the cards, and sways as if on a slowly turning form.
 */

const KURTA_VERT = /* glsl */ `
uniform float uTime, uWind, uFlare;
varying vec2 vUv;
varying vec3 vN, vPos, vTan;
varying float vWorldY;

void main() {
  vUv = uv;
  vec3 p = position;
  // Lower fabric moves more: a slow swing plus a ripple that runs round the hem
  float low = pow(1.0 - uv.y, 2.0) * uFlare;
  float ang = atan(p.x, p.z);
  float swing = sin(uTime * 1.1) * 0.05 + sin(ang * 4.0 + uTime * 2.2) * 0.035 + uWind * 0.18;
  p.xz += normalize(p.xz + 1e-4) * low * swing;
  p.x += sin(uTime * 0.9) * 0.06 * low;

  vWorldY = (modelMatrix * vec4(p, 1.0)).y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  // Threads run round the garment (weft), so the satin highlight runs up and down it
  vTan = normalize(normalMatrix * normalize(vec3(-p.z, 0.0, p.x) + 1e-4));
  vPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const KURTA_FRAG = /* glsl */ `
uniform vec3 uColA, uColB, uGold, uDeep, uThread;
uniform float uTime, uNeck, uFade, uRevealY;
varying vec2 vUv;
varying vec3 vN, vPos, vTan;
varying float vWorldY;

void main() {
  // Weave-in: fabric exists only below uRevealY (world units); a frayed, glowing line of
  // threads marks the edge as it climbs. Far above the garment by default, so it is all there.
  float fray = sin(vUv.x * 310.0) * 0.006 + sin(vUv.x * 77.0 + uTime * 3.0) * 0.008;
  float edge = uRevealY + fray - vWorldY;
  if (edge < 0.0) discard;
  vec3 N = normalize(vN);
  bool inside = !gl_FrontFacing;
  if (inside) N = -N;
  vec3 V = normalize(-vPos);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 1.7);

  // Shot silk: the hue turns from one colour to the other at grazing angles
  vec3 base = mix(uColA, uColB, smoothstep(0.1, 0.95, fres));
  vec3 L1 = normalize(vec3(-0.5, 0.8, 0.7));
  vec3 L2 = normalize(vec3(0.8, 0.1, 0.4));
  float dif = max(dot(N, L1), 0.0) * 0.75 + max(dot(N, L2), 0.0) * 0.3 + 0.2;
  vec3 T = normalize(vTan);
  vec3 H1 = normalize(L1 + V);
  float t1 = dot(T, H1);
  float an = pow(sqrt(max(0.0, 1.0 - t1 * t1)), 80.0);
  vec3 col = mix(uDeep, base, clamp(dif, 0.0, 1.0)) * (0.55 + 0.6 * dif);
  col += an * mix(uColA * 1.5 + 0.1, uColB * 1.3 + 0.1, fres) * 0.7;

  // Chikankari butis: small white-thread flowers on offset rows across the body
  vec2 g = vec2(vUv.x * 44.0, vUv.y * 26.0);
  g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5;
  vec2 c = fract(g) - 0.5;
  float r = length(c), th = atan(c.y, c.x);
  float petal = smoothstep(0.035, 0.0, abs(r - (0.11 + 0.05 * cos(th * 5.0))) - 0.008);
  petal += smoothstep(0.05, 0.0, r) * 0.8; // a seed at the centre of each flower
  float body = smoothstep(0.12, 0.18, vUv.y) * (1.0 - smoothstep(0.78, 0.84, vUv.y)) * uNeck;
  col = mix(col, uThread * (0.6 + 0.45 * dif), clamp(petal, 0.0, 1.0) * body * 0.45);

  // Zari: a gold band at the hem / cuff, and at the neck on the body
  float hem = 1.0 - smoothstep(0.06, 0.075, vUv.y);
  float hemLine = 1.0 - smoothstep(0.0, 0.006, abs(vUv.y - 0.095));
  float neck = smoothstep(0.955, 0.965, vUv.y) * uNeck;
  vec2 m = vec2(vUv.x * 90.0, vUv.y * 60.0);
  float diamond = 1.0 - smoothstep(0.3, 0.4, abs(fract(m.x) - 0.5) + abs(fract(m.y) - 0.5));
  // Gold placket down the front (u = 0 / 1 faces the viewer)
  float front = min(vUv.x, 1.0 - vUv.x);
  float placket = (1.0 - smoothstep(0.0025, 0.005, front)) * smoothstep(0.7, 0.74, vUv.y) * uNeck;
  float zari = max(max(hem, neck), placket);
  vec3 gold = uGold * (0.5 + 0.7 * dif + 1.4 * an) * (0.75 + 0.45 * diamond);
  col = mix(col, gold, zari);
  col += uGold * hemLine * 0.9;

  // A light that runs round the hem every few seconds, and a soft rim to lift it off the backdrop
  float run = fract(uTime * 0.18);
  float sweep = exp(-pow((vUv.x - run) * 14.0, 2.0)) * hem;
  col += uGold * sweep * 1.6;
  col += mix(uColB, uGold, 0.6) * fres * 0.35;

  if (inside) col *= 0.35;
  col += uGold * (1.0 - smoothstep(0.0, 0.035, edge)) * 2.2;
  gl_FragColor = vec4(col * uFade, uFade);
}
`;

export interface Kurta {
  group: THREE.Group;
  update(opts: {
    time: number;
    wind: number;
    colA: THREE.Color;
    colB: THREE.Color;
    gold: THREE.Color;
    fade: number;
    /** World height up to which the fabric is woven; omit for the whole garment. */
    revealY?: number;
  }): void;
  dispose(): void;
}

function bodyGeometry(segments: number): THREE.LatheGeometry {
  // Profile from hem to neck: (radius, height), smoothed into a continuous silhouette
  const pts = [
    [0.98, -1.45], [0.9, -1.0], [0.79, -0.55], [0.67, -0.12], [0.66, 0.15],
    [0.7, 0.45], [0.69, 0.75], [0.6, 0.98], [0.42, 1.12], [0.26, 1.2], [0.21, 1.22],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(pts);
  return new THREE.LatheGeometry(curve.getPoints(48), segments);
}

function sleeveGeometry(segments: number): THREE.CylinderGeometry {
  // Three-quarter sleeve, slightly wider at the shoulder; open at both ends
  const g = new THREE.CylinderGeometry(0.23, 0.17, 1.2, segments, 12, true);
  g.translate(0, -0.6, 0);
  return g;
}

export function createKurta(lowPower: boolean, deep = "#0C0A09"): Kurta {
  const seg = lowPower ? 40 : 96;
  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: 0 },
    uFlare: { value: 1 },
    uNeck: { value: 1 },
    uFade: { value: 0 },
    uRevealY: { value: 1e3 },
    uColA: { value: new THREE.Color() },
    uColB: { value: new THREE.Color() },
    uGold: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color(deep) },
    uThread: { value: new THREE.Color("#F3EBDD") },
  };
  const make = (neck: number, flare: number) =>
    new THREE.ShaderMaterial({
      vertexShader: KURTA_VERT,
      fragmentShader: KURTA_FRAG,
      side: THREE.DoubleSide,
      transparent: true,
      // Same colour objects for both parts, so one update recolours the whole kurta
      uniforms: { ...uniforms, uNeck: { value: neck }, uFlare: { value: flare } },
    });
  const bodyMat = make(1, 1);
  const sleeveMat = make(0, 0.5);

  const group = new THREE.Group();
  const body = new THREE.Mesh(bodyGeometry(seg), bodyMat);
  body.scale.set(1, 1, 0.66); // a garment is flatter front to back than a cylinder
  group.add(body);

  const sleeveGeo = sleeveGeometry(Math.round(seg / 3));
  for (const side of [-1, 1]) {
    const sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
    sleeve.position.set(0.56 * side, 0.94, 0);
    sleeve.rotation.z = side * 0.42;
    sleeve.scale.set(1, 1, 0.8);
    group.add(sleeve);
  }
  group.visible = false;

  return {
    group,
    update({ time, wind, colA, colB, gold, fade, revealY = 1e3 }) {
      uniforms.uRevealY.value = revealY;
      uniforms.uTime.value = time;
      uniforms.uWind.value = wind;
      uniforms.uFade.value = fade;
      uniforms.uColA.value.copy(colA);
      uniforms.uColB.value.copy(colB);
      uniforms.uGold.value.copy(gold);
    },
    dispose() {
      body.geometry.dispose();
      sleeveGeo.dispose();
      bodyMat.dispose();
      sleeveMat.dispose();
    },
  };
}
