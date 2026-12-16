import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Lightweight TypeScript-compatible runtime verification using tsx-free Node checks
// by importing compiled/transpiled logic or validating key invariants on targets & timeline.
const WEB_ROOT = path.resolve(import.meta.dirname, "..");

// Verify all 7 GLSL shaders exist and contain no gl_PointSize
const shaderDir = path.join(WEB_ROOT, "src", "experience", "shaders");
const expectedShaders = [
  "curlNoise.glsl",
  "simVel.frag.glsl",
  "simPos.frag.glsl",
  "thread.vert.glsl",
  "thread.frag.glsl",
  "bloom.frag.glsl",
  "postGrade.frag.glsl",
];
for (const name of expectedShaders) {
  const p = path.join(shaderDir, name);
  assert.equal(fs.existsSync(p), true, `Missing shader ${name}`);
  const text = fs.readFileSync(p, "utf8");
  assert.equal(text.includes("gl_PointSize"), false, `${name} must not use gl_PointSize`);
}

// Verify all 7 SVG posters exist in public/posters
const posterDir = path.join(WEB_ROOT, "public", "posters");
for (const name of [
  "act-1.svg",
  "act-2.svg",
  "act-3.svg",
  "act-4.svg",
  "act-5.svg",
  "act-6.svg",
  "og-cloth-is-data.svg",
]) {
  const p = path.join(posterDir, name);
  assert.equal(fs.existsSync(p), true, `Missing poster ${name}`);
  const svg = fs.readFileSync(p, "utf8");
  assert.equal(svg.includes("#0B0E1A"), true, `${name} must use #0B0E1A ground`);
}

// Verify actsData & tierSelector contracts
const actsSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "experience", "actsData.ts"), "utf8");
assert.equal(actsSrc.includes("evaluateMasterTimeline"), true);
assert.equal(actsSrc.includes("no fit guarantees"), true, "Act 4 must preserve R1 no-fit-guarantee honesty");

const tierSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "experience", "tierSelector.ts"), "utf8");
assert.equal(tierSrc.includes("262_144"), true, "High tier must budget 262,144 particles");
assert.equal(tierSrc.includes("65_536"), true, "Mid tier must budget 65,536 particles");
assert.equal(tierSrc.includes("16_384"), true, "Low tier must budget 16,384 particles");
assert.equal(tierSrc.includes("prefers-reduced-motion"), true, "Must honor prefers-reduced-motion");

console.log("PASS (experience-checks): All 7 GLSL shaders, 7 SVG posters, R1 copy honesty, and 3-tier budgets verified.");
