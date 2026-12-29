import { ImageResponse } from "next/og";

// Share card for WhatsApp, X, LinkedIn, iMessage: they need a PNG/JPG, not SVG
export const alt = "Fashion Twin: match any outfit to the clothes you already own";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          color: "#f2e8da",
          background: "radial-gradient(circle at 78% 30%, #6b1631 0%, #2a0c14 45%, #0b0a09 100%)",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, letterSpacing: 8, color: "#d9b36c" }}>FASHION TWIN</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 84, lineHeight: 1.05, fontWeight: 700 }}>Cloth is data.</div>
          <div style={{ fontSize: 36, marginTop: 24, maxWidth: 900, opacity: 0.85 }}>
            Screenshot a look. See which pieces you already own, what fits instead, and what is missing.
          </div>
        </div>
        <div style={{ display: "flex", gap: 14 }}>
          {["#d9b36c", "#b8233f", "#0f5c5c", "#f2e8da"].map((c) => (
            <div key={c} style={{ width: 54, height: 12, borderRadius: 6, background: c }} />
          ))}
        </div>
      </div>
    ),
    size
  );
}
