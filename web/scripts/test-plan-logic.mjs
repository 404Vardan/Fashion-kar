// Outfit calendar rules. Run: npm run test:unit (Node 22 strips the TypeScript types itself).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  dateKey,
  dayLabel,
  recentRepeat,
  sameOutfit,
  suggestOutfit,
  weekDays,
  weekStart,
  wornCount,
} from "../src/lib/planLogic.ts";

const plan = (date, over = {}) => ({ date, outfit_id: null, item_ids: [], note: null, worn: false, ...over });
const outfit = (id, item_ids, occasion = "casual") => ({ id, name: id, occasion, item_ids });

test("dates use the local calendar and cross months and years", () => {
  assert.equal(dateKey(new Date(2026, 11, 31, 23, 30)), "2026-12-31");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});

test("weeks start on Monday", () => {
  assert.equal(weekStart("2026-12-31"), "2026-12-28"); // Thursday
  assert.equal(weekStart("2027-01-03"), "2026-12-28"); // Sunday belongs to the week before
  assert.equal(weekStart("2026-12-28"), "2026-12-28");
  assert.deepEqual(weekDays("2026-12-28").at(-1), "2027-01-03");
});

test("same outfit: same saved outfit, or two shared pieces", () => {
  assert.ok(sameOutfit({ outfit_id: "a", item_ids: ["1"] }, { outfit_id: "a", item_ids: ["9"] }));
  assert.ok(sameOutfit({ outfit_id: null, item_ids: ["1", "2", "3"] }, { outfit_id: null, item_ids: ["2", "3", "8"] }));
  assert.ok(!sameOutfit({ outfit_id: null, item_ids: ["1", "2", "3"] }, { outfit_id: null, item_ids: ["3", "8", "9"] }));
  // single-piece looks count as the same when that piece matches
  assert.ok(sameOutfit({ outfit_id: null, item_ids: ["1"] }, { outfit_id: null, item_ids: ["1", "5"] }));
});

test("repeat warning looks back 7 days at worn or past days only", () => {
  const today = "2026-12-31";
  const plans = [
    plan("2026-12-29", { outfit_id: "a", item_ids: ["1", "2"], worn: true }),
    plan("2026-12-20", { outfit_id: "b", item_ids: ["5", "6"], worn: true }), // too long ago
    plan("2027-01-02", { outfit_id: "c", item_ids: ["7", "8"] }), // future, not worn yet
  ];
  assert.equal(recentRepeat({ outfit_id: "a", item_ids: ["1", "2"] }, today, plans, today), "2026-12-29");
  assert.equal(recentRepeat({ outfit_id: "b", item_ids: ["5", "6"] }, today, plans, today), null);
  assert.equal(recentRepeat({ outfit_id: "c", item_ids: ["7", "8"] }, "2027-01-04", plans, today), null);
  // a day never warns about itself
  assert.equal(recentRepeat({ outfit_id: "a", item_ids: ["1", "2"] }, "2026-12-29", plans, today), null);
});

test("suggest skips recent repeats and outfits already planned this week", () => {
  const today = "2026-12-31";
  const outfits = [outfit("a", ["1", "2"]), outfit("b", ["3", "4"]), outfit("c", ["5", "6"])];
  const plans = [
    plan("2026-12-30", { outfit_id: "a", item_ids: ["1", "2"], worn: true }),
    plan("2027-01-02", { outfit_id: "b", item_ids: ["3", "4"] }),
  ];
  assert.equal(suggestOutfit(outfits, plans, "2027-01-01", today)?.id, "c");
});

test("suggest prefers the occasion, falls back when everything is recent, and ignores empty outfits", () => {
  const today = "2026-12-31";
  const outfits = [outfit("a", ["1", "2"], "casual"), outfit("b", ["3", "4"], "office"), outfit("e", [])];
  assert.equal(suggestOutfit(outfits, [], "2027-01-01", today, "office")?.id, "b");
  const allWorn = [
    plan("2026-12-29", { outfit_id: "a", item_ids: ["1", "2"], worn: true }),
    plan("2026-12-30", { outfit_id: "b", item_ids: ["3", "4"], worn: true }),
  ];
  // nothing fresh: the one worn longest ago comes back first
  assert.equal(suggestOutfit(outfits, allWorn, "2026-12-31", today)?.id, "a");
  assert.equal(suggestOutfit([outfit("e", [])], [], today, today), null);
});

test("suggest is stable for the same day", () => {
  const outfits = ["p", "q", "r", "s"].map((id, i) => outfit(id, [String(i), String(i + 10)]));
  const a = suggestOutfit(outfits, [], "2027-01-05", "2026-12-31")?.id;
  assert.equal(suggestOutfit(outfits, [], "2027-01-05", "2026-12-31")?.id, a);
});

test("labels and worn count", () => {
  assert.equal(dayLabel("2026-12-31", "2026-12-31"), "Today");
  assert.equal(dayLabel("2027-01-01", "2026-12-31"), "Tomorrow");
  assert.equal(dayLabel("2026-12-30", "2026-12-31"), "Yesterday");
  const plans = [plan("2026-12-30", { worn: true }), plan("2026-11-01", { worn: true }), plan("2026-12-29")];
  assert.equal(wornCount(plans, "2026-12-31"), 1);
});
