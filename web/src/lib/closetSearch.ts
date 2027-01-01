/**
 * Closet search: free text plus colour, occasion and dress-level filters, all applied in the browser.
 * Pure functions so the page stays simple and the rules can be tested without React.
 */

export interface SearchableItem {
  id: string;
  slot: string;
  family?: string | null;
  category: string;
  primary_color: { name: string; hex: string };
  pattern?: string | null;
  fit?: string | null;
  formality: number;
  style_tags: string[];
  occasion_tags: string[];
}

export type DressLevel = "casual" | "smart" | "dressy";
export type ClosetSort = "recent" | "colour" | "dressy";

export interface ClosetQuery {
  q: string;
  colours: string[]; // lower-case colour names
  occasion: string | null;
  level: DressLevel | null;
  sort: ClosetSort;
}

export const EMPTY_QUERY: ClosetQuery = { q: "", colours: [], occasion: null, level: null, sort: "recent" };

// formality is 0-4 (very casual, casual, smart casual, smart, formal), as in api/config/formality_defaults.json
export const DRESS_LEVELS: { id: DressLevel; label: string; test: (f: number) => boolean }[] = [
  { id: "casual", label: "Casual", test: (f) => f <= 1 },
  { id: "smart", label: "Smart", test: (f) => f > 1 && f < 3 },
  { id: "dressy", label: "Dressy", test: (f) => f >= 3 },
];

// Words people type that the tags don't use. Each maps to the words the item text contains.
const SYNONYMS: Record<string, string[]> = {
  tee: ["t shirt"],
  tshirt: ["t shirt"],
  shoes: ["footwear"],
  shoe: ["footwear"],
  sneakers: ["sneaker"],
  pants: ["trousers", "trouser", "bottom"],
  pant: ["trousers", "trouser", "bottom"],
  dress: ["one piece", "dress"],
  jacket: ["outer", "jacket"],
  layer: ["outer"],
  ethnic: ["indian", "ethnic"],
  desi: ["indian", "ethnic"],
  shaadi: ["wedding"],
  wedding: ["wedding", "festive"],
  party: ["party", "evening"],
  work: ["office"],
  formal: ["formal", "office"],
  grey: ["gray", "grey"],
  gray: ["gray", "grey"],
};

const norm = (s: string) => s.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

/** Everything a person might search an item by, as one lower-case string. */
export function itemText(item: SearchableItem): string {
  return norm(
    [
      item.category,
      item.slot,
      item.family ?? "",
      item.primary_color.name,
      item.pattern ?? "",
      item.fit ?? "",
      ...item.style_tags,
      ...item.occasion_tags,
    ].join(" ")
  );
}

/**
 * Every word must match the start of a word in the item (directly or through a synonym), so
 * "black kurta" narrows rather than widens, "kur" finds kurtas while typing, and "dress" doesn't hit "dressy".
 */
export function matchesText(item: SearchableItem, q: string): boolean {
  const words = norm(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  const text = " " + itemText(item);
  const has = (w: string) => text.includes(" " + w);
  return words.every((w) => has(w) || (SYNONYMS[w] ?? []).some(has));
}

function hue(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 999;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return 400 + (1 - max) * 100; // neutrals after colours, white to black
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
}

export function searchCloset<T extends SearchableItem>(items: T[], query: ClosetQuery): T[] {
  const level = DRESS_LEVELS.find((d) => d.id === query.level);
  const out = items.filter(
    (i) =>
      matchesText(i, query.q) &&
      (!query.colours.length || query.colours.includes(i.primary_color.name.toLowerCase())) &&
      (!query.occasion || i.occasion_tags.includes(query.occasion)) &&
      (!level || level.test(i.formality))
  );
  if (query.sort === "colour") return [...out].sort((a, b) => hue(a.primary_color.hex) - hue(b.primary_color.hex));
  if (query.sort === "dressy") return [...out].sort((a, b) => b.formality - a.formality);
  return out; // "recent": the order the closet loaded in, newest first
}

/** Colours and occasions actually present in the closet, most common first, for the filter chips. */
export function facets(items: SearchableItem[]) {
  const colours = new Map<string, { name: string; hex: string; n: number }>();
  const occasions = new Map<string, number>();
  for (const i of items) {
    const key = i.primary_color.name.toLowerCase();
    colours.set(key, { name: i.primary_color.name, hex: i.primary_color.hex, n: (colours.get(key)?.n ?? 0) + 1 });
    for (const o of new Set(i.occasion_tags)) occasions.set(o, (occasions.get(o) ?? 0) + 1);
  }
  return {
    colours: [...colours.entries()].sort((a, b) => b[1].n - a[1].n).map(([key, v]) => ({ key, ...v })),
    occasions: [...occasions.entries()].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n })),
  };
}

export function isFiltering(q: ClosetQuery): boolean {
  return Boolean(q.q.trim() || q.colours.length || q.occasion || q.level);
}

/** Kept in the URL so the back button from a garment page returns to the same results. */
export function queryToParams(q: ClosetQuery): string {
  const p = new URLSearchParams();
  if (q.q.trim()) p.set("q", q.q.trim());
  if (q.colours.length) p.set("colour", q.colours.join(","));
  if (q.occasion) p.set("occasion", q.occasion);
  if (q.level) p.set("level", q.level);
  if (q.sort !== "recent") p.set("sort", q.sort);
  return p.toString();
}

export function queryFromParams(params: URLSearchParams): ClosetQuery {
  const level = params.get("level");
  const sort = params.get("sort");
  return {
    q: (params.get("q") ?? "").slice(0, 80),
    colours: (params.get("colour") ?? "").split(",").map((c) => c.trim().toLowerCase()).filter(Boolean),
    occasion: params.get("occasion") || null,
    level: DRESS_LEVELS.some((d) => d.id === level) ? (level as DressLevel) : null,
    sort: sort === "colour" || sort === "dressy" ? sort : "recent",
  };
}
