import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");
const CHROME_EXE = path.join(
  process.env.LOCALAPPDATA || "",
  "Google",
  "Chrome",
  "Application",
  "chrome.exe"
);
const PORT = 3102;
const BASE_URL = `http://localhost:${PORT}`;

async function waitForServer(url, timeoutMs = 30000) {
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

async function main() {
  const srv = spawn(
    process.platform === "win32" ? "cmd.exe" : "npx",
    process.platform === "win32"
      ? ["/c", "npx", "next", "start", "-p", String(PORT), "-H", "127.0.0.1"]
      : ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    { cwd: WEB_ROOT, stdio: ["ignore", "pipe", "pipe"] }
  );
  let srvLogs = "";
  srv.stdout?.on("data", (d) => (srvLogs += d.toString()));
  srv.stderr?.on("data", (d) => (srvLogs += d.toString()));

  try {
    try {
      await waitForServer(`http://127.0.0.1:${PORT}/home`);
    } catch (e) {
      throw new Error(`${e.message}\nServer logs:\n${srvLogs}`);
    }
    const results = {};
    for (const route of ["/home", "/wardrobe"]) {
      const outPath = path.join(WEB_ROOT, `.tmp-lh-${route.replace(/\//g, "")}.json`);
      const lh = spawnSync(
        process.platform === "win32" ? "cmd.exe" : "npx",
        [
          ...(process.platform === "win32" ? ["/c", "npx"] : []),
          "--yes",
          "lighthouse",
          `http://127.0.0.1:${PORT}${route}`,
          "--output=json",
          `--output-path=${outPath}`,
          "--quiet",
          "--only-categories=performance,accessibility,best-practices,seo",
          '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
        ],
        {
          cwd: WEB_ROOT,
          env: {
            ...process.env,
            CHROME_PATH: fs.existsSync(CHROME_EXE) ? CHROME_EXE : process.env.CHROME_PATH,
          },
          encoding: "utf8",
        }
      );
      if (lh.status !== 0 && !fs.existsSync(outPath)) {
        throw new Error(`Lighthouse failed for ${route}: ${lh.stderr || lh.stdout}`);
      }
      const report = JSON.parse(fs.readFileSync(outPath, "utf8"));
      fs.unlinkSync(outPath);
      const c = report.categories;
      const a = report.audits;
      results[route] = {
        performance: Math.round((c.performance?.score ?? 0) * 100),
        accessibility: Math.round((c.accessibility?.score ?? 0) * 100),
        best_practices: Math.round((c["best-practices"]?.score ?? 0) * 100),
        seo: Math.round((c.seo?.score ?? 0) * 100),
        fcp: a["first-contentful-paint"]?.displayValue,
        lcp: a["largest-contentful-paint"]?.displayValue,
        tbt: a["total-blocking-time"]?.displayValue,
        cls: a["cumulative-layout-shift"]?.displayValue,
      };
    }
    console.log(JSON.stringify(results, null, 2));
  } finally {
    srv.kill();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
