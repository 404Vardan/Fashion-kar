// Closet search rules. Run: npm run test:unit (Node 22 strips the TypeScript types itself).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_QUERY,
  facets,
  matchesText,
  queryFromParams,
  queryToParams,
  searchCloset,
} from "../src/lib/closetSearch.ts";

const item = (id, over = {}) => ({
  id,
  slot: "top",
  family: "western",
  category: "t_shirt",
  primary_color: { name: "White", hex: "#ffffff" },
  pattern: "solid",
  fit: "regular",
  formality: 1,
  style_tags: ["casual"],
  occasion_tags: ["college"],
  ...over,
});

const closet = [
  item("tee"),
  item("kurta", { slot: "one_piece", family: "indian", category: "kurta", primary_color: { name: "Black", hex: "#111111" }, formality: 2, occasion_tags: ["festive", "wedding"] }),
  item("blazer", { slot: "outer", category: "blazer", primary_color: { name: "Navy", hex: "#1f2a44" }, formality: 4, occasion_tags: ["office"] }),
  item("jeans", { slot: "bottom", category: "jeans", primary_color: { name: "Blue", hex: "#3a5fa0" }, pattern: "denim", formality: 1 }),
  item("heels", { slot: "footwear", category: "heels", primary_color: { name: "Red", hex: "#c0272d" }, formality: 4, occasion_tags: ["party"] }),
];
const ids = (q) => searchCloset(closet, { ...EMPTY_QUERY, ...q }).map((i) => i.id);

test("every word must match, so words narrow the results", () => {
  assert.deepEqual(ids({ q: "black kurta" }), ["kurta"]);
  assert.deepEqual(ids({ q: "black blazer" }), []);
});

test("matches word starts while typing, not the middle of words", () => {
  assert.ok(matchesText(closet[1], "kur"));
  assert.ok(!matchesText(closet[1], "urta"));
});

test("synonyms people type", () => {
  assert.deepEqual(ids({ q: "tee" }), ["tee"]);
  assert.deepEqual(ids({ q: "shoes" }), ["heels"]);
  assert.deepEqual(ids({ q: "work" }), ["blazer"]);
  assert.deepEqual(ids({ q: "desi" }), ["kurta"]);
  assert.deepEqual(ids({ q: "shaadi" }), ["kurta"]);
});

test("dress is not dressy", () => {
  assert.ok(!matchesText(closet[4], "dress"));
});

test("colour, occasion and dress-level filters combine", () => {
  assert.deepEqual(ids({ colours: ["black", "red"] }), ["kurta", "heels"]);
  assert.deepEqual(ids({ occasion: "office" }), ["blazer"]);
  assert.deepEqual(ids({ level: "casual" }), ["tee", "jeans"]);
  assert.deepEqual(ids({ level: "smart" }), ["kurta"]);
  assert.deepEqual(ids({ level: "dressy", colours: ["red"] }), ["heels"]);
});

test("sorting by dress level and colour keeps every item", () => {
  assert.deepEqual(ids({ sort: "dressy" }).slice(0, 2).sort(), ["blazer", "heels"]);
  const byColour = ids({ sort: "colour" });
  assert.equal(byColour.length, closet.length);
  assert.equal(byColour.at(-1), "kurta"); // neutrals last, black after white
  assert.ok(byColour.indexOf("tee") < byColour.indexOf("kurta"));
});

test("facets list what the closet holds, most common first", () => {
  const f = facets([...closet, item("tee2")]);
  assert.equal(f.colours[0].key, "white");
  assert.equal(f.colours[0].n, 2);
  assert.ok(f.occasions.some((o) => o.key === "festive"));
});

test("URL round trip, with bad values ignored", () => {
  const q = { q: "black kurta", colours: ["black"], occasion: "festive", level: "smart", sort: "colour" };
  assert.deepEqual(queryFromParams(new URLSearchParams(queryToParams(q))), q);
  assert.equal(queryToParams(EMPTY_QUERY), "");
  const bad = queryFromParams(new URLSearchParams("level=fancy&sort=price&q=" + "x".repeat(200)));
  assert.equal(bad.level, null);
  assert.equal(bad.sort, "recent");
  assert.equal(bad.q.length, 80);
});
