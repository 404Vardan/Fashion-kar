"use client";

// Last-resort boundary: replaces the root layout when it fails, so it brings its own <html>.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0a09", color: "#f2e8da", fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 24 }}>
        <div>
          <h1 style={{ fontSize: 28, margin: "0 0 12px" }}>Something went wrong</h1>
          <p style={{ opacity: 0.75, margin: "0 0 24px" }}>
            Please try again. If it keeps happening, reload the page.
            {error.digest ? ` (ref ${error.digest})` : ""}
          </p>
          <button onClick={reset} style={{ background: "#d9b36c", color: "#1e0a0f", border: 0, borderRadius: 999, padding: "12px 24px", fontWeight: 600, cursor: "pointer" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
