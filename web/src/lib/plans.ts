"use client";

import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAuthAndProfile } from "@/lib/supabase/data";
import { track } from "@/lib/analytics";
import type { OutfitPlan } from "@/lib/planLogic";

/**
 * Outfit calendar storage. Signed-in: public.outfit_plans (owner-only RLS, one row per day).
 * Demo / signed-out: this browser only.
 */

export const PLANS_STORAGE = "ft_plans_v1";
const MAX_LOCAL_DAYS = 120;

function readLocal(): OutfitPlan[] {
  try {
    const raw = window.localStorage.getItem(PLANS_STORAGE);
    return raw ? (JSON.parse(raw) as OutfitPlan[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(plans: OutfitPlan[]): void {
  const recent = [...plans].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_LOCAL_DAYS);
  window.localStorage.setItem(PLANS_STORAGE, JSON.stringify(recent));
}

async function remote() {
  const ctx = await getAuthAndProfile();
  if (ctx.mode !== "supabase" || !ctx.userId) return null;
  return { supabase: createSupabaseBrowserClient()!, userId: ctx.userId };
}

type Row = { plan_date: string; outfit_id: string | null; item_ids: string[]; note: string | null; worn: boolean };
const fromRow = (r: Row): OutfitPlan => ({
  date: r.plan_date,
  outfit_id: r.outfit_id,
  item_ids: r.item_ids ?? [],
  note: r.note,
  worn: r.worn,
});

/** Plans between two dates, inclusive (YYYY-MM-DD). */
export async function listPlans(from: string, to: string): Promise<OutfitPlan[]> {
  const r = await remote();
  if (!r) return readLocal().filter((p) => p.date >= from && p.date <= to);
  const { data, error } = await r.supabase
    .from("outfit_plans")
    .select("plan_date, outfit_id, item_ids, note, worn")
    .gte("plan_date", from)
    .lte("plan_date", to)
    .order("plan_date");
  if (error) throw new Error(`Could not load your calendar: ${error.message}`);
  return (data as Row[]).map(fromRow);
}

/** Puts an outfit on a day, replacing whatever was planned there. */
export async function setPlan(
  plan: Omit<OutfitPlan, "worn"> & { worn?: boolean },
  source: "pick" | "suggest" | "builder"
): Promise<OutfitPlan> {
  const next: OutfitPlan = {
    ...plan,
    item_ids: [...new Set(plan.item_ids)].slice(0, 8),
    note: plan.note?.trim().slice(0, 140) || null,
    worn: plan.worn ?? false,
  };
  if (!next.item_ids.length) throw new Error("Pick an outfit with at least one piece.");
  track("outfit_planned", { source, item_count: next.item_ids.length });
  const r = await remote();
  if (!r) {
    writeLocal([...readLocal().filter((p) => p.date !== next.date), next]);
    return next;
  }
  const { error } = await r.supabase.from("outfit_plans").upsert(
    {
      user_id: r.userId,
      plan_date: next.date,
      outfit_id: next.outfit_id,
      item_ids: next.item_ids,
      note: next.note,
      worn: next.worn,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,plan_date" }
  );
  if (error) throw new Error(`Could not save this plan: ${error.message}`);
  return next;
}

export async function setWorn(date: string, worn: boolean): Promise<void> {
  if (worn) track("outfit_marked_worn", {});
  const r = await remote();
  if (!r) {
    writeLocal(readLocal().map((p) => (p.date === date ? { ...p, worn } : p)));
    return;
  }
  const { error } = await r.supabase
    .from("outfit_plans")
    .update({ worn, updated_at: new Date().toISOString() })
    .eq("plan_date", date);
  if (error) throw new Error(`Could not update that day: ${error.message}`);
}

export async function clearPlan(date: string): Promise<void> {
  const r = await remote();
  if (!r) {
    writeLocal(readLocal().filter((p) => p.date !== date));
    return;
  }
  const { error } = await r.supabase.from("outfit_plans").delete().eq("plan_date", date);
  if (error) throw new Error(`Could not clear that day: ${error.message}`);
}
