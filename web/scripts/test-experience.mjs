import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");

// Verify all 7 GLSL shaders exist, contain no gl_PointSize, and include D-023 fixes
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

const vertSrc = fs.readFileSync(path.join(shaderDir, "thread.vert.glsl"), "utf8");
assert.equal(vertSrc.includes("uDpr"), false, "thread.vert.glsl must use CSS pixels, not uDpr");
assert.equal(vertSrc.includes("aIsContour"), true, "thread.vert.glsl must support 40% contour attribute");

const fragSrc = fs.readFileSync(path.join(shaderDir, "thread.frag.glsl"), "utf8");
assert.equal(fragSrc.includes("uAlphaScale"), true, "thread.frag.glsl must normalise brightness via uAlphaScale");

const gradeSrc = fs.readFileSync(path.join(shaderDir, "postGrade.frag.glsl"), "utf8");
assert.equal(gradeSrc.includes("exp(-light"), true, "postGrade.frag.glsl must use 1 - exp(-x) tone-mapping");

// Verify all 7 SVG posters + icon/favicon exist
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
  assert.equal(svg.includes("#052B30"), true, `${name} must use #052B30 ground`);
}
assert.equal(fs.existsSync(path.join(WEB_ROOT, "public", "favicon.ico")), true, "Missing public/favicon.ico");
assert.equal(fs.existsSync(path.join(WEB_ROOT, "src", "app", "icon.svg")), true, "Missing src/app/icon.svg");

// Verify actsData, tierSelector, engine, and layout contracts
const actsSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "experience", "actsData.ts"), "utf8");
assert.equal(actsSrc.includes("evaluateMasterTimeline"), true);
assert.equal(actsSrc.includes("no fit guarantees"), true, "Act 4 must preserve R1 no-fit-guarantee honesty");
assert.equal(actsSrc.includes("isHold: true"), true, "Acts must include settled hold plateaus");

const tierSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "experience", "tierSelector.ts"), "utf8");
assert.equal(tierSrc.includes("alphaScale"), true, "TIER_CONFIGS must define alphaScale");
assert.equal(tierSrc.includes("detectInitialTierWithReason"), true);

const engineSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "experience", "engine.ts"), "utf8");
assert.equal(engineSrc.includes("EXT_disjoint_timer_query_webgl2"), true);
assert.equal(engineSrc.includes("step("), true, "Engine must expose deterministic step(n)");

const layoutSrc = fs.readFileSync(path.join(WEB_ROOT, "src", "app", "layout.tsx"), "utf8");
assert.equal(layoutSrc.includes("metadataBase"), true, "layout.tsx must set metadataBase");

console.log("PASS (experience-checks): All D-023 shaders, alphaScale, exp tone-mapping, CSS-px sizing, holds, timer query, and metadataBase verified.");
