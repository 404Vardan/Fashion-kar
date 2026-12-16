import * as THREE from "three";
import { GPUComputationRenderer } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import curlNoiseSource from "./shaders/curlNoise.glsl";
import simVelTemplate from "./shaders/simVel.frag.glsl";
import simPosSource from "./shaders/simPos.frag.glsl";
import threadVertSource from "./shaders/thread.vert.glsl";
import threadFragSource from "./shaders/thread.frag.glsl";
import bloomFragSource from "./shaders/bloom.frag.glsl";
import postGradeFragSource from "./shaders/postGrade.frag.glsl";
import { evaluateMasterTimeline } from "./actsData";
import { generateTargetBuffer, type KeyframeId } from "./targets";
import {
  AdaptiveFrameMonitor,
  TIER_CONFIGS,
  type ExperienceTier,
} from "./tierSelector";

const SIM_VEL_SOURCE = simVelTemplate.replace("$CURL_NOISE$", curlNoiseSource);

const FULLSCREEN_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export interface EngineTelemetry {
  tier: ExperienceTier;
  particles: number;
  dpr: number;
  fps: number;
  p50Ms: number;
  p95Ms: number;
  actIndex: number;
  progress: number;
  renderer: string;
}

export class ClothDataEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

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
  private dpr: number;
  private autoAdapt = true;
  private progress = 0;
  private elapsed = 0;
  private rafId: number | null = null;
  private lastNow = 0;
  private disposed = false;
  private isHidden = false;
  private isOffscreen = false;
  private observer: IntersectionObserver | null = null;

  private monitor = new AdaptiveFrameMonitor();
  private frameTimes: number[] = [];
  private gpuRendererName = "WebGL2";
  private onTelemetry?: (t: EngineTelemetry) => void;
  private lastTelemetryEmit = 0;

  constructor(
    canvas: HTMLCanvasElement,
    initialTier: Exclude<ExperienceTier, "static">,
    onTelemetry?: (t: EngineTelemetry) => void
  ) {
    this.canvas = canvas;
    this.tier = initialTier;
    this.dpr = Math.min(window.devicePixelRatio || 1, TIER_CONFIGS[initialTier].maxDpr);
    this.onTelemetry = onTelemetry;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setClearColor(new THREE.Color("#0B0E1A"), 1);
    this.renderer.setPixelRatio(this.dpr);

    const gl = this.renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      this.gpuRendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "WebGL2");
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
    this.camera.position.set(0, 0, 4.6);

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.initPostMaterials();
    this.rebuildTierPipeline(initialTier);
    this.handleResize();

    window.addEventListener("resize", this.handleResize);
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
      setTier: (t: Exclude<ExperienceTier, "static">) => this.setTier(t, false),
      setProgress: (p: number) => this.setProgress(p),
      getTelemetry: () => this.snapshotTelemetry(),
    };
  }

  private getTargetData(id: KeyframeId, texSize: number): Float32Array {
    const key = `${id}:${texSize}`;
    let buf = this.targetCache.get(key);
    if (!buf) {
      buf = generateTargetBuffer(id, texSize);
      this.targetCache.set(key, buf);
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
        uThreshold: { value: 0.36 },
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
        uBloomStrength: { value: 0.65 },
        uChromaticAberration: { value: 0.0022 },
        uGrainStrength: { value: 0.022 },
        uTime: { value: 0 },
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

    this.targetTexA = new THREE.DataTexture(bufA, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    this.targetTexA.needsUpdate = true;
    this.targetTexB = new THREE.DataTexture(bufB, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    this.targetTexB.needsUpdate = true;
    this.cachedKeyA = tl.keyframeA;
    this.cachedKeyB = tl.keyframeB;

    const gpu = new GPUComputationRenderer(texSize, texSize, this.renderer);
    const dtPos = gpu.createTexture();
    const dtVel = gpu.createTexture();

    // Seed initial position directly at current timeline interpolated target so mid-session
    // tier switching never flashes or restarts the film.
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
    });
    Object.assign(this.posVar.material.uniforms, {
      uDt: { value: 0.016 },
    });

    const err = gpu.init();
    if (err) {
      throw new Error(`GPUComputationRenderer init error: ${err}`);
    }
    this.gpuCompute = gpu;

    // Instanced oriented thread quads (no gl_PointSize dots)
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseQuad.index;
    instGeo.attributes.position = baseQuad.attributes.position;
    instGeo.attributes.uv = baseQuad.attributes.uv;

    const total = texSize * texSize;
    const uvRefs = new Float32Array(total * 2);
    const seeds = new Float32Array(total);
    let ptr = 0;
    for (let y = 0; y < texSize; y++) {
      for (let x = 0; x < texSize; x++) {
        const idx = y * texSize + x;
        uvRefs[ptr++] = (x + 0.5) / texSize;
        uvRefs[ptr++] = (y + 0.5) / texSize;
        seeds[idx] = ((idx * 2654435761) >>> 0) / 4294967296;
      }
    }
    instGeo.setAttribute("aUvRef", new THREE.InstancedBufferAttribute(uvRefs, 2));
    instGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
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
        uDpr: { value: this.dpr },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uIkatMix: { value: tl.ikatMix },
        uTurmericMix: { value: tl.turmericMix },
        uVermilionMix: { value: tl.vermilionMix },
        uTime: { value: this.elapsed },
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
    this.gradeMat.uniforms.uBloomStrength.value = cfg.bloom ? 0.62 : 0.0;
    this.gradeMat.uniforms.uChromaticAberration.value = cfg.chromaticAberration ? 0.0022 : 0.0;
    this.gradeMat.uniforms.uGrainStrength.value = cfg.grain ? 0.02 : 0.0;
  }

  private rebuildRenderTargets(w: number, h: number): void {
    const pw = Math.max(1, Math.floor(w * this.dpr));
    const ph = Math.max(1, Math.floor(h * this.dpr));
    const bw = Math.max(1, Math.floor(pw / 2));
    const bh = Math.max(1, Math.floor(ph / 2));

    this.rtScene?.dispose();
    this.rtBloomA?.dispose();
    this.rtBloomB?.dispose();

    const opts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    };
    this.rtScene = new THREE.WebGLRenderTarget(pw, ph, opts);
    this.rtBloomA = new THREE.WebGLRenderTarget(bw, bh, opts);
    this.rtBloomB = new THREE.WebGLRenderTarget(bw, bh, opts);

    if (this.threadMat) {
      this.threadMat.uniforms.uResolution.value.set(pw, ph);
      this.threadMat.uniforms.uDpr.value = this.dpr;
    }
    if (this.bloomMat) {
      this.bloomMat.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
    }
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect?.width || window.innerWidth));
    const h = Math.max(320, Math.floor(rect?.height || window.innerHeight));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.rebuildRenderTargets(w, h);
  };

  private handleVisibilityChange = (): void => {
    this.isHidden = document.hidden;
    this.syncLoopState();
  };

  private syncLoopState(): void {
    if (this.disposed) return;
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

  setProgress(progress: number): void {
    this.progress = Math.max(0, Math.min(1, progress));
  }

  setTier(nextTier: Exclude<ExperienceTier, "static">, autoAdapt = true): void {
    this.autoAdapt = autoAdapt;
    if (nextTier === this.tier) return;
    this.tier = nextTier;
    this.dpr = Math.min(window.devicePixelRatio || 1, TIER_CONFIGS[nextTier].maxDpr);
    this.renderer.setPixelRatio(this.dpr);
    this.monitor.reset();
    this.rebuildTierPipeline(nextTier);
    this.handleResize();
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

  private startLoop(): void {
    this.lastNow = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (this.disposed || this.isHidden || this.isOffscreen) {
      this.rafId = null;
      return;
    }

    const rawDelta = Math.max(1, now - this.lastNow);
    this.lastNow = now;
    const dt = Math.min(0.033, rawDelta / 1000);
    this.elapsed += dt;

    this.frameTimes.push(rawDelta);
    if (this.frameTimes.length > 60) {
      this.frameTimes.shift();
    }

    if (this.autoAdapt && this.tier !== "static") {
      const decision = this.monitor.recordFrame(rawDelta, now, this.tier, this.dpr);
      if (decision) {
        if (decision.nextTier !== this.tier && decision.nextTier !== "static") {
          this.setTier(decision.nextTier, true);
        } else if (decision.nextDpr !== this.dpr) {
          this.dpr = decision.nextDpr;
          this.renderer.setPixelRatio(this.dpr);
          this.handleResize();
        }
      }
    }

    const tl = evaluateMasterTimeline(this.progress);
    this.updateTargetTextures(tl.keyframeA, tl.keyframeB);

    this.camera.position.set(tl.cameraPos[0], tl.cameraPos[1], tl.cameraPos[2]);
    this.camera.lookAt(0, 0, 0);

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
      this.posVar.material.uniforms.uDt.value = dt;

      this.gpuCompute.compute();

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
      tu.uTime.value = this.elapsed;
    }

    // Render scene -> HDR target -> optional bloom -> single-pass postGrade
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

    if (this.onTelemetry && now - this.lastTelemetryEmit > 350) {
      this.lastTelemetryEmit = now;
      this.onTelemetry(this.snapshotTelemetry());
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  snapshotTelemetry(): EngineTelemetry {
    const sorted = this.frameTimes.length
      ? [...this.frameTimes].sort((a, b) => a - b)
      : [16.6];
    const p50Ms = sorted[Math.floor(sorted.length * 0.5)] || 16.6;
    const p95Ms = sorted[Math.floor(sorted.length * 0.95)] || 16.6;
    const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const tl = evaluateMasterTimeline(this.progress);
    return {
      tier: this.tier,
      particles: TIER_CONFIGS[this.tier].particles,
      dpr: this.dpr,
      fps: Math.round(1000 / Math.max(1, avg)),
      p50Ms: Number(p50Ms.toFixed(1)),
      p95Ms: Number(p95Ms.toFixed(1)),
      actIndex: tl.actIndex,
      progress: Number(this.progress.toFixed(3)),
      renderer: this.gpuRendererName,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("resize", this.handleResize);
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.observer?.disconnect();

    this.disposeTierResources();
    this.rtScene?.dispose();
    this.rtBloomA?.dispose();
    this.rtBloomB?.dispose();
    this.postQuad?.geometry.dispose();
    this.bloomMat?.dispose();
    this.gradeMat?.dispose();
    this.renderer.dispose();
    this.targetCache.clear();
  }
}
