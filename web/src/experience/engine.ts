import * as THREE from "three";
import { GPUComputationRenderer } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import curlNoiseSource from "./shaders/curlNoise.glsl";
import simVelTemplate from "./shaders/simVel.frag.glsl";
import simPosSource from "./shaders/simPos.frag.glsl";
import threadVertSource from "./shaders/thread.vert.glsl";
import threadFragSource from "./shaders/thread.frag.glsl";
import bloomFragSource from "./shaders/bloom.frag.glsl";
import postGradeFragSource from "./shaders/postGrade.frag.glsl";
import { createKurta, type Kurta } from "../silk/kurta";
import { evaluateMasterTimeline } from "./actsData";
import { generateTargetBuffer, type KeyframeId } from "./targets";
import {
  AdaptiveFrameMonitor,
  TIER_CONFIGS,
  type ExperienceTier,
} from "./tierSelector";

// Shapes kept in memory: the two being blended plus their neighbours. Each is 4 MB at the top tier.
const TARGET_CACHE_LIMIT = 4;

const SIM_VEL_SOURCE = simVelTemplate.replace("$CURL_NOISE$", curlNoiseSource);

const FULLSCREEN_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

interface DisjointTimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export interface EngineTelemetry {
  tier: ExperienceTier;
  tierReason: string;
  particles: number;
  dpr: number;
  gpuTimeMs: number | null;
  gpuTimeLabel: string;
  actIndex: number;
  progress: number;
  renderer: string;
}

export interface FilmPalette {
  ink: THREE.Color;
  silk: THREE.Color;
  zari: THREE.Color;
  sindoor: THREE.Color;
}

export class ClothDataEngine {
  /** Palette from the landing page's CSS variables, so the film and the page always match. */
  static readPalette(): FilmPalette {
    const el = typeof document !== "undefined" ? document.querySelector(".ft-film") ?? document.documentElement : null;
    const css = el ? getComputedStyle(el) : null;
    // Shaders take these as raw sRGB values, like the hand-written constants they replace
    const pick = (name: string, fallback: string) =>
      new THREE.Color(css?.getPropertyValue(name).trim() || fallback).convertLinearToSRGB();
    return {
      ink: pick("--ink", "#052B30"),
      silk: pick("--silk", "#F6ECDD"),
      zari: pick("--zari", "#F5A524"),
      sindoor: pick("--sindoor", "#E8317A"),
    };
  }

  /** Re-read the palette after the page switches it. */
  refreshPalette() {
    const p = ClothDataEngine.readPalette();
    this.palette.ink.copy(p.ink);
    this.palette.silk.copy(p.silk);
    this.palette.zari.copy(p.zari);
    this.palette.sindoor.copy(p.sindoor);
    this.renderer.setClearColor(this.palette.ink.clone().convertSRGBToLinear(), 1);
  }

  private palette: FilmPalette;
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerActive = false;
  private pointerMovedAt = 0;
  private pointerStrength = 0;
  private pointerRay = new THREE.Raycaster();
  private pointerPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  private gpuCompute: GPUComputationRenderer | null = null;
  private posVar: ReturnType<GPUComputationRenderer["addVariable"]> | null = null;
  private velVar: ReturnType<GPUComputationRenderer["addVariable"]> | null = null;

  private targetTexA: THREE.DataTexture | null = null;
  private targetTexB: THREE.DataTexture | null = null;
  private cachedKeyA: KeyframeId | null = null;
  private cachedKeyB: KeyframeId | null = null;
  private targetCache = new Map<string, Float32Array>();

  private threadMesh: THREE.Mesh | null = null;
  private threadGeo: THREE.InstancedBufferGeometry | null = null;
  private threadMat: THREE.ShaderMaterial | null = null;

  private rtScene: THREE.WebGLRenderTarget | null = null;
  private rtBloomA: THREE.WebGLRenderTarget | null = null;
  private rtBloomB: THREE.WebGLRenderTarget | null = null;
  private postScene: THREE.Scene;
  private postCamera: THREE.OrthographicCamera;
  private postQuad: THREE.Mesh | null = null;
  private bloomMat: THREE.ShaderMaterial | null = null;
  private gradeMat: THREE.ShaderMaterial | null = null;

  private tier: ExperienceTier;
  private tierReason: string;
  private dpr: number;
  private autoAdapt = true;
  private deterministic = false;
  private progress = 0;
  // Act 5: a solid kurta woven onto the thread figure
  private kurta: Kurta | null = null;
  private kurtaColA = new THREE.Color();
  private kurtaColB = new THREE.Color();
  private elapsed = 0;
  private rafId: number | null = null;
  private lastNow = 0;
  private disposed = false;
  private isHidden = false;
  private isOffscreen = false;
  private isMobileViewport = false;
  private observer: IntersectionObserver | null = null;

  private monitor = new AdaptiveFrameMonitor();
  private gpuRendererName = "WebGL2";
  private timerExt: DisjointTimerExt | null = null;
  private activeQuery: WebGLQuery | null = null;
  private pendingQueries: WebGLQuery[] = [];
  private lastGpuTimeMs: number | null = null;
  private onTelemetry?: (t: EngineTelemetry) => void;
  private lastTelemetryEmit = 0;

  constructor(
    canvas: HTMLCanvasElement,
    initialTier: Exclude<ExperienceTier, "static">,
    onTelemetry?: (t: EngineTelemetry) => void,
    tierReason = ""
  ) {
    this.canvas = canvas;
    this.tier = initialTier;
    this.tierReason = tierReason || `${initialTier} tier`;
    this.dpr = Math.min(window.devicePixelRatio || 1, TIER_CONFIGS[initialTier].maxDpr);
    this.onTelemetry = onTelemetry;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
      alpha: false,
      // Threads blend additively and never write depth, so depth/stencil buffers are dead weight
      depth: false,
      stencil: false,
    });
    this.palette = ClothDataEngine.readPalette();
    this.renderer.setClearColor(this.palette.ink.clone().convertSRGBToLinear(), 1);
    this.renderer.setPixelRatio(this.dpr);

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      this.gpuRendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "WebGL2");
    }
    this.timerExt = gl.getExtension("EXT_disjoint_timer_query_webgl2") as DisjointTimerExt | null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
    this.camera.position.set(0, 0, 4.4);

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.initPostMaterials();
    this.rebuildTierPipeline(initialTier);

    this.kurta = createKurta(initialTier === "low", "#" + this.palette.ink.getHexString());
    this.kurta.group.renderOrder = -1;
    this.kurta.group.traverse((o) => (o.renderOrder = -1));
    this.scene.add(this.kurta.group);
    this.handleResize();

    window.addEventListener("resize", this.handleResize);
    window.addEventListener("pointermove", this.handlePointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", this.handlePointerLeave);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    if ("IntersectionObserver" in window) {
      this.observer = new IntersectionObserver(
        (entries) => {
          this.isOffscreen = !entries[0]?.isIntersecting;
          this.syncLoopState();
        },
        { threshold: 0.01 }
      );
      this.observer.observe(canvas);
    }

    this.exposeBenchHandle();
    this.startLoop();
  }

  private exposeBenchHandle(): void {
    if (typeof window === "undefined") return;
    (window as unknown as Record<string, unknown>).__FT_3D_BENCH__ = {
      owner: this,
      setDeterministic: (on: boolean) => this.setDeterministic(on),
      setTier: (t: Exclude<ExperienceTier, "static">) => {
        this.setTier(t, false, `Forced ${t} tier`);
      },
      setProgress: (p: number) => this.setProgress(p),
      step: (n: number, fixedDt = 1 / 60) => this.step(n, fixedDt),
      getTelemetry: () => this.snapshotTelemetry(),
    };
  }

  private getTargetData(id: KeyframeId, texSize: number): Float32Array {
    const key = `${id}:${texSize}`;
    let buf = this.targetCache.get(key);
    if (buf) {
      // Refresh recency: Map keeps insertion order, so the first key is the least recently used
      this.targetCache.delete(key);
    } else {
      buf = generateTargetBuffer(id, texSize);
    }
    this.targetCache.set(key, buf);
    while (this.targetCache.size > TARGET_CACHE_LIMIT) {
      const oldest = this.targetCache.keys().next().value as string;
      this.targetCache.delete(oldest);
    }
    return buf;
  }

  private initPostMaterials(): void {
    this.bloomMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: bloomFragSource,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uThreshold: { value: 0.28 },
        uIsExtractPass: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.gradeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: postGradeFragSource,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloomStrength: { value: 0.55 },
        uChromaticAberration: { value: 0.0018 },
        uGrainStrength: { value: 0.018 },
        uTime: { value: 0 },
        uGround: { value: this.palette.ink },
      },
      depthTest: false,
      depthWrite: false,
    });

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    this.postQuad = new THREE.Mesh(quadGeo, this.gradeMat);
    this.postScene.add(this.postQuad);
  }

  private disposeTierResources(): void {
    if (this.threadMesh) {
      this.scene.remove(this.threadMesh);
      this.threadMesh = null;
    }
    this.threadGeo?.dispose();
    this.threadGeo = null;
    this.threadMat?.dispose();
    this.threadMat = null;

    this.targetTexA?.dispose();
    this.targetTexA = null;
    this.targetTexB?.dispose();
    this.targetTexB = null;
    this.cachedKeyA = null;
    this.cachedKeyB = null;

    this.gpuCompute?.dispose();
    this.gpuCompute = null;
    this.posVar = null;
    this.velVar = null;
  }

  private rebuildTierPipeline(tier: Exclude<ExperienceTier, "static">): void {
    this.disposeTierResources();
    const cfg = TIER_CONFIGS[tier];
    const texSize = cfg.texSize;

    const tl = evaluateMasterTimeline(this.progress);
    const bufA = this.getTargetData(tl.keyframeA, texSize);
    const bufB = this.getTargetData(tl.keyframeB, texSize);

    // Copies: updateTargetTextures writes into these buffers, which must never alias the cache
    this.targetTexA = new THREE.DataTexture(bufA.slice(), texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    this.targetTexA.needsUpdate = true;
    this.targetTexB = new THREE.DataTexture(bufB.slice(), texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    this.targetTexB.needsUpdate = true;
    this.cachedKeyA = tl.keyframeA;
    this.cachedKeyB = tl.keyframeB;

    const gpu = new GPUComputationRenderer(texSize, texSize, this.renderer);
    const dtPos = gpu.createTexture();
    const dtVel = gpu.createTexture();

    const posArr = dtPos.image.data as Float32Array;
    const velArr = dtVel.image.data as Float32Array;
    for (let i = 0; i < posArr.length; i += 4) {
      posArr[i] = bufA[i] + (bufB[i] - bufA[i]) * tl.morphT;
      posArr[i + 1] = bufA[i + 1] + (bufB[i + 1] - bufA[i + 1]) * tl.morphT;
      posArr[i + 2] = bufA[i + 2] + (bufB[i + 2] - bufA[i + 2]) * tl.morphT;
      posArr[i + 3] = bufA[i + 3] + (bufB[i + 3] - bufA[i + 3]) * tl.morphT;
      velArr[i] = 0;
      velArr[i + 1] = 0;
      velArr[i + 2] = 0;
      velArr[i + 3] = 0;
    }

    this.velVar = gpu.addVariable("textureVelocity", SIM_VEL_SOURCE, dtVel);
    this.posVar = gpu.addVariable("texturePosition", simPosSource, dtPos);

    gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);
    gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);

    Object.assign(this.velVar.material.uniforms, {
      uTargetA: { value: this.targetTexA },
      uTargetB: { value: this.targetTexB },
      uMorphT: { value: tl.morphT },
      uTime: { value: this.elapsed },
      uDt: { value: 0.016 },
      uNoiseAmp: { value: tl.noiseAmp },
      uClothWave: { value: tl.clothWave },
      uFigureYaw: { value: tl.figureYaw },
      uScanY: { value: tl.scanY },
      uSnapImpulse: { value: tl.snapImpulse },
      uPointer: { value: new THREE.Vector3(0, 0, 0) },
      uPointerStrength: { value: 0 },
    });
    Object.assign(this.posVar.material.uniforms, {
      uDt: { value: 0.016 },
    });

    const err = gpu.init();
    if (err) {
      throw new Error(`GPUComputationRenderer init error: ${err}`);
    }
    this.gpuCompute = gpu;

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseQuad.index;
    instGeo.attributes.position = baseQuad.attributes.position;
    instGeo.attributes.uv = baseQuad.attributes.uv;

    const total = texSize * texSize;
    const uvRefs = new Float32Array(total * 2);
    const seeds = new Float32Array(total);
    const contours = new Float32Array(total);
    let ptr = 0;
    for (let y = 0; y < texSize; y++) {
      for (let x = 0; x < texSize; x++) {
        const idx = y * texSize + x;
        uvRefs[ptr++] = (x + 0.5) / texSize;
        uvRefs[ptr++] = (y + 0.5) / texSize;
        seeds[idx] = ((idx * 2654435761) >>> 0) / 4294967296;
        contours[idx] = idx % 5 < 2 ? 1.0 : 0.0;
      }
    }
    instGeo.setAttribute("aUvRef", new THREE.InstancedBufferAttribute(uvRefs, 2));
    instGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
    instGeo.setAttribute("aIsContour", new THREE.InstancedBufferAttribute(contours, 1));
    instGeo.instanceCount = total;
    this.threadGeo = instGeo;

    this.threadMat = new THREE.ShaderMaterial({
      vertexShader: threadVertSource,
      fragmentShader: threadFragSource,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPositionTex: { value: null },
        uVelocityTex: { value: null },
        uTargetATex: { value: this.targetTexA },
        uTargetBTex: { value: this.targetTexB },
        uMorphT: { value: tl.morphT },
        uWeaveAlign: { value: tl.weaveAlign },
        uFocusDist: { value: tl.focusDist },
        uDofStrength: { value: tl.dofStrength },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uIkatMix: { value: tl.ikatMix },
        uTurmericMix: { value: tl.turmericMix },
        uVermilionMix: { value: tl.vermilionMix },
        uAlphaScale: { value: cfg.alphaScale },
        uTime: { value: this.elapsed },
        uPointerNdc: { value: this.pointerNdc },
        uTorch: { value: 0 },
        uSilk: { value: this.palette.silk },
        uZari: { value: this.palette.zari },
        uSindoor: { value: this.palette.sindoor },
      },
    });

    this.threadMesh = new THREE.Mesh(instGeo, this.threadMat);
    this.threadMesh.frustumCulled = false;
    this.scene.add(this.threadMesh);
    this.syncPostUniforms();
  }

  private syncPostUniforms(): void {
    if (!this.gradeMat) return;
    const cfg = TIER_CONFIGS[this.tier];
    this.gradeMat.uniforms.uBloomStrength.value = cfg.bloom ? 0.52 : 0.0;
    this.gradeMat.uniforms.uChromaticAberration.value = cfg.chromaticAberration ? 0.0018 : 0.0;
    this.gradeMat.uniforms.uGrainStrength.value = cfg.grain ? 0.008 : 0.0;
  }

  private rebuildRenderTargets(w: number, h: number): void {
    const pw = Math.max(1, Math.floor(w * this.dpr));
    const ph = Math.max(1, Math.floor(h * this.dpr));
    const bw = Math.max(1, Math.floor(w / 2));
    const bh = Math.max(1, Math.floor(h / 2));

    this.rtScene?.dispose();
    this.rtBloomA?.dispose();
    this.rtBloomB?.dispose();

    const opts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };
    // The scene target keeps depth so the kurta hides the threads behind it (threads test, never write)
    this.rtScene = new THREE.WebGLRenderTarget(pw, ph, { ...opts, depthBuffer: true });
    this.rtBloomA = new THREE.WebGLRenderTarget(bw, bh, opts);
    this.rtBloomB = new THREE.WebGLRenderTarget(bw, bh, opts);

    if (this.threadMat) {
      // Strictly CSS pixels (DPR-independent thread sizing)
      this.threadMat.uniforms.uResolution.value.set(w, h);
    }
    if (this.bloomMat) {
      this.bloomMat.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
    }
  }

  private handlePointerMove = (e: PointerEvent): void => {
    this.pointerNdc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    this.pointerActive = true;
    this.pointerMovedAt = performance.now();
  };

  private handlePointerLeave = (): void => {
    this.pointerActive = false;
  };

  /** Projects the cursor onto the z = 0 plane the garments sit on. */
  private pointerToWorld(out: THREE.Vector3): void {
    this.pointerRay.setFromCamera(this.pointerNdc, this.camera);
    if (!this.pointerRay.ray.intersectPlane(this.pointerPlane, out)) {
      out.set(999, 999, 0);
    }
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect?.width || window.innerWidth));
    const h = Math.max(320, Math.floor(rect?.height || window.innerHeight));
    this.isMobileViewport = w < 768;

    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.isMobileViewport) {
      // Place 3D subject cleanly in the top half above the mobile bottom text scrim
      this.camera.setViewOffset(w, h, 0, Math.round(h * 0.21), w, h);
    } else {
      // Subject centred: the editorial type is composed around and over it
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.rebuildRenderTargets(w, h);
  };

  private handleVisibilityChange = (): void => {
    this.isHidden = document.hidden;
    this.syncLoopState();
  };

  private syncLoopState(): void {
    if (this.disposed || this.deterministic) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      return;
    }
    if (this.isHidden || this.isOffscreen) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.rafId === null) {
      this.lastNow = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  setDeterministic(on: boolean): void {
    this.deterministic = on;
    if (on) {
      this.autoAdapt = false;
    }
    this.syncLoopState();
  }

  setProgress(progress: number): void {
    this.progress = Math.max(0, Math.min(1, progress));
  }

  setTier(nextTier: Exclude<ExperienceTier, "static">, autoAdapt = true, reason?: string): void {
    this.autoAdapt = autoAdapt;
    if (reason) {
      this.tierReason = reason;
    }
    if (nextTier === this.tier) return;
    this.tier = nextTier;
    this.dpr = Math.min(window.devicePixelRatio || 1, TIER_CONFIGS[nextTier].maxDpr);
    this.renderer.setPixelRatio(this.dpr);
    this.monitor.reset();
    this.rebuildTierPipeline(nextTier);
    this.handleResize();
  }

  /**
   * Advances simulation deterministically by `steps` fixed-dt ticks without waiting for rAF,
   * then renders the settled final frame.
   */
  step(steps: number, fixedDt = 1 / 60): EngineTelemetry {
    const count = Math.max(1, Math.min(600, Math.floor(steps)));
    for (let i = 0; i < count; i++) {
      this.simulateStep(fixedDt, i === count - 1);
    }
    return this.snapshotTelemetry();
  }

  private updateTargetTextures(keyA: KeyframeId, keyB: KeyframeId): void {
    const texSize = TIER_CONFIGS[this.tier].texSize;
    if (this.targetTexA && this.cachedKeyA !== keyA) {
      (this.targetTexA.image.data as Float32Array).set(this.getTargetData(keyA, texSize));
      this.targetTexA.needsUpdate = true;
      this.cachedKeyA = keyA;
    }
    if (this.targetTexB && this.cachedKeyB !== keyB) {
      (this.targetTexB.image.data as Float32Array).set(this.getTargetData(keyB, texSize));
      this.targetTexB.needsUpdate = true;
      this.cachedKeyB = keyB;
    }
  }

  private pollGpuTimer(gl: WebGL2RenderingContext): void {
    if (!this.timerExt || this.pendingQueries.length === 0) return;
    const disjoint = gl.getParameter(this.timerExt.GPU_DISJOINT_EXT);
    while (this.pendingQueries.length > 0) {
      const q = this.pendingQueries[0];
      const available = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
      if (!available) break;
      this.pendingQueries.shift();
      if (!disjoint) {
        const ns = Number(gl.getQueryParameter(q, gl.QUERY_RESULT) || 0);
        this.lastGpuTimeMs = Number((ns / 1e6).toFixed(2));
      }
      gl.deleteQuery(q);
    }
  }

  private simulateStep(dt: number, renderFrame: boolean): void {
    this.elapsed += dt;
    const tl = evaluateMasterTimeline(this.progress);
    this.updateTargetTextures(tl.keyframeA, tl.keyframeB);

    const zScale = this.isMobileViewport ? 1.24 : 1.0;
    this.camera.position.set(tl.cameraPos[0], tl.cameraPos[1], tl.cameraPos[2] * zScale);
    this.camera.lookAt(0, 0, 0);

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (renderFrame) {
      this.pollGpuTimer(gl);
      if (this.timerExt && this.pendingQueries.length < 4) {
        this.activeQuery = gl.createQuery();
        if (this.activeQuery) {
          gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, this.activeQuery);
        }
      }
    }

    if (this.gpuCompute && this.velVar && this.posVar && this.threadMat) {
      const vu = this.velVar.material.uniforms;
      vu.uMorphT.value = tl.morphT;
      vu.uTime.value = this.elapsed;
      vu.uDt.value = dt;
      vu.uNoiseAmp.value = tl.noiseAmp;
      vu.uClothWave.value = tl.clothWave;
      vu.uFigureYaw.value = tl.figureYaw;
      vu.uScanY.value = tl.scanY;
      vu.uSnapImpulse.value = tl.snapImpulse;
      // Pointer strength eases in while the cursor moves and fades out when it rests
      const sinceMove = performance.now() - this.pointerMovedAt;
      const targetStrength = this.pointerActive && sinceMove < 900 ? 1 : 0;
      this.pointerStrength += (targetStrength - this.pointerStrength) * Math.min(1, dt * 4);
      vu.uPointerStrength.value = this.deterministic ? 0 : this.pointerStrength;
      if (this.pointerStrength > 0.001) {
        this.pointerToWorld(vu.uPointer.value as THREE.Vector3);
      }
      this.posVar.material.uniforms.uDt.value = dt;

      this.gpuCompute.compute();

      if (renderFrame) {
        const tu = this.threadMat.uniforms;
        tu.uPositionTex.value = this.gpuCompute.getCurrentRenderTarget(this.posVar).texture;
        tu.uVelocityTex.value = this.gpuCompute.getCurrentRenderTarget(this.velVar).texture;
        tu.uMorphT.value = tl.morphT;
        tu.uWeaveAlign.value = tl.weaveAlign;
        tu.uFocusDist.value = tl.focusDist;
        tu.uDofStrength.value = tl.dofStrength;
        tu.uIkatMix.value = tl.ikatMix;
        tu.uTurmericMix.value = tl.turmericMix;
        tu.uVermilionMix.value = tl.vermilionMix;
        tu.uAlphaScale.value = TIER_CONFIGS[this.tier].alphaScale;
        tu.uTorch.value = this.deterministic ? 0 : this.pointerStrength;
        tu.uTime.value = this.elapsed;
      }
    }

    if (renderFrame) this.updateKurta(tl.progress, tl.figureYaw);

    if (renderFrame) {
      const cfg = TIER_CONFIGS[this.tier];
      if (this.rtScene && this.rtBloomA && this.rtBloomB && this.bloomMat && this.gradeMat && this.postQuad) {
        this.renderer.setRenderTarget(this.rtScene);
        this.renderer.clear();
        this.renderer.render(this.scene, this.camera);

        if (cfg.bloom) {
          this.postQuad.material = this.bloomMat;
          this.bloomMat.uniforms.tDiffuse.value = this.rtScene.texture;
          this.bloomMat.uniforms.uIsExtractPass.value = 1.0;
          this.renderer.setRenderTarget(this.rtBloomA);
          this.renderer.render(this.postScene, this.postCamera);

          this.bloomMat.uniforms.tDiffuse.value = this.rtBloomA.texture;
          this.bloomMat.uniforms.uIsExtractPass.value = 0.0;
          this.renderer.setRenderTarget(this.rtBloomB);
          this.renderer.render(this.postScene, this.postCamera);
        }

        this.postQuad.material = this.gradeMat;
        this.gradeMat.uniforms.tScene.value = this.rtScene.texture;
        this.gradeMat.uniforms.tBloom.value = cfg.bloom ? this.rtBloomB.texture : this.rtScene.texture;
        this.gradeMat.uniforms.uTime.value = this.elapsed;
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.postScene, this.postCamera);
      }

      if (this.timerExt && this.activeQuery) {
        gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
        this.pendingQueries.push(this.activeQuery);
        this.activeQuery = null;
      }
    }
  }

  private startLoop(): void {
    this.lastNow = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (this.disposed || this.deterministic || this.isHidden || this.isOffscreen) {
      this.rafId = null;
      return;
    }

    const rawDelta = Math.max(1, now - this.lastNow);
    this.lastNow = now;
    const dt = Math.min(0.033, rawDelta / 1000);

    if (this.autoAdapt && this.tier !== "static") {
      const decision = this.monitor.recordFrame(rawDelta, now, this.tier, this.dpr);
      if (decision) {
        if (decision.nextTier !== this.tier && decision.nextTier !== "static") {
          this.setTier(decision.nextTier, true, decision.reason || undefined);
        } else if (decision.nextDpr !== this.dpr) {
          this.dpr = decision.nextDpr;
          this.renderer.setPixelRatio(this.dpr);
          this.handleResize();
        }
      }
    }

    this.simulateStep(dt, true);

    if (this.onTelemetry && now - this.lastTelemetryEmit > 350) {
      this.lastTelemetryEmit = now;
      this.onTelemetry(this.snapshotTelemetry());
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  snapshotTelemetry(): EngineTelemetry {
    const tl = evaluateMasterTimeline(this.progress);
    const gpuTimeLabel =
      this.lastGpuTimeMs !== null
        ? `${this.lastGpuTimeMs.toFixed(2)} ms (EXT_disjoint_timer_query_webgl2)`
        : "not measured";
    return {
      tier: this.tier,
      tierReason: this.tierReason,
      particles: TIER_CONFIGS[this.tier].particles,
      dpr: this.dpr,
      gpuTimeMs: this.lastGpuTimeMs,
      gpuTimeLabel,
      actIndex: tl.actIndex,
      progress: Number(this.progress.toFixed(3)),
      renderer: this.gpuRendererName,
    };
  }

  /**
   * Act 5 ("Try the whole look"): the threads have formed a figure; a real kurta weaves itself
   * onto it from the hem up, holds while the figure turns, then frays away before Act 6.
   */
  private updateKurta(p: number, yaw: number): void {
    const k = this.kurta;
    if (!k) return;
    const smooth = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const weave = smooth(0.775, 0.84, p) * (1 - smooth(0.875, 0.905, p));
    k.group.visible = weave > 0.002;
    if (!k.group.visible) return;
    // Model space of the /silk kurta (hem -1.45, neck 1.22) scaled onto the figure (hem -0.24, neck 0.85)
    k.group.scale.setScalar(0.41);
    k.group.position.set(0, 0.35, 0);
    k.group.rotation.set(0, yaw + Math.sin(this.elapsed * 0.6) * 0.05, 0);
    // Shot silk in the page's own colours: sindoor turning to zari, with zari borders
    this.kurtaColA.copy(this.palette.sindoor).multiplyScalar(0.5);
    this.kurtaColB.copy(this.palette.sindoor).lerp(this.palette.zari, 0.6).multiplyScalar(0.9);
    k.update({
      time: this.elapsed,
      wind: 0,
      colA: this.kurtaColA,
      colB: this.kurtaColB,
      gold: this.palette.zari,
      fade: Math.min(1, weave * 1.6),
      revealY: -0.3 + weave * 1.25,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("pointermove", this.handlePointerMove);
    document.documentElement.removeEventListener("pointerleave", this.handlePointerLeave);
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.observer?.disconnect();

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    for (const q of this.pendingQueries) {
      gl.deleteQuery(q);
    }
    this.pendingQueries = [];

    this.disposeTierResources();
    this.kurta?.dispose();
    this.kurta = null;
    this.rtScene?.dispose();
    this.rtBloomA?.dispose();
    this.rtBloomB?.dispose();
    this.postQuad?.geometry.dispose();
    this.bloomMat?.dispose();
    this.gradeMat?.dispose();
    this.renderer.dispose();
    // Free the GPU memory now instead of whenever the browser collects the canvas
    this.renderer.forceContextLoss();
    this.targetCache.clear();
    const w = window as unknown as Record<string, unknown>;
    // The bench handle closes over this engine and would keep it alive after the page leaves
    if ((w.__FT_3D_BENCH__ as { owner?: unknown } | undefined)?.owner === this) {
      delete w.__FT_3D_BENCH__;
    }
  }
}
