/**
 * Garment outlines (kurta, blazer, lehenga) embroidered in gold running stitch. Each stitches
 * itself in as its section is scrolled through, driven by the --p custom property that FxSpot
 * sets on the [data-progress] wrapper.
 */
const GARMENTS = [
  {
    name: "Kurta",
    d: "M30 8 Q40 18 50 8 L60 12 L74 22 L70 46 L62 44 L62 92 L18 92 L18 44 L10 46 L6 22 L20 12 Z M40 13 L40 34 M18 74 L24 74 M62 74 L56 74",
  },
  {
    name: "Blazer",
    d: "M28 8 L18 12 L8 22 L6 60 L14 60 L16 34 L16 88 L64 88 L64 34 L66 60 L74 60 L72 22 L62 12 L52 8 L40 42 Z M28 8 L33 30 L40 42 M52 8 L47 30 L40 42 M40 52 L40 53 M40 64 L40 65 M24 66 L32 66",
  },
  {
    name: "Lehenga",
    d: "M26 10 L54 10 L56 22 L24 22 Z M24 22 L8 92 Q40 100 72 92 L56 22 M32 24 L22 93 M40 24 L40 96 M48 24 L58 93 M12 80 Q40 88 68 80",
  },
];

export function Embroidery() {
  return (
    <div aria-hidden="true" data-progress className="ft-embroider ft-reveal mt-7 flex gap-5">
      {GARMENTS.map((g, i) => (
        <figure key={g.name} style={{ ["--k" as string]: i }} className="flex flex-col items-center gap-2">
          <svg viewBox="0 0 80 100" className="h-16 w-14 md:h-20 md:w-16">
            <defs>
              <mask id={`ft-emb-${i}`} maskUnits="userSpaceOnUse" x="0" y="0" width="80" height="100">
                <path d={g.d} pathLength={1} className="ft-emb-reveal" />
              </mask>
            </defs>
            <path d={g.d} className="ft-emb-guide" />
            <path d={g.d} mask={`url(#ft-emb-${i})`} className="ft-emb-thread" />
          </svg>
          <figcaption className="ft-emb-label">{g.name}</figcaption>
        </figure>
      ))}
    </div>
  );
}
