/**
 * Fashion technical flats: the clean line drawings design studios use for garments. Shown for a
 * closet item until its photo is available, filled with the item's colour and pattern.
 * viewBox 0 0 200 240 for every flat, so they lay out alike.
 */

import type { ReactNode } from "react";

type Kind =
  | "tee"
  | "shirt"
  | "kurta"
  | "knit"
  | "hoodie"
  | "jacket"
  | "coat"
  | "trousers"
  | "shorts"
  | "skirt"
  | "lehenga"
  | "dress"
  | "gown"
  | "saree"
  | "jumpsuit"
  | "sneaker"
  | "heel"
  | "flat"
  | "boot"
  | "bag"
  | "drape"
  | "jewel"
  | "cap";

const CATEGORY_KIND: Record<string, Kind> = {
  t_shirt: "tee", polo: "tee", crop_top: "tee", choli: "tee", blouse: "shirt",
  shirt: "shirt", kurta: "kurta", short_kurti: "kurta", sweater: "knit", cardigan: "jacket",
  hoodie: "hoodie", jacket: "jacket", blazer: "jacket", nehru_jacket: "jacket", bandhgala: "jacket",
  coat: "coat", sherwani: "coat",
  jeans: "trousers", trousers: "trousers", cargo_pants: "trousers", joggers: "trousers", leggings: "trousers",
  salwar: "trousers", churidar: "trousers", palazzo: "trousers", dhoti_pants: "trousers", pyjama: "trousers",
  shorts: "shorts", skirt: "skirt", lehenga_skirt: "lehenga",
  dress: "dress", ethnic_gown: "gown", saree: "saree", jumpsuit: "jumpsuit",
  sneakers: "sneaker", heels: "heel", juttis: "flat", kolhapuris: "flat", sandals: "flat", loafers: "flat", boots: "boot",
  potli: "bag", backpack: "bag", handbag: "bag", sling_bag: "bag", tote: "bag",
  dupatta: "drape", scarf: "drape", tie: "drape",
  watch: "jewel", jewellery: "jewel", belt: "jewel", sunglasses: "jewel", cap: "cap",
};

export function flatKind(category: string, slot: string): Kind {
  return (
    CATEGORY_KIND[category] ??
    ({ top: "tee", bottom: "trousers", one_piece: "dress", outer: "jacket", footwear: "sneaker", bag: "bag" } as Record<string, Kind>)[slot] ??
    "jewel"
  );
}

const STITCH = { fill: "none", strokeDasharray: "3 3", strokeOpacity: 0.45 } as const;

function shapes(kind: Kind): { body: string; details: ReactNode } {
  switch (kind) {
    case "tee":
      return {
        body: "M72 22 L54 28 L18 52 L32 90 L54 80 L54 224 L146 224 L146 80 L168 90 L182 52 L146 28 L128 22 Q100 44 72 22 Z",
        details: (
          <>
            <path d="M74 24 Q100 50 126 24" fill="none" />
            <path d="M58 82 L54 224 M142 82 L146 224" {...STITCH} />
            <path d="M54 214 L146 214" {...STITCH} />
          </>
        ),
      };
    case "shirt":
      return {
        body: "M74 18 L54 26 L28 50 L14 198 L38 202 L58 92 L56 226 L144 226 L142 92 L162 202 L186 198 L172 50 L146 26 L126 18 L100 42 Z",
        details: (
          <>
            <path d="M74 18 L86 48 L100 42 L114 48 L126 18" fill="none" />
            <path d="M100 42 L100 226" fill="none" />
            {[64, 96, 128, 160, 192].map((y) => (
              <circle key={y} cx="104" cy={y} r="2.2" />
            ))}
            <path d="M16 184 L38 188 M184 184 L162 188" {...STITCH} />
            <rect x="112" y="78" width="20" height="22" rx="2" fill="none" strokeOpacity="0.6" />
          </>
        ),
      };
    case "kurta":
      return {
        body: "M76 14 L58 22 L28 46 L18 148 L40 152 L56 84 L52 232 L148 232 L144 84 L160 152 L182 148 L172 46 L142 22 L124 14 L100 36 Z",
        details: (
          <>
            <path d="M76 14 Q100 44 124 14" fill="none" />
            <path d="M100 36 L100 92" fill="none" />
            {[50, 64, 78].map((y) => (
              <circle key={y} cx="100" cy={y} r="2" />
            ))}
            <path d="M56 170 L54 232 M144 170 L146 232" fill="none" strokeOpacity="0.6" />
            <path d="M52 220 L148 220" {...STITCH} />
            <path d="M20 136 L42 140 M180 136 L158 140" {...STITCH} />
          </>
        ),
      };
    case "knit":
    case "hoodie":
      return {
        body: "M72 24 L52 30 L26 54 L14 196 L40 200 L58 96 L56 222 L144 222 L142 96 L160 200 L186 196 L174 54 L148 30 L128 24 Q100 42 72 24 Z",
        details: (
          <>
            {kind === "hoodie" ? (
              <>
                <path d="M72 24 Q66 -2 100 -4 Q134 -2 128 24" fill="none" />
                <path d="M92 40 L90 74 M108 40 L110 74" fill="none" strokeOpacity="0.7" />
                <path d="M70 150 L130 150 L136 190 L64 190 Z" fill="none" strokeOpacity="0.6" />
              </>
            ) : (
              <path d="M72 24 Q100 50 128 24 M76 28 Q100 54 124 28" fill="none" />
            )}
            {[60, 70, 80, 90, 100, 110, 120, 130, 140].map((x) => (
              <path key={x} d={`M${x} 206 L${x} 222`} strokeOpacity="0.4" />
            ))}
            <path d="M14 182 L40 186 M186 182 L160 186" fill="none" />
          </>
        ),
      };
    case "jacket":
    case "coat": {
      const hem = kind === "coat" ? 236 : 214;
      return {
        body: `M74 16 L52 24 L26 50 L12 200 L38 204 L58 94 L54 ${hem} L146 ${hem} L142 94 L162 204 L188 200 L174 50 L148 24 L126 16 L100 40 Z`,
        details: (
          <>
            <path d="M74 16 L90 66 L100 112 L110 66 L126 16" fill="none" />
            <path d="M90 66 L80 60 M110 66 L120 60" fill="none" />
            <path d={`M100 112 L100 ${hem}`} fill="none" />
            <circle cx="104" cy="130" r="2.4" />
            <circle cx="104" cy="160" r="2.4" />
            <path d="M66 150 L86 150 M114 150 L134 150" fill="none" strokeOpacity="0.7" />
            <path d="M58 94 L54 214 M142 94 L146 214" {...STITCH} />
          </>
        ),
      };
    }
    case "trousers":
      return {
        body: "M56 10 L144 10 L154 234 L110 234 L100 74 L90 234 L46 234 Z",
        details: (
          <>
            <path d="M56 24 L144 24" fill="none" />
            <path d="M100 24 L100 74" fill="none" />
            <path d="M60 30 Q74 50 86 30 M140 30 Q126 50 114 30" fill="none" strokeOpacity="0.7" />
            <path d="M72 40 L68 230 M128 40 L132 230" {...STITCH} />
            {[64, 82, 100, 118, 136].map((x) => (
              <path key={x} d={`M${x} 10 L${x} 24`} strokeOpacity="0.5" />
            ))}
          </>
        ),
      };
    case "shorts":
      return {
        body: "M56 40 L144 40 L156 166 L108 170 L100 104 L92 170 L44 166 Z",
        details: (
          <>
            <path d="M56 54 L144 54 M100 54 L100 104" fill="none" />
            <path d="M48 154 L92 158 M152 154 L108 158" {...STITCH} />
          </>
        ),
      };
    case "skirt":
      return {
        body: "M70 20 L130 20 L170 210 Q100 224 30 210 Z",
        details: (
          <>
            <path d="M70 34 L130 34" fill="none" />
            <path d="M86 34 L70 214 M114 34 L130 214 M100 34 L100 218" {...STITCH} />
          </>
        ),
      };
    case "lehenga":
      return {
        body: "M80 10 L120 10 L192 222 Q100 240 8 222 Z",
        details: (
          <>
            <path d="M80 22 L120 22" fill="none" />
            <path d="M18 204 Q100 222 182 204" fill="none" strokeWidth="6" strokeOpacity="0.35" />
            <path d="M90 22 L40 214 M110 22 L160 214 M100 22 L100 224 M84 22 L20 210 M116 22 L180 210" {...STITCH} />
          </>
        ),
      };
    case "dress":
    case "gown": {
      const hem = kind === "gown" ? 236 : 206;
      const flare = kind === "gown" ? 18 : 40;
      return {
        body: `M80 10 L68 18 L64 72 L76 104 L${flare} ${hem} Q100 ${hem + 12} ${200 - flare} ${hem} L124 104 L136 72 L132 18 L120 10 Q100 32 80 10 Z`,
        details: (
          <>
            <path d="M80 10 Q100 34 120 10" fill="none" />
            <path d="M74 104 L126 104" fill="none" />
            <path d={`M90 104 L70 ${hem} M110 104 L130 ${hem}`} {...STITCH} />
          </>
        ),
      };
    }
    case "saree":
      return {
        body: "M70 12 L130 12 L134 40 L124 46 L146 232 Q100 242 54 232 L76 46 L66 40 Z",
        details: (
          <>
            <path d="M66 40 L134 40" fill="none" />
            <path d="M70 12 Q100 30 130 12" fill="none" />
            <path d="M124 46 L76 46 L60 132 Q96 120 158 150 L170 138 Z" fill="currentColor" fillOpacity="0.16" />
            <path d="M84 150 L80 234 M94 146 L92 236 M104 144 L104 238 M114 146 L116 236" {...STITCH} />
            <path d="M58 222 Q100 234 142 222" fill="none" strokeWidth="5" strokeOpacity="0.35" />
          </>
        ),
      };
    case "jumpsuit":
      return {
        body: "M76 10 L58 18 L34 40 L26 92 L46 96 L58 60 L56 112 L50 234 L94 234 L100 130 L106 234 L150 234 L144 112 L142 60 L154 96 L174 92 L166 40 L142 18 L124 10 L100 30 Z",
        details: (
          <>
            <path d="M76 10 L100 30 L124 10" fill="none" />
            <path d="M56 112 L144 112" fill="none" />
            <path d="M100 30 L100 112" {...STITCH} />
          </>
        ),
      };
    case "sneaker":
      return {
        body: "M16 150 Q18 116 50 108 L92 98 Q112 94 124 106 L152 122 Q184 128 186 150 L186 164 L16 164 Z",
        details: (
          <>
            <path d="M16 150 L186 150" fill="none" />
            <path d="M70 108 L80 126 M84 104 L94 122 M98 101 L108 118" fill="none" strokeOpacity="0.7" />
            <path d="M130 112 Q140 136 172 140" {...STITCH} />
          </>
        ),
      };
    case "heel":
      return {
        body: "M30 112 Q38 100 56 104 L120 120 Q160 128 178 150 L180 158 L126 156 Q86 150 60 140 L46 204 L38 204 L40 140 Q26 128 30 112 Z",
        details: <path d="M62 112 Q90 136 128 140" {...STITCH} />,
      };
    case "flat":
      return {
        body: "M16 150 Q20 126 54 120 L120 116 Q168 116 186 140 L188 156 L16 156 Z",
        details: (
          <>
            <path d="M70 120 Q110 140 160 124" fill="none" />
            <path d="M24 146 L182 146" {...STITCH} />
          </>
        ),
      };
    case "boot":
      return {
        body: "M50 40 L106 40 L110 118 L156 128 Q186 136 186 158 L186 170 L40 170 L44 120 Z",
        details: (
          <>
            <path d="M40 156 L186 156" fill="none" />
            <path d="M58 52 L58 120 M98 52 L100 120" {...STITCH} />
          </>
        ),
      };
    case "bag":
      return {
        body: "M44 96 L156 96 L166 214 L34 214 Z",
        details: (
          <>
            <path d="M70 96 Q70 40 100 40 Q130 40 130 96" fill="none" strokeWidth="5" />
            <path d="M44 120 L156 120" fill="none" />
            <path d="M40 200 L160 200" {...STITCH} />
          </>
        ),
      };
    case "drape":
      return {
        body: "M66 14 L134 14 Q146 120 140 226 L60 226 Q54 120 66 14 Z",
        details: (
          <>
            <path d="M62 196 L138 196" fill="none" strokeWidth="5" strokeOpacity="0.35" />
            {[64, 74, 84, 94, 104, 114, 124, 134].map((x) => (
              <path key={x} d={`M${x} 226 L${x} 236`} strokeOpacity="0.6" />
            ))}
            <path d="M84 20 Q80 120 82 220 M116 20 Q120 120 118 220" {...STITCH} />
          </>
        ),
      };
    case "cap":
      return {
        body: "M40 130 Q42 70 100 66 Q158 70 160 130 Z",
        details: <path d="M40 130 Q100 120 186 140 Q150 150 40 134 M100 66 L100 130" fill="none" />,
      };
    default:
      return {
        body: "M100 60 A60 60 0 1 1 99.9 60 Z",
        details: <path d="M100 80 A40 40 0 1 1 99.9 80 Z" fill="none" />,
      };
  }
}

function PatternDefs({ id, pattern, hex }: { id: string; pattern: string; hex: string }) {
  const c = "rgba(0,0,0,0.22)";
  const light = "rgba(255,255,255,0.55)";
  switch (pattern) {
    case "stripe":
      return (
        <pattern id={id} width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="12" height="12" fill={hex} />
          <rect width="3.5" height="12" fill={c} />
        </pattern>
      );
    case "check":
      return (
        <pattern id={id} width="20" height="20" patternUnits="userSpaceOnUse">
          <rect width="20" height="20" fill={hex} />
          <rect width="7" height="20" fill={c} opacity="0.6" />
          <rect width="20" height="7" fill={c} opacity="0.6" />
        </pattern>
      );
    case "floral":
      return (
        <pattern id={id} width="26" height="26" patternUnits="userSpaceOnUse">
          <rect width="26" height="26" fill={hex} />
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="13" cy="9" rx="2" ry="3.6" fill={light} transform={`rotate(${a} 13 13)`} />
          ))}
          <circle cx="13" cy="13" r="1.8" fill="rgba(200,150,60,0.9)" />
        </pattern>
      );
    case "print":
      return (
        <pattern id={id} width="14" height="14" patternUnits="userSpaceOnUse">
          <rect width="14" height="14" fill={hex} />
          <circle cx="7" cy="7" r="2.2" fill={c} />
        </pattern>
      );
    case "embroidered":
      return (
        <pattern id={id} width="22" height="22" patternUnits="userSpaceOnUse">
          <rect width="22" height="22" fill={hex} />
          {[0, 60, 120].map((a) => (
            <ellipse key={a} cx="11" cy="11" rx="5" ry="1.6" fill="none" stroke={light} strokeWidth="0.9" transform={`rotate(${a} 11 11)`} />
          ))}
        </pattern>
      );
    default:
      return (
        <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill={hex} />
          <path d="M0 6 L6 0" stroke="rgba(0,0,0,0.035)" strokeWidth="1" />
        </pattern>
      );
  }
}

function isDark(hex: string): boolean {
  const h = hex.replace("#", "");
  if (h.length < 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 90;
}

export function GarmentFlat({
  id,
  category,
  slot,
  hex,
  pattern = "solid",
  className,
}: {
  id: string;
  category: string;
  slot: string;
  hex: string;
  pattern?: string | null;
  className?: string;
}) {
  const kind = flatKind(category, slot);
  const { body, details } = shapes(kind);
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, "");
  const fillId = `fab-${safe}`;
  const shadeId = `shade-${safe}`;
  const line = isDark(hex) ? "#e9e2d6" : "#2b2622";
  return (
    <svg viewBox="-4 -8 208 252" className={className} role="img" aria-label={`${category.replace(/_/g, " ")} drawing`}>
      <defs>
        <PatternDefs id={fillId} pattern={pattern || "solid"} hex={hex} />
        <linearGradient id={shadeId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.14" />
        </linearGradient>
      </defs>
      <g stroke={line} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" fill={line} color={line}>
        <path d={body} fill={`url(#${fillId})`} />
        <path d={body} fill={`url(#${shadeId})`} stroke="none" />
        {details}
      </g>
    </svg>
  );
}
