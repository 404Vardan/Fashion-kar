/**
 * Outfit calendar rules: dates, repeat warnings and the "suggest one" pick. Pure functions,
 * so the page stays simple and the rules can be tested without React or Supabase.
 */

export interface OutfitPlan {
  date: string; // YYYY-MM-DD in the person's own time zone
  outfit_id: string | null;
  item_ids: string[];
  note: string | null;
  worn: boolean;
}

export interface PlannableOutfit {
  id: string;
  name: string;
  occasion: string;
  item_ids: string[];
}

/** How long a worn outfit counts as "recent" for the repeat warning and suggestions. */
export const REPEAT_DAYS = 7;
const DAY = 86_400_000;

/** Local calendar date, not UTC: 11 pm in Mumbai is still today. */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d, 12); // noon, so daylight-saving shifts never change the day
}

export function addDays(key: string, n: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / DAY);
}

/** Monday of the week that holds `key`. */
export function weekStart(key: string): string {
  const day = parseKey(key).getDay(); // 0 = Sunday
  return addDays(key, day === 0 ? -6 : 1 - day);
}

export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Two plans are "the same outfit" if they come from one saved outfit or share at least two pieces. */
export function sameOutfit(a: Pick<OutfitPlan, "outfit_id" | "item_ids">, b: Pick<OutfitPlan, "outfit_id" | "item_ids">): boolean {
  if (a.outfit_id && a.outfit_id === b.outfit_id) return true;
  const set = new Set(a.item_ids);
  const shared = b.item_ids.filter((id) => set.has(id)).length;
  return shared >= Math.min(2, a.item_ids.length, b.item_ids.length) && shared > 0;
}

/**
 * The most recent day, within REPEAT_DAYS before `date`, when this outfit was worn (or is planned,
 * for days already past). Null when it's fresh.
 */
export function recentRepeat(
  candidate: Pick<OutfitPlan, "outfit_id" | "item_ids">,
  date: string,
  plans: OutfitPlan[],
  today: string
): string | null {
  let best: string | null = null;
  for (const p of plans) {
    const gap = daysBetween(p.date, date);
    if (gap <= 0 || gap > REPEAT_DAYS) continue;
    const happened = p.worn || p.date < today;
    if (happened && sameOutfit(candidate, p) && (!best || p.date > best)) best = p.date;
  }
  return best;
}

/**
 * A saved outfit for `date`: skips anything worn in the last REPEAT_DAYS or already planned that week,
 * prefers the occasion asked for, then the one not worn for longest. Deterministic for a given day,
 * so "Suggest" doesn't flicker between renders.
 */
export function suggestOutfit<T extends PlannableOutfit>(
  outfits: T[],
  plans: OutfitPlan[],
  date: string,
  today: string,
  occasion?: string | null
): T | null {
  const usable = outfits.filter((o) => o.item_ids.length > 0);
  if (!usable.length) return null;
  const week = new Set(weekDays(weekStart(date)));
  const plannedThisWeek = plans.filter((p) => week.has(p.date) && p.date !== date);
  const fresh = usable.filter(
    (o) =>
      !recentRepeat({ outfit_id: o.id, item_ids: o.item_ids }, date, plans, today) &&
      !plannedThisWeek.some((p) => sameOutfit({ outfit_id: o.id, item_ids: o.item_ids }, p))
  );
  const pool = fresh.length ? fresh : usable;
  const lastWorn = (o: T) =>
    plans
      .filter((p) => (p.worn || p.date < today) && sameOutfit({ outfit_id: o.id, item_ids: o.item_ids }, p))
      .reduce((max, p) => (p.date > max ? p.date : max), "0000-00-00");
  const seed = parseKey(date).getDate();
  return [...pool].sort((a, b) => {
    const occ = Number(b.occasion === occasion) - Number(a.occasion === occasion);
    if (occasion && occ) return occ;
    const worn = lastWorn(a).localeCompare(lastWorn(b));
    if (worn) return worn;
    return ((a.id.charCodeAt(0) + seed) % 7) - ((b.id.charCodeAt(0) + seed) % 7) || a.id.localeCompare(b.id);
  })[0];
}

/** "Today", "Tomorrow", "Yesterday" or "Tue 6 Jan". */
export function dayLabel(key: string, today: string): string {
  const gap = daysBetween(today, key);
  if (gap === 0) return "Today";
  if (gap === 1) return "Tomorrow";
  if (gap === -1) return "Yesterday";
  return parseKey(key).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/** Worn days in the 30 days up to today, for the streak line. */
export function wornCount(plans: OutfitPlan[], today: string, days = 30): number {
  return plans.filter((p) => p.worn && daysBetween(p.date, today) >= 0 && daysBetween(p.date, today) < days).length;
}
