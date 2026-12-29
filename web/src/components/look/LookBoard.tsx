"use client";

import { useRef, useState, type CSSProperties } from "react";
import { GarmentFlat } from "./flats";

/**
 * An outfit as an editorial flat lay: each piece's cut-out photo (or its technical flat until a
 * photo exists) placed where a stylist would put it, with soft shadows and a slight hover depth.
 * The same component renders the big board in Outfit Builder and the small ones on cards.
 */

export interface LookPiece {
  id: string;
  slot: string;
  category: string;
  pattern?: string | null;
  primary_color: { name?: string; hex: string };
  cutout_url?: string | null;
}

type Box = { x: number; y: number; w: number; h: number; r: number; z: number; depth: number };

// Percent positions on a 4:5 board
const PLACES: Record<string, Box> = {
  outer: { x: 3, y: 4, w: 48, h: 46, r: -4, z: 4, depth: 10 },
  top: { x: 26, y: 3, w: 48, h: 44, r: 2, z: 3, depth: 8 },
  one_piece: { x: 20, y: 3, w: 54, h: 82, r: -1, z: 2, depth: 6 },
  bottom: { x: 24, y: 40, w: 44, h: 54, r: -2, z: 1, depth: 4 },
  footwear: { x: 66, y: 74, w: 32, h: 22, r: 6, z: 6, depth: 14 },
  bag: { x: 70, y: 44, w: 27, h: 28, r: 4, z: 5, depth: 12 },
  accessory: { x: 70, y: 6, w: 26, h: 32, r: -6, z: 7, depth: 16 },
};

/** One piece per slot (last picked wins); a one-piece and a top/bottom replace each other. */
export function arrange<T extends LookPiece>(pieces: T[]): T[] {
  const bySlot = new Map<string, T>();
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

function placeFor(p: LookPiece, all: LookPiece[]): Box {
  const base = PLACES[p.slot] ?? PLACES.accessory;
  const hasOuter = all.some((a) => a.slot === "outer");
  // with a jacket on the left, the top moves right so both read
  if (p.slot === "top" && hasOuter) return { ...base, x: 44, w: 42, h: 40 };
  if (p.slot === "one_piece" && hasOuter) return { ...base, x: 34, w: 46 };
  if (p.slot === "bottom" && !all.some((a) => a.slot === "top" || a.slot === "outer")) return { ...base, y: 18, h: 64 };
  return base;
}

export function LookBoard({
  pieces,
  size = "lg",
  className = "",
  onPieceClick,
}: {
  pieces: LookPiece[];
  size?: "sm" | "lg";
  className?: string;
  onPieceClick?: (id: string) => void;
}) {
  const shown = arrange(pieces);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLDivElement | null>(null);
  const lg = size === "lg";

  return (
    <div
      ref={ref}
      onPointerMove={(e) => {
        if (!lg || e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        setTilt({ x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 });
      }}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
      className={`ft-lookboard relative aspect-[4/5] w-full overflow-hidden ${lg ? "rounded-3xl" : "rounded-2xl"} ${className}`}
    >
      {shown.length === 0 && lg && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
          <span className="ft-lookboard-mark">Your look</span>
          <p className="max-w-[16rem] text-xs text-zinc-500">Pick pieces from your closet below and they&rsquo;ll be laid out here.</p>
        </div>
      )}
      {shown.map((p, i) => {
        const b = placeFor(p, shown);
        const photo = p.cutout_url && !broken[p.id];
        const style: CSSProperties = {
          left: `${b.x}%`,
          top: `${b.y}%`,
          width: `${b.w}%`,
          height: `${b.h}%`,
          zIndex: b.z,
          transform: `translate(${tilt.x * b.depth}px, ${tilt.y * b.depth}px) rotate(${b.r}deg)`,
          animationDelay: `${i * 70}ms`,
        };
        const label = `${p.primary_color.name ?? ""} ${p.category.replace(/_/g, " ")}`.trim();
        const inner = photo ? (
          <img
            src={p.cutout_url!}
            alt={label}
            loading="lazy"
            decoding="async"
            onError={() => setBroken((s) => ({ ...s, [p.id]: true }))}
            className="h-full w-full object-contain"
          />
        ) : (
          <GarmentFlat
            id={`${size}-${p.id}`}
            category={p.category}
            slot={p.slot}
            hex={p.primary_color.hex}
            pattern={p.pattern}
            className="h-full w-full"
          />
        );
        return onPieceClick ? (
          <button
            key={p.id}
            type="button"
            onClick={() => onPieceClick(p.id)}
            aria-label={`Remove ${label}`}
            className="ft-lookpiece absolute"
            style={style}
          >
            {inner}
          </button>
        ) : (
          <div key={p.id} className="ft-lookpiece absolute" style={style}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

/** Draw the board onto a canvas and download it as a PNG (photos and flats alike). */
export async function downloadLook(board: HTMLElement, filename: string) {
  const W = 1200;
  const H = 1500;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#f7f1e8");
  grad.addColorStop(1, "#ede2d2");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  const rect = board.getBoundingClientRect();
  const sx = W / rect.width;
  const sy = H / rect.height;
  const els = Array.from(board.querySelectorAll<HTMLElement>(".ft-lookpiece")).sort(
    (a, b) => Number(a.style.zIndex) - Number(b.style.zIndex)
  );
  for (const el of els) {
    const left = (parseFloat(el.style.left) / 100) * rect.width;
    const top = (parseFloat(el.style.top) / 100) * rect.height;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const rot = Number(/rotate\(([-\d.]+)deg\)/.exec(el.style.transform)?.[1] ?? 0);
    let src: string | null = null;
    const img = el.querySelector("img");
    const svg = el.querySelector("svg");
    if (img) src = img.currentSrc || img.src;
    else if (svg) src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    if (!src) continue;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;
    try {
      await image.decode();
    } catch {
      continue;
    }
    const iw = image.naturalWidth || w;
    const ih = image.naturalHeight || h;
    const fit = Math.min((w * sx) / iw, (h * sy) / ih);
    const dw = iw * fit;
    const dh = ih * fit;
    ctx.save();
    ctx.translate((left + w / 2) * sx, (top + h / 2) * sy);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.shadowColor = "rgba(60,40,20,0.22)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 14;
    ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }
  ctx.fillStyle = "rgba(43,38,34,0.55)";
  ctx.font = "600 26px system-ui, sans-serif";
  ctx.fillText("FASHION TWIN", 48, H - 48);
  let url: string;
  try {
    url = canvas.toDataURL("image/png");
  } catch {
    return; // a photo without CORS headers tainted the canvas
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
}
