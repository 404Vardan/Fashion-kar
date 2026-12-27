import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { COLOURWAYS } from "./colourways";
import { createKurta, type Kurta } from "./kurta";

/**
 * The landing page's 3D stage: one long silk dupatta with a zari border.
 * Stage (a float from 0 to 4, driven by scroll) moves it through five shapes:
 *   0 hero: thrown across the screen, billowing, rippling under the cursor
 *   1 closet: twists into a ribbon while fabric swatches orbit it
 *   2 match: wraps into a spiral behind a grid of swatches; matches light up
 *   3 colourways: unfurls and changes colour (peacock, chikankari ivory, indigo)
 *   4 finale: wide and glowing behind the call to action
 */

const SILK_VERT = /* glsl */ `
uniform float uTime, uTwist, uHelix, uUnfurl, uMouseAmp, uWind, uIntro;
uniform vec2 uMouse, uSize;
uniform vec4 uRipple;
varying vec2 vUv;
varying vec3 vN, vPos, vTan;

vec3 drape(vec2 p) {
  float t = uTime;
  float z = sin(p.x * 0.55 + t * 0.8) * 0.42
          + sin(p.x * 1.3 - p.y * 0.7 + t * 1.15) * 0.18
          + sin(p.y * 1.9 + t * 0.6 + p.x * 0.3) * 0.12
          + sin((p.x + p.y) * 3.1 + t * 1.7) * 0.035;
  z *= 0.65 + 0.35 * smoothstep(-uSize.x * 0.5, uSize.x * 0.5, p.x);
  vec2 d = p - uMouse;
  z += exp(-dot(d, d) * 0.9) * uMouseAmp;
  float age = t - uRipple.z;
  float rr = length(p - uRipple.xy);
  z += sin(rr * 5.0 - age * 9.0) * exp(-age * 1.4) * exp(-abs(rr - age * 2.4) * 1.6) * uRipple.w * step(0.0, age);

  // Scroll speed is wind: the faster you scroll, the harder the silk whips
  z *= 1.0 + uWind * 1.3;
  z += sin(p.x * 2.4 - t * 5.0 + p.y) * 0.11 * uWind;

  vec3 pos = vec3(p, z);
  // Intro: the dupatta starts as a tight roll on the left and unrolls across the screen
  float x0 = mix(-uSize.x * 0.5 - 0.05, uSize.x * 0.5 + 0.6, uIntro);
  if (p.x > x0) {
    float ra = (p.x - x0) / 0.2;
    float rr = max(0.025, 0.2 - ra * 0.0035);
    pos = vec3(x0 + rr * sin(ra), p.y, z * 0.2 + rr * (1.0 - cos(ra)));
    z = pos.z;
  }

  // 1. ribbon: narrow and twist along its length
  float ang = (p.x * 0.6 + t * 0.25) * 1.6 * uTwist;
  vec3 tw = vec3(p.x, p.y * mix(1.0, 0.34, uTwist), z);
  float c = cos(ang), s = sin(ang);
  tw = vec3(tw.x, tw.y * c - tw.z * s, tw.y * s + tw.z * c);
  tw.y += sin(p.x * 0.5 + t * 0.5) * 0.55 * uTwist;
  pos = mix(pos, tw, uTwist);
  if (uIntro < 1.0 && p.x > x0) return vec3(pos.x, p.y, z);

  // 2. spiral: wrap around a vertical axis, like a drape around a form
  float R = 1.55;
  float th = p.x / R * 0.95 + t * 0.22;
  vec3 hx = vec3(sin(th) * (R + tw.z * 0.5), tw.y * 0.9 + p.x * 0.24, cos(th) * (R + tw.z * 0.5) - R * 0.4);
  pos = mix(pos, hx, uHelix);

  // 3. unfurl into a wide backdrop
  vec3 flatPos = vec3(p.x * 1.2, p.y * 1.35, z * 1.15);
  pos = mix(pos, flatPos, uUnfurl);
  return pos;
}

void main() {
  vUv = uv;
  vec2 p = (uv - 0.5) * uSize;
  float e = 0.025;
  vec3 a = drape(p);
  vec3 bx = drape(p + vec2(e, 0.0));
  vec3 by = drape(p + vec2(0.0, e));
  vec3 n = normalize(cross(bx - a, by - a));
  vec4 mv = modelViewMatrix * vec4(a, 1.0);
  vN = normalize(normalMatrix * n);
  vTan = normalize(normalMatrix * (bx - a));
  vPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const SILK_FRAG = /* glsl */ `
uniform vec3 uColA, uColB, uDeep, uGold;
uniform float uTime, uGlow, uSoft;
varying vec2 vUv;
varying vec3 vN, vPos, vTan;

void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vPos);
  vec3 T = normalize(vTan);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 1.6);

  // Shot silk (dhoop-chhaon): warp and weft are different colours, so the hue turns with the angle
  vec3 base = mix(uColA, uColB, smoothstep(0.05, 0.9, fres + (vUv.x - 0.5) * 0.4));
  vec3 L1 = normalize(vec3(-0.4, 0.75, 0.6));
  vec3 L2 = normalize(vec3(0.75, -0.25, 0.5));
  float dif = max(dot(N, L1), 0.0) * 0.7 + max(dot(N, L2), 0.0) * 0.3 + 0.22;
  base = mix(uDeep, base, clamp(dif, 0.0, 1.0));

  // Anisotropic satin highlight stretched across the threads
  vec3 H1 = normalize(L1 + V), H2 = normalize(L2 + V);
  float t1 = dot(T, H1), t2 = dot(T, H2);
  float an1 = pow(sqrt(max(0.0, 1.0 - t1 * t1)), 110.0);
  float an2 = pow(sqrt(max(0.0, 1.0 - t2 * t2)), 60.0);
  float spec = (an1 * 0.85 + an2 * 0.4) * (1.0 - 0.5 * uSoft);

  float weave = 0.95 + 0.05 * sin(vUv.x * 1500.0) * sin(vUv.y * 700.0);
  vec3 col = base * (0.5 + dif * 0.65) * weave + spec * mix(uColA * 1.6 + 0.12, uColB * 1.4 + 0.1, fres) * 0.85;

  // Zari border: gold band with a woven diamond motif and a fine gold line inside it
  float edge = min(vUv.y, 1.0 - vUv.y);
  float band = 1.0 - smoothstep(0.068, 0.075, edge);
  vec2 m = vec2(vUv.x * 110.0, edge * 110.0);
  float diamond = 1.0 - smoothstep(0.32, 0.4, abs(fract(m.x) - 0.5) + abs(fract(m.y * 1.3) - 0.5));
  float line = 1.0 - smoothstep(0.0, 0.0035, abs(edge - 0.088));
  vec3 gold = uGold * (0.45 + 0.6 * dif + 1.6 * spec) * (0.75 + 0.45 * diamond);
  col = mix(col, gold, band);
  col += uGold * line * (0.9 + uGlow);
  // Sparkle where light catches the zari
  float glint = pow(an1, 6.0) * band * (0.6 + 0.4 * sin(uTime * 3.0 + vUv.x * 80.0));
  col += uGold * glint * 2.2 * (0.6 + uGlow);
  // A light runs along the zari every few seconds, like a jeweller turning the cloth
  float run = fract(uTime * 0.16);
  float sweep = exp(-pow((vUv.x - (run * 1.4 - 0.2)) * 18.0, 2.0));
  float onZari = max(band * (0.55 + 0.45 * diamond), line);
  col += uGold * sweep * onZari * 2.4;
  // ...and a faint satin sheen follows it across the cloth
  col += mix(uColA, uGold, 0.5) * sweep * (1.0 - band) * fres * 0.35;
  col *= 1.0 + uGlow * 0.18;
  gl_FragColor = vec4(col, 1.0);
}
`;

const SWATCH_VERT = /* glsl */ `
attribute float aPattern, aSeed, aHi;
attribute vec3 aA, aB;
uniform float uTime;
varying vec2 vUv;
varying float vPattern, vHi, vShade;
varying vec3 vA, vB;
void main() {
  vUv = uv;
  vPattern = aPattern; vHi = aHi; vA = aA; vB = aB;
  vec3 p = position;
  p.z += sin(uv.y * 3.1416) * 0.06 + sin(uTime * 1.6 + aSeed * 6.0 + uv.x * 2.5) * 0.04 * uv.y;
  vShade = 0.82 + 0.18 * sin(uv.y * 3.1416);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}
`;

const SWATCH_FRAG = /* glsl */ `
uniform float uTime, uOpacity, uScan;
uniform vec3 uRani;
varying vec2 vUv;
varying float vPattern, vHi, vShade;
varying vec3 vA, vB;

float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

void main() {
  vec2 p = vUv - 0.5;
  float d = rbox(p * vec2(1.0, 1.3), vec2(0.5, 0.65), 0.08);
  if (d > 0.0) discard;
  vec2 u = vUv;
  float k = 0.0;
  int pat = int(vPattern + 0.5);
  if (pat == 0) {        // ikat: feathered diamonds
    vec2 g = vec2(u.x * 4.0 + sin(u.y * 60.0) * 0.03, u.y * 5.0);
    k = 1.0 - smoothstep(0.25, 0.42, abs(fract(g.x) - 0.5) + abs(fract(g.y) - 0.5));
  } else if (pat == 1) { // madras check
    k = step(0.5, fract(u.x * 6.0)) * 0.5 + step(0.5, fract(u.y * 6.0)) * 0.5;
    k = max(k, step(0.92, fract(u.x * 12.0 + 0.3)));
  } else if (pat == 2) { // pinstripe
    k = 1.0 - smoothstep(0.0, 0.06, abs(fract(u.x * 14.0) - 0.5));
  } else if (pat == 3) { // bandhani dots
    vec2 g = fract(u * vec2(9.0, 11.0)) - 0.5;
    float r = length(g);
    k = (1.0 - smoothstep(0.12, 0.17, r)) + (1.0 - smoothstep(0.02, 0.05, abs(r - 0.26))) * 0.6;
  } else if (pat == 4) { // denim twill
    k = 0.5 + 0.5 * sin((u.x + u.y) * 220.0);
    k = k * 0.35 + 0.15 * sin(u.y * 900.0 + u.x * 40.0);
  } else {               // leheriya waves
    k = 0.5 + 0.5 * sin((u.x - u.y) * 40.0 + sin(u.x * 12.0) * 1.5);
    k = smoothstep(0.35, 0.65, k);
  }
  vec3 col = mix(vA, vB, clamp(k, 0.0, 1.0)) * vShade;
  // Matched swatches: a rani pink edge that glows, plus a scan line
  float rim = smoothstep(-0.04, -0.008, d);
  col = mix(col, uRani * 2.6, rim * vHi);
  float scan = (1.0 - smoothstep(0.0, 0.025, abs(vUv.y - uScan))) * step(0.001, uScan);
  col += vec3(1.0, 0.8, 0.5) * scan * 0.6;
  col = mix(col, col * 1.12, vHi);
  gl_FragColor = vec4(col, uOpacity);
}
`;

// Out-of-focus bokeh: a few large soft lights drifting in depth (not a field of specks)
const DUST_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime, uPixel, uLift;
varying float vBright, vRose, vSoft;
void main() {
  vec3 p = position;
  float h = 10.0;
  p.y = mod(p.y + uTime * (0.05 + aSeed * 0.06) + uLift * 0.6, h) - h * 0.5;
  p.x += sin(uTime * 0.18 + aSeed * 30.0) * 0.5;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float breathe = 0.75 + 0.25 * sin(uTime * (0.35 + aSeed * 0.5) + aSeed * 50.0);
  // Lights far from the focal plane are bigger, softer and dimmer
  float defocus = clamp(abs(-mv.z - 8.0) / 6.0, 0.0, 1.0);
  vSoft = defocus;
  vBright = breathe * mix(0.5, 0.22, defocus);
  vRose = step(0.72, fract(aSeed * 13.7));
  gl_PointSize = clamp(uPixel * mix(5.0, 14.0, defocus) * (0.6 + aSeed * 0.8) / -mv.z, 6.0, 120.0);
}
`;

const DUST_FRAG = /* glsl */ `
uniform vec3 uGold, uRose;
uniform float uOpacity;
varying float vBright, vRose, vSoft;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  // Lens bokeh: a flat disc with a faintly brighter rim, softer when further out of focus
  float edge = mix(0.12, 0.45, vSoft);
  float disc = 1.0 - smoothstep(1.0 - edge, 1.0, r);
  float rim = smoothstep(0.55, 0.9, r) * (1.0 - vSoft) * 0.35;
  float a = disc * (0.55 + rim) * vBright * uOpacity;
  gl_FragColor = vec4(mix(uGold, uRose, vRose) * a, a);
}
`;

const BACKDROP_FRAG = /* glsl */ `
uniform vec3 uCenter, uEdge, uGlow;
uniform vec2 uGlowPos;
uniform float uGlowAmt;
varying vec2 vUv;
void main() {
  float r = length((vUv - vec2(0.55, 0.55)) * vec2(1.6, 1.0));
  vec3 col = mix(uCenter, uEdge, smoothstep(0.0, 0.9, r));
  float g = exp(-pow(length((vUv - uGlowPos) * vec2(1.7, 1.0)) * 2.4, 2.0));
  col += uGlow * g * uGlowAmt;
  gl_FragColor = vec4(col, 1.0);
}
`;

const TEXT_VERT = /* glsl */ `
attribute vec3 aStart;
attribute float aSeed;
uniform float uTime, uForm, uPixel;
uniform vec3 uMouse;
varying float vB, vX;
void main() {
  float f = smoothstep(aSeed * 0.4, aSeed * 0.4 + 0.6, uForm);
  vec3 swirl = aStart + vec3(sin(uTime * 0.5 + aSeed * 40.0), cos(uTime * 0.4 + aSeed * 30.0), sin(uTime * 0.3 + aSeed * 20.0)) * 0.5;
  vec3 target = position + vec3(sin(uTime * 2.0 + aSeed * 60.0), cos(uTime * 1.7 + aSeed * 50.0), 0.0) * 0.012;
  vec3 p = mix(swirl, target, f);
  vec2 d = p.xy - uMouse.xy;
  float dist = length(d);
  p.xy += normalize(d + 1e-4) * smoothstep(0.85, 0.0, dist) * 0.6 * f;
  p.z += smoothstep(0.85, 0.0, dist) * 0.5 * f;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(uPixel * (1.0 + step(0.96, aSeed) * 1.4) / -mv.z, 12.0);
  vB = f;
  vX = position.x;
}
`;

const TEXT_FRAG = /* glsl */ `
uniform vec3 uGold, uRose;
uniform float uOpacity, uSpan;
varying float vB, vX;
void main() {
  float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
  vec3 c = mix(uGold, uRose, smoothstep(-uSpan, uSpan, vX)) * (0.5 + 1.6 * vB);
  gl_FragColor = vec4(c, a * uOpacity * (0.3 + 0.7 * vB));
}
`;

const FLOW_VERT = /* glsl */ `
attribute float aT, aCurve;
uniform vec3 uA[3], uB[3], uC[3];
uniform float uOn[3];
uniform float uTime, uPixel;
varying float vGlow, vOn;
void main() {
  int i = int(aCurve + 0.5);
  vec3 A = i == 0 ? uA[0] : (i == 1 ? uA[1] : uA[2]);
  vec3 B = i == 0 ? uB[0] : (i == 1 ? uB[1] : uB[2]);
  vec3 C = i == 0 ? uC[0] : (i == 1 ? uC[1] : uC[2]);
  float on = i == 0 ? uOn[0] : (i == 1 ? uOn[1] : uOn[2]);
  float t = aT * on;
  vec3 p = mix(mix(A, B, t), mix(B, C, t), t);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float pulse = pow(fract(aT * 3.0 - uTime * 0.9), 10.0);
  vGlow = 0.35 + pulse * 3.0;
  vOn = on;
  gl_PointSize = min(uPixel * (0.9 + pulse * 1.6) / -mv.z, 10.0);
}
`;

const FLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vGlow, vOn;
void main() {
  float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(uColor * vGlow, a * step(0.01, vOn));
}
`;

const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAspect: { value: 1 }, uVel: { value: 0 }, uFlash: { value: 0 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uAspect, uVel, uFlash; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float ca = dot(c, c) * (0.006 + abs(uVel) * 0.09);
      vec2 uv = vUv + vec2(0.0, c.x * c.x * uVel * 0.02);
      vec3 col = vec3(texture2D(tDiffuse, uv + c * ca + vec2(0.0, uVel * 0.004)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * ca - vec2(0.0, uVel * 0.004)).b);
      col += vec3(0.89, 0.75, 0.5) * uFlash * (1.0 - length(c) * 1.2);
      col *= 1.0 - smoothstep(0.35, 0.95, length(c * vec2(uAspect * 0.75, 1.0))) * 0.55;
      col += (hash(vUv * 900.0 + fract(uTime) * 17.0) - 0.5) * 0.035;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const SWATCH_COLOURS: [string, string][] = [
  ["#C19A6B", "#F3EBDD"], ["#6B1E2E", "#E2BE7E"], ["#22304F", "#E9E4DA"], ["#3E4A2F", "#E8DCC4"],
  ["#4A6A8C", "#C9D6E3"], ["#E2BE7E", "#6B1E2E"], ["#EADBC2", "#8A6A44"], ["#141210", "#C9B08A"],
  ["#7A2E3A", "#E6C3B4"], ["#2F3B33", "#D8C7A1"], ["#C98A97", "#F6E8EA"], ["#5C5A3A", "#E3D6B4"],
  ["#B5803A", "#2A1A0E"], ["#8A6A44", "#F0B3BF"], ["#3B2A40", "#E2BE7E"], ["#9E3B2E", "#F3EBDD"],
  ["#1B1B1B", "#E5E1D8"], ["#A9B7B0", "#2B2A27"],
];
const SWATCH_COUNT = SWATCH_COLOURS.length;
const MATCHED = [2, 9, 13];

type Key = { cam: THREE.Vector3; look: THREE.Vector3; silkPos: THREE.Vector3; silkRot: THREE.Vector3 };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const KEYS: Key[] = [
  { cam: v(0, 0, 7.4), look: v(0, 0, 0), silkPos: v(1.5, -0.1, 0), silkRot: v(-0.55, 0.18, 0.42) },
  { cam: v(-0.9, 0.5, 6.6), look: v(0.9, 0, 0), silkPos: v(1.7, 0, -0.6), silkRot: v(-0.15, 0.25, 0.2) },
  { cam: v(0.4, -0.1, 7.0), look: v(1.1, 0, 0), silkPos: v(2.2, -0.2, -2.0), silkRot: v(0.05, 0, 0.08) },
  { cam: v(0, 0.3, 6.6), look: v(0, 0, 0), silkPos: v(0, -0.3, -2.6), silkRot: v(-0.5, 0, 0.12) },
  { cam: v(0, 0, 7.8), look: v(0, 0.2, 0), silkPos: v(0, -0.4, -3.2), silkRot: v(-0.6, 0, -0.08) },
];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface SilkStageOptions {
  canvas: HTMLCanvasElement;
  reducedMotion: boolean;
}

export class SilkStage {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  private silk: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private silkHit: THREE.Mesh;
  private swatches: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private hiAttr: THREE.InstancedBufferAttribute;
  private dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private backdrop: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private textPts: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private textNorm: Float32Array | null = null;
  private flow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private velocity = 0;
  private velocityTarget = 0;
  private intro = 0;
  private introStart = -1;
  private flash = 0;
  private kurta: Kurta;
  private kurtaSpin = 0;
  private kurtaAngle = 0;
  private hovered = -1;
  private spin = new Float32Array(18);
  private swatchPos = Array.from({ length: 18 }, () => new THREE.Vector3());
  private tagCb: ((xy: Float32Array) => void) | null = null;
  private tagBuf = new Float32Array(6 * 3);
  private mouseWorld = new THREE.Vector3();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(0, 0);
  private pointerSmoothed = new THREE.Vector2(0, 0);
  private mouseLocal = new THREE.Vector2(99, 99);
  private mouseAmp = 0;
  private stageTarget = 0;
  private stage = 0;
  private time = 0;
  private clock = new THREE.Clock();
  private raf = 0;
  private running = false;
  private disposed = false;
  private reducedMotion: boolean;
  private lowPower: boolean;
  private dummy = new THREE.Object3D();
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private colA = new THREE.Color();
  private colB = new THREE.Color();
  private colG = new THREE.Color();
  private palettes = COLOURWAYS.map((p) => ({
    a: new THREE.Color(p.a),
    b: new THREE.Color(p.b),
    g: new THREE.Color(p.gold),
  }));
  private onResize = () => this.resize();
  private onVisibility = () => (document.hidden ? this.stop() : this.start());

  constructor({ canvas, reducedMotion }: SilkStageOptions) {
    this.reducedMotion = reducedMotion;
    this.intro = reducedMotion ? 1 : 0;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
      stencil: false,
    });
    this.lowPower = SilkStage.isSoftwareRenderer(this.renderer.getContext());
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    // Backdrop
    this.backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.9999, 1.0); }`,
        fragmentShader: BACKDROP_FRAG,
        depthWrite: false,
        uniforms: {
          uCenter: { value: new THREE.Color("#1D1713") },
          uEdge: { value: new THREE.Color("#0B0908") },
          uGlow: { value: new THREE.Color("#8E2F48") },
          uGlowPos: { value: new THREE.Vector2(0.75, 0.6) },
          uGlowAmt: { value: 0.35 },
        },
      })
    );
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -1;
    this.scene.add(this.backdrop);

    // Silk
    const seg = this.lowPower ? [140, 48] : [260, 90];
    const size = new THREE.Vector2(13, 3.6);
    this.silk = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1, seg[0], seg[1]),
      new THREE.ShaderMaterial({
        vertexShader: SILK_VERT,
        fragmentShader: SILK_FRAG,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uTwist: { value: 0 },
          uHelix: { value: 0 },
          uUnfurl: { value: 0 },
          uMouseAmp: { value: 0 },
          uWind: { value: 0 },
          uIntro: { value: reducedMotion ? 1 : 0 },
          uMouse: { value: this.mouseLocal },
          uSize: { value: size },
          uRipple: { value: new THREE.Vector4(0, 0, -100, 0) },
          uColA: { value: this.colA },
          uColB: { value: this.colB },
          uDeep: { value: new THREE.Color("#0C0A09") },
          uGold: { value: this.colG },
          uGlow: { value: 0 },
          uSoft: { value: 0 },
        },
      })
    );
    this.silk.frustumCulled = false;
    this.scene.add(this.silk);
    // Flat stand-in used only to find where the cursor touches the silk
    this.silkHit = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x, size.y * 1.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.silk.add(this.silkHit);

    // Swatches
    const sGeo = new THREE.PlaneGeometry(1, 1.3, 10, 12);
    const pattern = new Float32Array(SWATCH_COUNT);
    const seeds = new Float32Array(SWATCH_COUNT);
    const hi = new Float32Array(SWATCH_COUNT);
    const aA = new Float32Array(SWATCH_COUNT * 3);
    const aB = new Float32Array(SWATCH_COUNT * 3);
    const c = new THREE.Color();
    SWATCH_COLOURS.forEach(([x, y], i) => {
      pattern[i] = i % 6;
      seeds[i] = Math.random();
      c.set(x).toArray(aA, i * 3);
      c.set(y).toArray(aB, i * 3);
    });
    sGeo.setAttribute("aPattern", new THREE.InstancedBufferAttribute(pattern, 1));
    sGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
    sGeo.setAttribute("aA", new THREE.InstancedBufferAttribute(aA, 3));
    sGeo.setAttribute("aB", new THREE.InstancedBufferAttribute(aB, 3));
    this.hiAttr = new THREE.InstancedBufferAttribute(hi, 1);
    this.hiAttr.setUsage(THREE.DynamicDrawUsage);
    sGeo.setAttribute("aHi", this.hiAttr);
    this.swatches = new THREE.InstancedMesh(
      sGeo,
      new THREE.ShaderMaterial({
        vertexShader: SWATCH_VERT,
        fragmentShader: SWATCH_FRAG,
        transparent: true,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uScan: { value: 0 },
          uRani: { value: new THREE.Color("#D9677F") },
        },
      }),
      SWATCH_COUNT
    );
    this.swatches.frustumCulled = false;
    this.swatches.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.swatches);

    // The 3D kurta for the colourways section
    this.kurta = createKurta(this.lowPower);
    this.scene.add(this.kurta.group);

    // Zari dust
    const n = this.lowPower ? 32 : 72;
    const pos = new Float32Array(n * 3);
    const dSeed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 18;
      pos[i * 3 + 1] = Math.random() * 10;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 12 - 1;
      dSeed[i] = Math.random();
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    dGeo.setAttribute("aSeed", new THREE.BufferAttribute(dSeed, 1));
    this.dust = new THREE.Points(
      dGeo,
      new THREE.ShaderMaterial({
        vertexShader: DUST_VERT,
        fragmentShader: DUST_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        uniforms: {
          uTime: { value: 0 },
          uPixel: { value: 1 },
          uLift: { value: 0 },
          uOpacity: { value: 0.85 },
          uGold: { value: new THREE.Color("#E2BE7E") },
          uRose: { value: new THREE.Color("#F0B3BF") },
        },
      })
    );
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);

    // Gold threads that run from each matched swatch to the results card
    const FLOW_N = 140;
    const aT = new Float32Array(FLOW_N * 3);
    const aCurve = new Float32Array(FLOW_N * 3);
    for (let c2 = 0; c2 < 3; c2++) {
      for (let k = 0; k < FLOW_N; k++) {
        aT[c2 * FLOW_N + k] = k / (FLOW_N - 1);
        aCurve[c2 * FLOW_N + k] = c2;
      }
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(FLOW_N * 9), 3));
    fGeo.setAttribute("aT", new THREE.BufferAttribute(aT, 1));
    fGeo.setAttribute("aCurve", new THREE.BufferAttribute(aCurve, 1));
    this.flow = new THREE.Points(
      fGeo,
      new THREE.ShaderMaterial({
        vertexShader: FLOW_VERT,
        fragmentShader: FLOW_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uA: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
          uB: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
          uC: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
          uOn: { value: [0, 0, 0] },
          uTime: { value: 0 },
          uPixel: { value: 1 },
          uColor: { value: new THREE.Color("#E2BE7E") },
        },
      })
    );
    this.flow.frustumCulled = false;
    this.flow.visible = false;
    this.scene.add(this.flow);

    // Post-processing
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (!this.lowPower) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.45, 1.05);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GRADE_SHADER);
    this.composer.addPass(this.grade);

    this.applyPalette(0);
    this.resize();
    window.addEventListener("resize", this.onResize);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  static isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  }

  /** Scroll position as a stage from 0 (hero) to 4 (finale). */
  setStage(stage: number) {
    this.stageTarget = Math.max(0, Math.min(4, stage));
  }

  /** Scroll velocity (pixels per frame from the smooth scroller). Drives wind and lens effects. */
  setVelocity(v: number) {
    this.velocityTarget = Math.max(-1, Math.min(1, v / 60));
  }

  /** Unroll the dupatta (call once the page has loaded). */
  playIntro() {
    if (this.reducedMotion) return;
    this.introStart = this.time;
    this.flash = 0.0;
  }

  /** Screen positions for the six floating AI tags: [x, y, opacity] per tag, in CSS pixels. */
  onTags(cb: ((xy: Float32Array) => void) | null) {
    this.tagCb = cb;
  }

  /**
   * Points (x, y in -1..1, y up) sampled from the brand name; the gold dust gathers into them
   * in the finale.
   */
  setTextPoints(norm: Float32Array, aspect: number) {
    this.textNorm = norm;
    this.textAspect = aspect;
    this.buildText();
  }
  private textAspect = 4;
  private scrollLift = 0;

  /** Same wave as the silk shader's hero shape, so tags ride the fabric. */
  private heroWave(x: number, y: number, t: number, wind: number): number {
    const W = 13;
    let z = Math.sin(x * 0.55 + t * 0.8) * 0.42 + Math.sin(x * 1.3 - y * 0.7 + t * 1.15) * 0.18 +
      Math.sin(y * 1.9 + t * 0.6 + x * 0.3) * 0.12 + Math.sin((x + y) * 3.1 + t * 1.7) * 0.035;
    z *= 0.65 + 0.35 * smooth(-W / 2, W / 2, x);
    z *= 1 + wind * 1.3;
    return z;
  }

  private ndcToPlane(x: number, y: number, z: number, out: THREE.Vector3) {
    this.raycaster.setFromCamera(this.tmpNdc.set(x, y), this.camera);
    this.plane.constant = -z;
    if (!this.raycaster.ray.intersectPlane(this.plane, out)) out.set(0, 0, z);
    return out;
  }
  private tmpNdc = new THREE.Vector2();

  private buildText() {
    if (!this.textNorm) return;
    if (this.textPts) {
      this.scene.remove(this.textPts);
      this.textPts.geometry.dispose();
      this.textPts.material.dispose();
    }
    const n = this.textNorm.length / 2;
    const w = window.innerWidth < 768 ? 2.6 : 5.6;
    const h = w / this.textAspect;
    const pos = new Float32Array(n * 3);
    const start = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = this.textNorm[i * 2] * w * 0.5;
      pos[i * 3 + 1] = this.textNorm[i * 2 + 1] * h * 0.5;
      pos[i * 3 + 2] = 0;
      start[i * 3] = (Math.random() - 0.5) * 12;
      start[i * 3 + 1] = (Math.random() - 0.5) * 7;
      start[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1;
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aStart", new THREE.BufferAttribute(start, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.textPts = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: TEXT_VERT,
        fragmentShader: TEXT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uForm: { value: 0 },
          uPixel: { value: this.dust.material.uniforms.uPixel.value },
          uMouse: { value: new THREE.Vector3(99, 99, 0) },
          uOpacity: { value: 0 },
          uSpan: { value: w * 0.5 },
          uGold: { value: new THREE.Color("#E2BE7E") },
          uRose: { value: new THREE.Color("#F0B3BF") },
        },
      })
    );
    this.textPts.position.set(0, window.innerWidth < 768 ? 1.1 : 0.95, 0.6);
    this.textPts.frustumCulled = false;
    this.textPts.visible = false;
    this.scene.add(this.textPts);
  }

  /** Pointer in normalised device coordinates (-1..1). */
  setPointer(x: number, y: number) {
    const moved = Math.hypot(x - this.pointer.x, y - this.pointer.y);
    this.pointer.set(x, y);
    if (!this.reducedMotion) this.mouseAmp = Math.min(0.75, this.mouseAmp + moved * 3.5);
  }

  /** A tap or click sends a ripple through the silk from where it lands. */
  ripple(x: number, y: number) {
    if (this.reducedMotion) return;
    // A click while the kurta is on stage gives it a twirl
    if (this.kurta.group.visible) this.kurtaSpin += 7;
    const hit = this.hitSilk(x, y);
    if (!hit) return;
    this.silk.material.uniforms.uRipple.value.set(hit.x, hit.y, this.time, 0.45);
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.clock.getDelta();
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      this.frame(Math.min(this.clock.getDelta(), 1 / 20));
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.stop();
    this.disposed = true;
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private hitSilk(x: number, y: number): THREE.Vector2 | null {
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = this.raycaster.intersectObject(this.silkHit, false)[0];
    if (!hit) return null;
    const local = this.silk.worldToLocal(hit.point.clone());
    return new THREE.Vector2(local.x, local.y);
  }

  private resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.lowPower ? 1 : 1.75);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom?.setSize(Math.round((w * dpr) / 2), Math.round((h * dpr) / 2));
    this.camera.aspect = w / h;
    // Narrow screens: pull back so the silk still reads as a long drape
    this.camera.fov = w < 768 ? 46 : 34;
    this.camera.updateProjectionMatrix();
    this.grade.uniforms.uAspect.value = w / h;
    this.dust.material.uniforms.uPixel.value = h * dpr * 0.06;
    this.flow.material.uniforms.uPixel.value = h * dpr * 0.05;
    if (this.textPts) this.buildText();
  }

  private applyPalette(f: number) {
    const i = Math.min(this.palettes.length - 1, Math.floor(f));
    const j = Math.min(this.palettes.length - 1, i + 1);
    const t = smooth(0.7, 1, f - i);
    this.colA.copy(this.palettes[i].a).lerp(this.palettes[j].a, t);
    this.colB.copy(this.palettes[i].b).lerp(this.palettes[j].b, t);
    this.colG.copy(this.palettes[i].g).lerp(this.palettes[j].g, t);
  }

  private frame(dt: number) {
    const speed = this.reducedMotion ? 0.15 : 1;
    this.time += dt * speed;
    const t = this.time;
    const damp = (cur: number, target: number, k: number) => cur + (target - cur) * (1 - Math.exp(-k * dt));

    this.stage = damp(this.stage, this.stageTarget, 4);
    const s = this.stage;
    this.pointerSmoothed.x = damp(this.pointerSmoothed.x, this.pointer.x, 3);
    this.pointerSmoothed.y = damp(this.pointerSmoothed.y, this.pointer.y, 3);
    this.mouseAmp = damp(this.mouseAmp, 0, 1.6);
    this.velocity = damp(this.velocity, this.reducedMotion ? 0 : this.velocityTarget, 5);
    this.velocityTarget = damp(this.velocityTarget, 0, 3);
    const vel = this.velocity;
    if (this.introStart >= 0 && this.intro < 1) {
      const k = Math.min(1, (t - this.introStart) / 2.4);
      this.intro = 1 - Math.pow(1 - k, 3);
      if (k >= 1) this.flash = 0.55;
    }
    this.flash = damp(this.flash, 0, 2.5);

    // Camera and silk placement: interpolate the five keyframes
    const i = Math.min(3, Math.floor(s));
    const f = smooth(0, 1, s - i);
    const a = KEYS[i];
    const b = KEYS[i + 1];
    this.tmpA.lerpVectors(a.cam, b.cam, f);
    this.camera.position.set(
      this.tmpA.x + this.pointerSmoothed.x * 0.35,
      this.tmpA.y + this.pointerSmoothed.y * 0.22,
      this.tmpA.z + Math.abs(vel) * 0.6
    );
    this.camera.rotation.z = 0;
    this.tmpB.lerpVectors(a.look, b.look, f);
    this.camera.lookAt(this.tmpB);
    this.camera.rotateZ(vel * 0.05);
    const fovBase = window.innerWidth < 768 ? 46 : 34;
    const fov = fovBase + Math.abs(vel) * 6;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.silk.position.lerpVectors(a.silkPos, b.silkPos, f);
    const r = this.tmpA.lerpVectors(a.silkRot, b.silkRot, f);
    this.silk.rotation.set(r.x, r.y, r.z);
    this.silk.scale.setScalar(1);

    // Silk shape and colour
    const u = this.silk.material.uniforms;
    u.uTime.value = t;
    u.uWind.value = Math.abs(vel);
    u.uIntro.value = this.intro;
    u.uTwist.value = smooth(0.25, 1.0, s) * (1 - smooth(2.6, 3.2, s));
    u.uHelix.value = smooth(1.35, 2.0, s) * (1 - smooth(2.6, 3.2, s));
    u.uUnfurl.value = smooth(2.7, 3.3, s);
    u.uSoft.value = u.uUnfurl.value;
    u.uGlow.value = smooth(3.4, 4.0, s) * 0.9 + 0.1;
    this.applyPalette(s < 3 ? 0 : Math.min(2.999, (s - 3) * 3));

    // Kurta: rises in for the colourways section, turns slowly, leans toward the cursor
    const kIn = smooth(2.75, 3.2, s) * (1 - smooth(3.75, 4.0, s));
    const kg = this.kurta.group;
    kg.visible = kIn > 0.005;
    if (kg.visible) {
      const narrow = window.innerWidth < 768;
      this.kurtaSpin = damp(this.kurtaSpin, 0, 1.4);
      this.kurtaAngle += dt * (0.35 * speed + this.kurtaSpin);
      const ease = 1 - Math.pow(1 - kIn, 3);
      kg.position.set(narrow ? 0 : 1.8, (narrow ? 1.45 : -0.2) - (1 - ease) * 0.8, 0.9);
      kg.scale.setScalar((narrow ? 0.42 : 0.78) * (0.85 + 0.15 * ease));
      kg.rotation.set(
        0.08 - this.pointerSmoothed.y * 0.12,
        this.kurtaAngle + this.pointerSmoothed.x * 0.5,
        Math.sin(t * 0.7) * 0.03
      );
      this.kurta.update({ time: t, wind: Math.abs(vel), colA: this.colA, colB: this.colB, gold: this.colG, fade: ease });
    }

    // Cursor pressing into the silk
    const hit = this.hitSilk(this.pointerSmoothed.x, this.pointerSmoothed.y);
    if (hit) this.mouseLocal.copy(hit);
    u.uMouseAmp.value = hit ? this.mouseAmp : 0;

    // Swatches: orbit (closet), then a grid with matches lit (match), then fly away
    const appear = smooth(0.55, 1.05, s) * (1 - smooth(2.7, 3.1, s));
    const grid = smooth(1.45, 2.0, s);
    const match = smooth(1.9, 2.6, s);
    const sm = this.swatches.material.uniforms;
    sm.uTime.value = t;
    sm.uOpacity.value = Math.min(1, appear * 1.4);
    sm.uScan.value = match > 0 && match < 1 ? match : 0;
    this.swatches.visible = appear > 0.001;
    if (this.swatches.visible) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const sh = this.raycaster.intersectObject(this.swatches, false)[0];
      this.hovered = sh?.instanceId ?? -1;
      for (let k = 0; k < SWATCH_COUNT; k++) {
        const stagger = smooth(k / SWATCH_COUNT * 0.5, k / SWATCH_COUNT * 0.5 + 0.5, appear);
        const ang = (k / SWATCH_COUNT) * Math.PI * 2 + t * 0.16;
        const ox = Math.cos(ang) * 2.5 + 2.3;
        const oy = Math.sin(k * 1.7) * 1.25 + Math.sin(t * 0.6 + k) * 0.12;
        const oz = Math.sin(ang) * 1.8 - 1.0;
        const col = k % 6;
        const row = Math.floor(k / 6);
        const gx = 2.05 + (col - 2.5) * 0.7;
        const gy = (1 - row) * 1.0 + Math.sin(t * 0.8 + k) * 0.03;
        const gz = 1.4;
        this.dummy.position.set(ox + (gx - ox) * grid, oy + (gy - oy) * grid, oz + (gz - oz) * grid);
        this.spin[k] = damp(this.spin[k], this.hovered === k ? Math.PI * 2 : 0, this.hovered === k ? 2.2 : 1.2);
        this.dummy.rotation.set(
          Math.sin(t * 0.5 + k) * 0.25 * (1 - grid) - this.pointerSmoothed.y * 0.45,
          (-ang + Math.PI / 2) * (1 - grid) + Math.sin(t * 0.7 + k) * 0.05 + this.pointerSmoothed.x * 0.6 + this.spin[k],
          Math.sin(k * 2.3) * 0.3 * (1 - grid) + vel * 0.6
        );
        this.dummy.position.y += vel * Math.sin(k * 3.1) * 0.6;
        this.swatchPos[k].copy(this.dummy.position);
        const lit = MATCHED.indexOf(k);
        const on = lit >= 0 ? smooth(lit / 3, lit / 3 + 0.3, match) : 0;
        this.hiAttr.setX(k, on);
        const sc = (0.62 - grid * 0.12) * stagger * (1 + on * 0.08 + (this.hovered === k ? 0.22 : 0)) * (match > 0.3 && lit < 0 ? 1 - 0.25 * match : 1);
        this.dummy.scale.setScalar(Math.max(sc, 0.0001));
        this.dummy.updateMatrix();
        this.swatches.setMatrixAt(k, this.dummy.matrix);
      }
      this.swatches.instanceMatrix.needsUpdate = true;
      this.hiAttr.needsUpdate = true;
    }

    // Gold threads from matched swatches to the results card (left of screen)
    const fm = this.flow.material.uniforms;
    this.flow.visible = match > 0.01 && appear > 0.05;
    if (this.flow.visible) {
      this.ndcToPlane(window.innerWidth < 768 ? 0 : -0.2, window.innerWidth < 768 ? 0.1 : 0.32, 1.4, this.tmpB);
      for (let c2 = 0; c2 < 3; c2++) {
        const a2 = this.swatchPos[MATCHED[c2]];
        (fm.uA.value as THREE.Vector3[])[c2].copy(a2);
        (fm.uC.value as THREE.Vector3[])[c2].copy(this.tmpB).add(this.tmpA.set(0, (1 - c2) * 0.35, 0));
        (fm.uB.value as THREE.Vector3[])[c2].copy(a2).lerp(this.tmpB, 0.5).add(this.tmpA.set(0, 1.1 - c2 * 0.5, 0.9));
        (fm.uOn.value as number[])[c2] = smooth(c2 / 3 + 0.1, c2 / 3 + 0.45, match) * Math.min(1, appear * 1.5);
      }
      fm.uTime.value = t;
    }

    // Finale: gold dust gathers into the brand name, and scatters away from the cursor
    if (this.textPts) {
      const form = smooth(3.6, 3.98, s);
      const tm = this.textPts.material.uniforms;
      this.textPts.visible = s > 3.55;
      tm.uTime.value = t;
      tm.uForm.value = form;
      tm.uOpacity.value = smooth(3.55, 3.8, s);
      this.ndcToPlane(this.pointerSmoothed.x, this.pointerSmoothed.y, this.textPts.position.z, this.mouseWorld);
      (tm.uMouse.value as THREE.Vector3).copy(this.mouseWorld).sub(this.textPts.position);
    }

    // Floating AI tags: three pinned to the silk in the hero, three to the matched swatches
    if (this.tagCb) {
      const W = window.innerWidth, Hh = window.innerHeight;
      const heroA = smooth(0.85, 1, this.intro) * (1 - smooth(0.25, 0.6, s));
      const anchors: [number, number][] = [[-2.4, 0.35], [0.9, 1.62], [3.1, -0.55]];
      for (let k = 0; k < 6; k++) {
        let alpha = 0;
        if (k < 3) {
          const [px, py] = anchors[k];
          const z = this.heroWave(px, py, t, Math.abs(vel));
          this.tmpA.set(px, py, z);
          this.silk.localToWorld(this.tmpA);
          alpha = heroA;
        } else {
          const j = k - 3;
          this.tmpA.copy(this.swatchPos[MATCHED[j]]).add(this.tmpB.set(0, 0.55, 0));
          alpha = smooth(j / 3 + 0.15, j / 3 + 0.4, match) * Math.min(1, appear * 1.5);
        }
        this.tmpA.project(this.camera);
        const off = this.tmpA.z > 1 || Math.abs(this.tmpA.x) > 1.05 || Math.abs(this.tmpA.y) > 1.05;
        this.tagBuf[k * 3] = (this.tmpA.x * 0.5 + 0.5) * W;
        this.tagBuf[k * 3 + 1] = (-this.tmpA.y * 0.5 + 0.5) * Hh;
        this.tagBuf[k * 3 + 2] = off ? 0 : alpha;
      }
      this.tagCb(this.tagBuf);
    }

    // Dust and backdrop glow
    const dm = this.dust.material.uniforms;
    dm.uTime.value = t;
    dm.uLift.value = s * 1.2 + this.scrollLift;
    this.scrollLift += vel * dt * 4;
    const bd = this.backdrop.material.uniforms;
    bd.uGlowAmt.value = 0.3 + smooth(3.5, 4, s) * 0.35;
    (bd.uGlow.value as THREE.Color).copy(this.colB).multiplyScalar(0.55);
    bd.uGlowPos.value.set(0.72 - smooth(2.6, 3.4, s) * 0.22, 0.6 - smooth(2.6, 3.4, s) * 0.1);

    this.grade.uniforms.uTime.value = t;
    this.grade.uniforms.uVel.value = vel;
    if (this.bloom) this.bloom.strength = 0.7 - 0.4 * smooth(2.7, 3.1, s) + 0.3 * smooth(3.6, 4, s);
    this.grade.uniforms.uFlash.value = this.flash;
    this.composer.render();
  }
}
