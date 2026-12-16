export type ExperienceTier = "high" | "mid" | "low" | "static";

export interface TierConfig {
  tier: ExperienceTier;
  texSize: number;
  particles: number;
  maxDpr: number;
  bloom: boolean;
  chromaticAberration: boolean;
  grain: boolean;
  frameBudgetMs: number;
}

export const TIER_CONFIGS: Record<ExperienceTier, TierConfig> = {
  high: {
    tier: "high",
    texSize: 512,
    particles: 262_144,
    maxDpr: 2.0,
    bloom: true,
    chromaticAberration: true,
    grain: true,
    frameBudgetMs: 22.0,
  },
  mid: {
    tier: "mid",
    texSize: 256,
    particles: 65_536,
    maxDpr: 1.5,
    bloom: true,
    chromaticAberration: false,
    grain: false,
    frameBudgetMs: 36.0,
  },
  low: {
    tier: "low",
    texSize: 128,
    particles: 16_384,
    maxDpr: 1.0,
    bloom: false,
    chromaticAberration: false,
    grain: false,
    frameBudgetMs: 60.0,
  },
  static: {
    tier: "static",
    texSize: 0,
    particles: 0,
    maxDpr: 1.0,
    bloom: false,
    chromaticAberration: false,
    grain: false,
    frameBudgetMs: 1000.0,
  },
};

export interface CapabilityProbeInput {
  reducedMotion: boolean;
  webgl2: boolean;
  floatTextures: boolean;
  rendererName: string;
  cores: number;
  viewportWidth: number;
}

/**
 * Pure capability classifier used at startup and in unit tests.
 * Never prompts the user to choose a tier.
 */
export function selectTierFromCapabilities(probe: CapabilityProbeInput): ExperienceTier {
  if (probe.reducedMotion || !probe.webgl2 || !probe.floatTextures) {
    return "static";
  }

  const gpu = probe.rendererName.toLowerCase();
  const isSoftware =
    gpu.includes("swiftshader") ||
    gpu.includes("llvmpipe") ||
    gpu.includes("software");
  if (isSoftware) {
    return "low";
  }

  const isMobile = probe.viewportWidth > 0 && probe.viewportWidth < 768;
  const isStrongDiscreteGpu =
    gpu.includes("nvidia") ||
    gpu.includes("geforce") ||
    gpu.includes("rtx") ||
    gpu.includes("radeon rx") ||
    gpu.includes("apple m1") ||
    gpu.includes("apple m2") ||
    gpu.includes("apple m3") ||
    gpu.includes("apple m4");

  if (!isMobile && (isStrongDiscreteGpu || probe.cores >= 8)) {
    return "high";
  }
  if (probe.cores >= 4) {
    return "mid";
  }
  return "low";
}

export function detectInitialTier(): ExperienceTier {
  if (typeof window === "undefined") {
    return "static";
  }
  const reducedMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  if (reducedMotion) {
    return "static";
  }

  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { powerPreference: "high-performance" });
  if (!gl) {
    return "static";
  }

  const extFloat =
    Boolean(gl.getExtension("EXT_color_buffer_float")) ||
    Boolean(gl.getExtension("EXT_color_buffer_half_float"));

  let rendererName = "";
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  if (dbg) {
    rendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
  }

  // Clean up probe context immediately
  gl.getExtension("WEBGL_lose_context")?.loseContext();

  return selectTierFromCapabilities({
    reducedMotion,
    webgl2: true,
    floatTextures: extFloat,
    rendererName,
    cores: navigator.hardwareConcurrency || 4,
    viewportWidth: window.innerWidth || 1280,
  });
}

export interface AdaptiveDecision {
  nextTier: ExperienceTier;
  nextDpr: number;
  reason: string | null;
}

/**
 * 1-second warm-up frame-time test + continuous live adaptation.
 * Drops DPR first, then steps down tier (high -> mid -> low) if frame time
 * stays above budget.
 */
export class AdaptiveFrameMonitor {
  private samples: number[] = [];
  private warmupDone = false;
  private warmupStartMs: number | null = null;
  private cooldownUntilMs = 0;

  recordFrame(deltaMs: number, nowMs: number, currentTier: ExperienceTier, currentDpr: number): AdaptiveDecision | null {
    if (currentTier === "static" || currentTier === "low") {
      return null;
    }
    if (this.warmupStartMs === null) {
      this.warmupStartMs = nowMs;
    }

    this.samples.push(deltaMs);
    if (this.samples.length > 45) {
      this.samples.shift();
    }

    if (!this.warmupDone && nowMs - this.warmupStartMs < 1000) {
      return null;
    }
    this.warmupDone = true;

    if (nowMs < this.cooldownUntilMs || this.samples.length < 20) {
      return null;
    }

    const sorted = [...this.samples].sort((a, b) => a - b);
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    const budget = TIER_CONFIGS[currentTier].frameBudgetMs;

    if (p75 <= budget) {
      return null;
    }

    this.cooldownUntilMs = nowMs + 2500;
    this.samples = [];

    if (currentDpr > 1.05) {
      return {
        nextTier: currentTier,
        nextDpr: Math.max(1.0, Number((currentDpr - 0.35).toFixed(2))),
        reason: `p75 ${p75.toFixed(1)}ms > ${budget}ms: reduced DPR`,
      };
    }

    const nextTier: ExperienceTier = currentTier === "high" ? "mid" : "low";
    return {
      nextTier,
      nextDpr: TIER_CONFIGS[nextTier].maxDpr,
      reason: `p75 ${p75.toFixed(1)}ms > ${budget}ms: stepped down to ${nextTier}`,
    };
  }

  reset(): void {
    this.samples = [];
    this.warmupDone = false;
    this.warmupStartMs = null;
    this.cooldownUntilMs = 0;
  }
}
