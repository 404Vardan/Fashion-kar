import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const SHOTS_DIR = path.join(REPO_ROOT, "docs", "shots");
const CHROME_EXE = path.join(
  process.env.LOCALAPPDATA || "",
  "Google",
  "Chrome",
  "Application",
  "chrome.exe"
);
const BASE_URL = "http://localhost:3100";

const SHOT_MATRIX = [
  { key: "act1-thread", actIndex: 0, progress: 0.04, scrollFraction: 0.0 },
  { key: "act2-cloth", actIndex: 1, progress: 0.20, scrollFraction: 0.20 },
  { key: "act3a-shirt", actIndex: 2, progress: 0.305, scrollFraction: 0.40 },
  { key: "act3b-trousers", actIndex: 2, progress: 0.38, scrollFraction: 0.40 },
  { key: "act3c-saree", actIndex: 2, progress: 0.455, scrollFraction: 0.40 },
  { key: "act3d-jacket", actIndex: 2, progress: 0.53, scrollFraction: 0.40 },
  { key: "act4-recognise", actIndex: 3, progress: 0.70, scrollFraction: 0.60 },
  { key: "act5-twin", actIndex: 4, progress: 0.785, scrollFraction: 0.80 },
  { key: "act6-wear", actIndex: 5, progress: 0.96, scrollFraction: 1.0 },
];

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function srgbToLinear(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r, g, b) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function analyzePngRegion(pngBuffer, rect, isSubjectCheck) {
  const png = PNG.sync.read(pngBuffer);
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(png.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(png.height, Math.ceil(rect.y + rect.height));

  let total = 0;
  let lit = 0;
  let clipped = 0;
  let sumLum = 0;

  // For headline contrast, sample background pixels (low luminance) behind text box
  const bgLums = [];

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * png.width + x) * 4;
      const r = png.data[idx];
      const g = png.data[idx + 1];
      const b = png.data[idx + 2];
      total++;
      const lum = relativeLuminance(r, g, b);
      sumLum += lum;
      if (r > 35 || g > 38 || b > 52) {
        lit++;
      }
      if (r >= 250 && g >= 250 && b >= 250) {
        clipped++;
      }
      if (!isSubjectCheck && lum < 0.15) {
        bgLums.push(lum);
      }
    }
  }

  const litPct = total > 0 ? (lit / total) * 100 : 0;
  const clippedPct = total > 0 ? (clipped / total) * 100 : 0;
  const meanBgLum =
    bgLums.length > 0
      ? bgLums.reduce((a, b) => a + b, 0) / bgLums.length
      : total > 0
      ? sumLum / total
      : 0.004;

  // #F2EBDD relative luminance
  const ivoryLum = relativeLuminance(242, 235, 221);
  const contrastRatio = (ivoryLum + 0.05) / (meanBgLum + 0.05);

  return {
    litPct: Number(litPct.toFixed(2)),
    clippedPct: Number(clippedPct.toFixed(3)),
    contrastRatio: Number(contrastRatio.toFixed(2)),
  };
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  for (const f of fs.readdirSync(SHOTS_DIR)) {
    if (f.endsWith(".png") || f === "shots.log") {
      fs.unlinkSync(path.join(SHOTS_DIR, f));
    }
  }

  const logLines = [];
  const log = (line) => {
    console.log(line);
    logLines.push(line);
  };

  const server = spawn("cmd.exe", ["/c", "npm run start -- -p 3100"], {
    cwd: WEB_ROOT,
    stdio: "ignore",
  });

  const errors = [];
  let browser;
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      executablePath: CHROME_EXE,
      headless: true,
      args: [
        "--use-angle=d3d11",
        "--ignore-gpu-blocklist",
        "--no-sandbox",
        "--disable-gpu-sandbox",
      ],
    });

    // 1. Desktop WebGL2 Tiers (High, Mid, Low)
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await desktopCtx.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });
    page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
    page.on("response", (res) => {
      if (res.status() >= 400) errors.push(`HTTP ${res.status()} on ${res.url()}`);
    });

    await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.__FT_3D_BENCH__), { timeout: 15000 });

    // Check D-023.6: single h1, 5 h2s, and ?debug=1 visible in production build
    const domCheck = await page.evaluate(() => ({
      h1Count: document.querySelectorAll("h1").length,
      h2Count: document.querySelectorAll("h2").length,
      debugPanelVisible: Boolean(
        document.querySelector('[aria-label="3D Experience Developer Controls"]')
      ),
    }));
    assert.equal(domCheck.h1Count, 1, `Expected 1 <h1>, got ${domCheck.h1Count}`);
    assert.equal(domCheck.h2Count, 5, `Expected 5 <h2>, got ${domCheck.h2Count}`);
    assert.equal(domCheck.debugPanelVisible, true, "?debug=1 must show DevControlPanel in production");
    log(`DOM check PASS: h1=${domCheck.h1Count}, h2=${domCheck.h2Count}, debugPanel=visible`);

    // Navigate to clean / (without debug overlay) for unobstructed visual shots
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.__FT_3D_BENCH__), { timeout: 15000 });

    await page.evaluate(() => window.__FT_3D_BENCH__.setDeterministic(true));

    for (const tier of ["high", "mid", "low"]) {
      await page.evaluate((t) => window.__FT_3D_BENCH__.setTier(t), tier);
      for (const shot of SHOT_MATRIX) {
        await page.evaluate(
          ({ progress, scrollFraction }) => {
            const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
            const toY = window.__FT_SCROLL_FOR_PROGRESS__;
            window.scrollTo(0, Math.round(toY ? toY(progress) : maxScroll * scrollFraction));
            window.__FT_3D_BENCH__.setProgress(progress);
            return window.__FT_3D_BENCH__.step(120, 1 / 60);
          },
          { progress: shot.progress, scrollFraction: shot.scrollFraction }
        );
        await page.waitForTimeout(80);
        const tel = await page.evaluate(() => window.__FT_3D_BENCH__.getTelemetry());
        const outPath = path.join(SHOTS_DIR, `${tier}-${shot.key}.png`);
        const pngBuf = await page.screenshot({ path: outPath });

        const subjectStats = analyzePngRegion(
          pngBuf,
          { x: 720, y: 70, width: 700, height: 760 },
          true
        );
        const headlineBox = await page
          .locator(`#cloth-film-timeline section`)
          .nth(shot.actIndex)
          .locator("h1, h2")
          .boundingBox();
        const textStats = analyzePngRegion(
          pngBuf,
          headlineBox || { x: 48, y: 260, width: 520, height: 180 },
          false
        );

        assert.ok(
          subjectStats.litPct > 0.8,
          `${tier}-${shot.key}.png canvas subject is empty (${subjectStats.litPct}% lit)`
        );
        assert.ok(
          subjectStats.clippedPct < 0.8,
          `${tier}-${shot.key}.png clipped to white (${subjectStats.clippedPct}%)`
        );
        assert.ok(
          textStats.contrastRatio >= 4.5,
          `${tier}-${shot.key}.png headline contrast ${textStats.contrastRatio}:1 < 4.5:1`
        );

        log(
          `[SHOT] ${tier}-${shot.key}.png | particles=${tel.particles} | lit=${subjectStats.litPct}% | clipped=${subjectStats.clippedPct}% | contrast=${textStats.contrastRatio}:1 | gpuTime=${tel.gpuTimeLabel}`
        );
      }
    }
    await desktopCtx.close();

    // 2. Static / Reduced-Motion Fallback + "Play the animation" opt-in
    const staticCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const staticPage = await staticCtx.newPage();
    staticPage.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`static console.error: ${msg.text()}`);
    });
    staticPage.on("response", (res) => {
      if (res.status() >= 400) errors.push(`static HTTP ${res.status()} on ${res.url()}`);
    });
    await staticPage.goto(BASE_URL, { waitUntil: "networkidle" });
    await staticPage.waitForSelector('[role="status"]', { timeout: 10000 });
    const reasonText = await staticPage.locator('[role="status"]').innerText();
    assert.ok(
      reasonText.includes("reduced-motion"),
      `Expected reduced-motion reason in static banner, got: ${reasonText}`
    );
    for (let i = 0; i < 6; i++) {
      const sec = staticPage.locator("section").nth(i);
      await sec.scrollIntoViewIfNeeded();
      await staticPage.waitForTimeout(80);
      const outPath = path.join(SHOTS_DIR, `static-${SHOT_MATRIX[i === 0 ? 0 : i === 1 ? 1 : i === 2 ? 2 : i === 3 ? 6 : i === 4 ? 7 : 8].key}.png`);
      await staticPage.screenshot({ path: outPath });
      log(`[SHOT] ${path.basename(outPath)} | mode=static | reason="${reasonText.split("\n")[0]}"`);
    }

    // Opt-in button forces low tier
    await staticPage.evaluate(() => window.scrollTo(0, 0));
    await staticPage.getByRole("button", { name: "Play the animation" }).click();
    await staticPage.waitForFunction(
      () => window.__FT_3D_BENCH__?.getTelemetry().tier === "low",
      { timeout: 10000 }
    );
    const optInTel = await staticPage.evaluate(() => {
      window.__FT_3D_BENCH__.setDeterministic(true);
      return window.__FT_3D_BENCH__.step(60, 1 / 60);
    });
    log(`[OPT-IN] "Play the animation" activated tier=${optInTel.tier} (${optInTel.particles} particles)`);
    await staticCtx.close();

    // 3. Mobile (390x844) Top-Half Subject + Bottom Scrim Legibility
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
    });
    const mPage = await mobileCtx.newPage();
    mPage.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`mobile console.error: ${msg.text()}`);
    });
    mPage.on("response", (res) => {
      if (res.status() >= 400) errors.push(`mobile HTTP ${res.status()} on ${res.url()}`);
    });
    await mPage.goto(BASE_URL, { waitUntil: "networkidle" });
    await mPage.waitForFunction(() => Boolean(window.__FT_3D_BENCH__), { timeout: 15000 });
    await mPage.evaluate(() => {
      window.__FT_3D_BENCH__.setDeterministic(true);
      window.__FT_3D_BENCH__.setTier("mid");
    });

    for (const mShot of [SHOT_MATRIX[2], SHOT_MATRIX[7]]) {
      await mPage.evaluate(
        ({ progress, scrollFraction }) => {
          const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
          const toY = window.__FT_SCROLL_FOR_PROGRESS__;
          window.scrollTo(0, Math.round(toY ? toY(progress) : maxScroll * scrollFraction));
          window.__FT_3D_BENCH__.setProgress(progress);
          return window.__FT_3D_BENCH__.step(120, 1 / 60);
        },
        { progress: mShot.progress, scrollFraction: mShot.scrollFraction }
      );
      await mPage.waitForTimeout(80);
      const outPath = path.join(SHOTS_DIR, `mobile-mid-${mShot.key}.png`);
      const pngBuf = await mPage.screenshot({ path: outPath });
      const topSubject = analyzePngRegion(
        pngBuf,
        { x: 20, y: 60, width: 350, height: 360 },
        true
      );
      const bottomText = analyzePngRegion(
        pngBuf,
        { x: 24, y: 500, width: 342, height: 280 },
        false
      );
      assert.ok(topSubject.litPct > 0.8, `Mobile top subject empty (${topSubject.litPct}%)`);
      assert.ok(bottomText.contrastRatio >= 4.5, `Mobile contrast ${bottomText.contrastRatio}:1 < 4.5:1`);
      log(
        `[SHOT] mobile-mid-${mShot.key}.png | topLit=${topSubject.litPct}% | bottomContrast=${bottomText.contrastRatio}:1`
      );
    }
    await mobileCtx.close();

    assert.equal(errors.length, 0, `Errors/404s encountered:\n${errors.join("\n")}`);
    log(`ALL SHOTS PASSED: ${fs.readdirSync(SHOTS_DIR).filter((f) => f.endsWith(".png")).length} PNGs written, 0 console errors, 0 HTTP 4xx/5xx.`);
    fs.writeFileSync(path.join(SHOTS_DIR, "shots.log"), logLines.join("\n") + "\n", "utf8");
  } finally {
    if (browser) await browser.close();
    server.kill("SIGKILL");
  }
}

main().catch((err) => {
  console.error("SHOTS FAILED:", err);
  process.exit(1);
});
