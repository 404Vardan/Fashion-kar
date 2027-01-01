/**
 * Moving a look between screens: every screen that shows an outfit can hand its pieces to the
 * builder or try-on as ?items=id1,id2, so the app works as one flow instead of separate tools.
 */
export function lookHref(path: "/create/outfit" | "/create/tryon" | "/wardrobe/calendar", ids: (string | null | undefined)[]): string {
  const clean = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  return clean.length ? `${path}?items=${clean.map(encodeURIComponent).join(",")}` : path;
}

export function readItemsParam(): string[] {
  if (typeof window === "undefined") return [];
  const raw = new URLSearchParams(window.location.search).get("items");
  return raw ? raw.split(",").map((s) => decodeURIComponent(s)).filter(Boolean) : [];
}
