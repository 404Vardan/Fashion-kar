"use client";

import { useEffect, useRef, useState } from "react";
import { Download, RotateCcw } from "lucide-react";
import type { FigureStyle } from "./body";
import type { OutfitPiece } from "./garments";
import type { FittingRoom } from "./stage";

/**
 * React wrapper for the 3D fitting room. Loaded with next/dynamic (ssr: false) so Three.js stays
 * out of the app shell; falls back to colour swatches where WebGL isn't available.
 */
export default function OutfitStage({
  pieces,
  title = "my-look",
  focus = false,
}: {
  pieces: OutfitPiece[];
  title?: string;
  /** frame the camera on the garments instead of the whole figure (single-piece viewer) */
  focus?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<FittingRoom | null>(null);
  const [failed, setFailed] = useState(false);
  const [style, setStyle] = useState<FigureStyle>("ghost");
  const piecesRef = useRef(pieces);
  piecesRef.current = pieces;

  useEffect(() => {
    let cancelled = false;
    let room: FittingRoom | null = null;
    void import("./stage")
      .then(({ FittingRoom }) => {
        if (cancelled || !hostRef.current) return;
        try {
          room = new FittingRoom(hostRef.current, "ghost", { focus });
          roomRef.current = room;
          room.setPieces(piecesRef.current);
        } catch {
          setFailed(true);
        }
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      room?.dispose();
      roomRef.current = null;
    };
    // the room is built once; focus is fixed for a given viewer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    roomRef.current?.setPieces(pieces);
  }, [pieces]);

  useEffect(() => {
    roomRef.current?.setStyle(style);
  }, [style]);

  function save() {
    const url = roomRef.current?.snapshot();
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-3d.png`;
    a.click();
  }

  if (failed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex gap-2">
          {pieces.map((p) => (
            <span key={p.id} className="h-10 w-10 rounded-xl border border-zinc-200" style={{ background: p.primary_color.hex }} />
          ))}
        </div>
        <p className="text-xs text-zinc-500">3D needs WebGL, which this browser has turned off. The flat lay still works.</p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      <div className="absolute left-2 top-2">
        <div role="radiogroup" aria-label="Figure" className="flex rounded-full bg-white/75 p-0.5 text-[10px] font-semibold shadow-sm backdrop-blur">
          {(
            [
              ["ghost", "Invisible"],
              ["form", "Dress form"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={style === id}
              onClick={() => setStyle(id)}
              className={`min-h-[30px] rounded-full px-3 ${style === id ? "bg-zinc-950 text-white" : "text-zinc-700"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex items-center justify-between px-3">
        <span className="rounded-full bg-white/70 px-2.5 py-1 text-[10px] font-medium text-zinc-600 backdrop-blur">
          Drag to turn · pinch to zoom
        </span>
        <span className="pointer-events-auto flex gap-1.5">
          <button
            type="button"
            onClick={() => roomRef.current?.resetView()}
            aria-label="Reset view"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/80 text-zinc-800 shadow-sm backdrop-blur"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={save}
            aria-label="Save 3D view as image"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-zinc-950 text-white shadow-sm"
          >
            <Download className="h-4 w-4" />
          </button>
        </span>
      </div>
    </div>
  );
}
