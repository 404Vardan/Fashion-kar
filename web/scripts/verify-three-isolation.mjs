import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");
const NEXT_DIR = path.join(WEB_ROOT, ".next");
const MAX_3D_GZIP_BYTES = 1_572_864; // 1.5 MB

const FORBIDDEN_SOURCE_FILES = [
  "src/app/layout.tsx",
  "src/app/(app)/layout.tsx",
  "src/components/BottomNav.tsx",
  "src/app/(app)/home/page.tsx",
  "src/app/(app)/discover/page.tsx",
  "src/app/(app)/wardrobe/page.tsx",
  "src/app/(app)/create/page.tsx",
  "src/app/(app)/create/outfit/page.tsx",
  "src/app/(app)/create/stylist/page.tsx",
];

// 1. Source-level guard: app shell & non-3D working routes must never import three or @/experience
for (const rel of FORBIDDEN_SOURCE_FILES) {
  const full = path.join(WEB_ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const src = fs.readFileSync(full, "utf8");
  if (/from\s+["']three|import\s*\(\s*["']three|@\/experience/.test(src)) {
    console.error(`FAIL (Three.js isolation): ${rel} imports three or @/experience.`);
    process.exit(1);
  }
}

// 2. Built bundle guard: scan .next/app-build-manifest.json & .next/static/chunks/
const manifestPath = path.join(NEXT_DIR, "app-build-manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error("FAIL: .next/app-build-manifest.json not found. Run next build first.");
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const pages = manifest.pages || {};

const chunksDir = path.join(NEXT_DIR, "static", "chunks");
const threeChunks = new Set();
let totalThreeGzipBytes = 0;

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

for (const filePath of walkJsFiles(chunksDir)) {
  const buf = fs.readFileSync(filePath);
  const text = buf.toString("utf8");
  if (text.includes("GPUComputationRenderer") || text.includes("THREE.WebGLRenderer") || text.includes("WebGLRenderer")) {
    const relChunk = path.relative(NEXT_DIR, filePath).replace(/\\/g, "/");
    threeChunks.add(relChunk);
    totalThreeGzipBytes += zlib.gzipSync(buf).length;
  }
}

if (threeChunks.size === 0) {
  console.error("FAIL: Expected async Three.js chunk(s) in .next/static/chunks/, found 0.");
  process.exit(1);
}

// App shell & synchronous initial route chunks must NEVER reference any Three.js chunk
const syncRestrictedRoutes = [
  "/layout",
  "/(app)/layout",
  "/(app)/home/page",
  "/(app)/discover/page",
  "/(app)/wardrobe/page",
  "/(app)/create/page",
  "/(app)/create/outfit/page",
  "/(app)/create/stylist/page",
  "/(marketing)/page",
  "/(app)/profile/page",
  "/(app)/create/recreate/page",
];

for (const route of syncRestrictedRoutes) {
  const routeChunks = pages[route] || [];
  for (const chunk of routeChunks) {
    if (threeChunks.has(chunk)) {
      console.error(
        `FAIL (Three.js isolation): Route ${route} synchronously pulls Three.js chunk ${chunk}.`
      );
      process.exit(1);
    }
  }
}

if (totalThreeGzipBytes > MAX_3D_GZIP_BYTES) {
  console.error(
    `FAIL (3D payload budget): ${(totalThreeGzipBytes / 1024).toFixed(1)} KB gzipped exceeds 1536 KB.`
  );
  process.exit(1);
}

console.log(
  `PASS (Three.js isolation): App shell & sync entries have 0 Three.js chunks. ` +
    `Async 3D chunk(s): ${threeChunks.size}, total gzipped: ${(totalThreeGzipBytes / 1024).toFixed(1)} KB (< 1536 KB).`
);
