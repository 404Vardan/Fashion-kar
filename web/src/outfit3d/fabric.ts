import * as THREE from "three";

/**
 * Fabric for a garment, drawn on a canvas: the item's colour, its pattern (stripe, check,
 * floral, print, embroidered) and, when the closet photo is available, a swatch cut from the
 * middle of the cut-out and tiled around the garment, so the 3D piece wears the real print.
 * A weave normal map (twill for denim, plain weave, knit rib, satin) makes light catch the
 * threads, which is most of what makes cloth read as cloth instead of plastic.
 */

export type FabricKind = "cotton" | "denim" | "silk" | "knit" | "wool" | "leather";

export interface FabricSpec {
  hex: string;
  pattern: string;
  cutoutUrl?: string | null;
  kind: FabricKind;
}

const SIZE = 512;

function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

function isLight(hex: string): boolean {
  const c = new THREE.Color(hex);
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 0.6;
}

function drawPattern(ctx: CanvasRenderingContext2D, hex: string, pattern: string, kind: FabricKind) {
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, SIZE, SIZE);
  // dye variation: soft low-frequency mottling so solids aren't flat
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  const d = img.data;
  const grain = kind === "denim" ? 22 : kind === "silk" ? 5 : 9;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const mottle = Math.sin(x * 0.021 + Math.sin(y * 0.013) * 2) * Math.cos(y * 0.017) * 6;
      const slub = kind === "denim" ? (Math.sin(y * 0.9 + Math.sin(x * 0.05) * 3) > 0.92 ? 18 : 0) : 0;
      const n = (Math.random() - 0.5) * grain + mottle + slub;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n;
    }
  }
  ctx.putImageData(img, 0, 0);

  const contrast = isLight(hex) ? shade(hex, -0.28) : shade(hex, 0.22);
  ctx.globalAlpha = 0.85;
  switch (pattern) {
    case "stripe": {
      ctx.fillStyle = contrast;
      for (let x = 0; x < SIZE; x += 32) ctx.fillRect(x, 0, 9, SIZE);
      break;
    }
    case "check": {
      ctx.fillStyle = contrast;
      ctx.globalAlpha = 0.45;
      for (let x = 0; x < SIZE; x += 64) ctx.fillRect(x, 0, 22, SIZE);
      for (let y = 0; y < SIZE; y += 64) ctx.fillRect(0, y, SIZE, 22);
      ctx.globalAlpha = 0.7;
      for (let x = 0; x < SIZE; x += 64) ctx.fillRect(x + 40, 0, 3, SIZE);
      for (let y = 0; y < SIZE; y += 64) ctx.fillRect(0, y + 40, SIZE, 3);
      break;
    }
    case "floral": {
      const petals = [contrast, "#d9486b", "#e8b04a"];
      for (let k = 0; k < 26; k++) {
        const cx = ((k * 97) % SIZE) + (k % 3) * 13;
        const cy = ((k * 157) % SIZE) + (k % 5) * 7;
        ctx.fillStyle = petals[k % petals.length];
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2 + k;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, 8, 4.5, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#f6e7b0";
        ctx.beginPath();
        ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#3f7a4a";
        ctx.beginPath();
        ctx.ellipse(cx + 16, cy + 10, 7, 3, 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "print": {
      ctx.fillStyle = contrast;
      for (let y = 0; y < SIZE; y += 40)
        for (let x = (y / 40) % 2 ? 20 : 0; x < SIZE; x += 40) {
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      break;
    }
    case "embroidered": {
      // chikankari-style butis in thread, a zari band near the hem (v = bottom of the canvas)
      ctx.strokeStyle = isLight(hex) ? "#f4efe2" : shade(hex, 0.3);
      ctx.lineWidth = 2;
      for (let y = 30; y < SIZE - 70; y += 56)
        for (let x = (y / 56) % 2 ? 28 : 0; x < SIZE; x += 56) {
          for (let p = 0; p < 6; p++) {
            const a = (p / 6) * Math.PI * 2;
            ctx.beginPath();
            ctx.ellipse(x + Math.cos(a) * 6, y + Math.sin(a) * 6, 5, 2.4, a, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      ctx.globalAlpha = 1;
      const grad = ctx.createLinearGradient(0, SIZE - 50, 0, SIZE);
      grad.addColorStop(0, "#b8892f");
      grad.addColorStop(0.5, "#f1d48a");
      grad.addColorStop(1, "#9c6f22");
      ctx.fillStyle = grad;
      ctx.fillRect(0, SIZE - 40, SIZE, 30);
      ctx.fillStyle = "#7a531a";
      for (let x = 0; x < SIZE; x += 16) ctx.fillRect(x, SIZE - 28, 6, 6);
      break;
    }
    default:
      break;
  }
  ctx.globalAlpha = 1;
}

/** Copy a swatch from the middle of the cut-out (inside the garment) and tile it. */
function drawSwatch(ctx: CanvasRenderingContext2D, img: HTMLImageElement, hex: string): boolean {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return false;
  const sw = w * 0.34;
  const sh = h * 0.3;
  const sx = (w - sw) / 2;
  const sy = h * 0.38;
  // Bail out if the middle is mostly transparent (unusual cut-out): keep the pattern fabric
  const probe = document.createElement("canvas");
  probe.width = 24;
  probe.height = 24;
  const pctx = probe.getContext("2d");
  if (!pctx) return false;
  pctx.drawImage(img, sx, sy, sw, sh, 0, 0, 24, 24);
  let opaque = 0;
  try {
    const pd = pctx.getImageData(0, 0, 24, 24).data;
    for (let i = 3; i < pd.length; i += 4) if (pd[i] > 200) opaque++;
  } catch {
    return false; // tainted canvas (no CORS): can't use the photo
  }
  if (opaque < 24 * 24 * 0.6) return false;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const tile = SIZE / 2;
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      ctx.save();
      // mirror neighbours so the tile seams meet
      ctx.translate(x * tile + (x ? tile : 0), y * tile + (y ? tile : 0));
      ctx.scale(x ? -1 : 1, y ? -1 : 1);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tile, tile);
      ctx.restore();
    }
  return true;
}

// One weave normal map per fabric kind, shared by every garment of that kind
const weaveCache = new Map<FabricKind, THREE.Texture>();

function weaveNormal(kind: FabricKind): THREE.Texture {
  const hit = weaveCache.get(kind);
  if (hit) return hit;
  const N = 128;
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let h: number;
      switch (kind) {
        case "denim": // 3/1 twill: diagonal ribs
          h = Math.sin(((x + y) / N) * Math.PI * 2 * 16) * 0.5 + Math.sin((y / N) * Math.PI * 2 * 64) * 0.2;
          break;
        case "knit": // jersey: interlocking V loops in columns
          h = Math.abs(Math.sin((x / N) * Math.PI * 16)) * (0.6 + 0.4 * Math.sin((y / N) * Math.PI * 2 * 24 + (x % 16 < 8 ? 0 : Math.PI)));
          break;
        case "silk": // satin: long floats, barely any texture
          h = Math.sin((y / N) * Math.PI * 2 * 48) * 0.15;
          break;
        case "leather":
          h = Math.sin(x * 0.7 + Math.sin(y * 0.5) * 2) * Math.cos(y * 0.6 + Math.sin(x * 0.4)) * 0.4;
          break;
        default: // plain weave: over-under basket
          h =
            Math.sin((x / N) * Math.PI * 2 * 24) * (((y >> 2) & 1) ? 0.5 : -0.5) +
            Math.sin((y / N) * Math.PI * 2 * 24) * (((x >> 2) & 1) ? 0.5 : -0.5);
      }
      height[y * N + x] = h;
    }
  const data = new Uint8Array(N * N * 4);
  const at = (x: number, y: number) => height[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.2;
      const v = new THREE.Vector3(-dx, -dy, 1).normalize();
      const i = (y * N + x) * 4;
      data[i] = (v.x * 0.5 + 0.5) * 255;
      data[i + 1] = (v.y * 0.5 + 0.5) * 255;
      data[i + 2] = (v.z * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === "silk" ? 10 : 18, kind === "silk" ? 10 : 18);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  weaveCache.set(kind, tex);
  return tex;
}

export function makeFabric(spec: FabricSpec, repeat: [number, number] = [2, 1]): THREE.MeshPhysicalMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.MirroredRepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  if (ctx) drawPattern(ctx, spec.hex, spec.pattern, spec.kind);

  const shine: Record<FabricKind, { rough: number; sheen: number; normal: number }> = {
    cotton: { rough: 0.88, sheen: 0.5, normal: 0.35 },
    denim: { rough: 0.95, sheen: 0.25, normal: 0.55 },
    silk: { rough: 0.46, sheen: 0.9, normal: 0.18 },
    knit: { rough: 0.96, sheen: 0.7, normal: 0.6 },
    wool: { rough: 0.92, sheen: 0.6, normal: 0.4 },
    leather: { rough: 0.42, sheen: 0.05, normal: 0.3 },
  };
  const s = shine[spec.kind];
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex,
    normalMap: weaveNormal(spec.kind),
    normalScale: new THREE.Vector2(s.normal, s.normal),
    roughness: s.rough,
    sheen: s.sheen,
    sheenRoughness: spec.kind === "silk" ? 0.3 : 0.6,
    sheenColor: new THREE.Color(shade(spec.hex, 0.25)),
    side: THREE.DoubleSide,
    clearcoat: spec.kind === "leather" ? 0.4 : 0,
    clearcoatRoughness: 0.4,
    // silk shifts colour with the angle of light, like shot silk
    iridescence: spec.kind === "silk" ? 0.12 : 0,
  });

  if (spec.cutoutUrl && ctx) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      if (drawSwatch(ctx, img, spec.hex)) tex.needsUpdate = true;
    };
    img.src = spec.cutoutUrl;
  }
  return mat;
}

export function fabricKind(category: string): FabricKind {
  if (category === "jeans") return "denim";
  if (["sweater", "cardigan", "hoodie", "joggers", "leggings", "t_shirt"].includes(category)) return "knit";
  if (["saree", "lehenga_skirt", "ethnic_gown", "dupatta", "sherwani", "choli", "kurta", "scarf", "tie"].includes(category)) return "silk";
  if (["coat", "blazer", "bandhgala", "nehru_jacket"].includes(category)) return "wool";
  if (["boots", "loafers", "heels", "belt", "handbag", "juttis", "kolhapuris"].includes(category)) return "leather";
  return "cotton";
}
