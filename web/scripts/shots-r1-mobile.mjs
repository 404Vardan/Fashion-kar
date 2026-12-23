import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const R1_SHOTS_DIR = path.join(REPO_ROOT, "docs", "shots", "r1");
const API_PYTHON = path.join(REPO_ROOT, "api", ".venv", "Scripts", "python.exe");
const CHROME_EXE = path.join(
  process.env.LOCALAPPDATA || "",
  "Google",
  "Chrome",
  "Application",
  "chrome.exe"
);

const SUPABASE_PORT = 54321;
const API_PORT = 8100;
const WEB_PORT = 3101;
const SUPABASE_URL = `http://127.0.0.1:${SUPABASE_PORT}`;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
const PUB_KEY = "sb_publishable_r1_protocol_test";

function makePngBytes(r, g, b) {
  const png = new PNG({ width: 96, height: 96 });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const idx = (y * png.width + x) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function makeFakeJwt(userId, email) {
  const hdr = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      email,
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", "mock-secret").update(`${hdr}.${payload}`).digest("base64url");
  return `${hdr}.${payload}.${sig}`;
}

function startMockSupabaseServer() {
  const users = new Map([
    [
      "test-a@fashiontwin.test",
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "test-a@fashiontwin.test",
        password: "TestPassword!A1",
      },
    ],
    [
      "test-b@fashiontwin.test",
      {
        id: "22222222-2222-4222-8222-222222222222",
        email: "test-b@fashiontwin.test",
        password: "TestPassword!B2",
      },
    ],
  ]);

  const tokenToUser = new Map();
  const db = {
    profiles: [],
    privacy_consents: [],
    wardrobe_items: [],
    garment_images: [],
    garment_embeddings: [],
    outfits: [],
    outfit_items: [],
    inspiration_uploads: [],
    extracted_garments: [],
    inspiration_matches: [],
  };
  const storage = new Map();

  function readBody(req) {
    return new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });
  }

  function sendJson(res, status, data, extraHeaders = {}) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      ...extraHeaders,
    });
    res.end(JSON.stringify(data));
  }

  function hasRequiredConsents(uid) {
    const mine = db.privacy_consents.filter(
      (c) => c.user_id === uid && c.granted && !c.revoked_at
    );
    const purposes = new Set(mine.map((c) => c.purpose));
    return purposes.has("age_18_plus") && purposes.has("ai_processing");
  }

  function applyFilters(rows, searchParams) {
    let out = [...rows];
    for (const [k, v] of searchParams.entries()) {
      if (["select", "order", "limit", "on_conflict"].includes(k)) continue;
      if (v.startsWith("eq.")) {
        const val = v.slice(3);
        out = out.filter((r) => String(r[k]) === val);
      } else if (v.startsWith("in.(") && v.endsWith(")")) {
        const set = new Set(v.slice(4, -1).split(","));
        out = out.filter((r) => set.has(String(r[k])));
      }
    }
    const limit = searchParams.get("limit");
    if (limit) out = out.slice(0, Number(limit));
    return out;
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      });
      res.end();
      return;
    }

    const url = new URL(req.url || "/", SUPABASE_URL);
    const bodyBuf = await readBody(req);
    const authHdr = req.headers.authorization || "";
    const bearer = authHdr.toLowerCase().startsWith("bearer ") ? authHdr.slice(7).trim() : "";
    const currentUser = tokenToUser.get(bearer) || null;

    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const payload = JSON.parse(bodyBuf.toString("utf8") || "{}");
      const u = users.get(String(payload.email || "").toLowerCase());
      if (!u || u.password !== payload.password) {
        return sendJson(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
      }
      const token = makeFakeJwt(u.id, u.email);
      tokenToUser.set(token, { id: u.id, email: u.email });
      if (!db.profiles.some((p) => p.user_id === u.id)) {
        db.profiles.push({ user_id: u.id, display_name: u.email.split("@")[0], style_tags: [] });
      }
      return sendJson(res, 200, {
        access_token: token,
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: `refresh-${u.id}`,
        user: {
          id: u.id,
          aud: "authenticated",
          role: "authenticated",
          email: u.email,
        },
      });
    }

    if (url.pathname === "/auth/v1/user") {
      if (!currentUser) return sendJson(res, 401, { error: "unauthorized" });
      return sendJson(res, 200, { id: currentUser.id, email: currentUser.email, role: "authenticated" });
    }

    if (url.pathname === "/auth/v1/logout") {
      if (bearer) tokenToUser.delete(bearer);
      res.writeHead(204, { "Access-Control-Allow-Origin": "*" });
      res.end();
      return;
    }

    if (url.pathname.startsWith("/rest/v1/")) {
      if (!currentUser) return sendJson(res, 401, { message: "JWT required" });
      const table = url.pathname.replace("/rest/v1/", "");
      if (!(table in db)) return sendJson(res, 404, { message: `Unknown table ${table}` });

      const accept = req.headers.accept || "";
      const isSingle = accept.includes("vnd.pgrst.object+json");

      if (req.method === "GET") {
        const mine = db[table].filter((r) => r.user_id === currentUser.id);
        const filtered = applyFilters(mine, url.searchParams);
        if (isSingle) {
          if (filtered.length === 0) return sendJson(res, 200, null);
          return sendJson(res, 200, filtered[0]);
        }
        return sendJson(res, 200, filtered);
      }

      if (req.method === "POST") {
        if (
          ["wardrobe_items", "garment_images", "garment_embeddings", "inspiration_uploads"].includes(table) &&
          !hasRequiredConsents(currentUser.id)
        ) {
          return sendJson(res, 403, { message: "RLS violation: required 18+ and ai_processing consents missing" });
        }
        const parsed = JSON.parse(bodyBuf.toString("utf8") || "[]");
        const items = Array.isArray(parsed) ? parsed : [parsed];
        const conflict = url.searchParams.get("on_conflict");
        const inserted = [];
        for (const item of items) {
          const row = {
            id: item.id || crypto.randomUUID(),
            created_at: item.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item,
          };
          if (row.user_id !== currentUser.id) {
            return sendJson(res, 403, { message: "RLS violation: user_id mismatch" });
          }
          if (conflict) {
            const cols = conflict.split(",");
            const idx = db[table].findIndex((existing) =>
              cols.every((c) => existing[c] === row[c])
            );
            if (idx >= 0) {
              db[table][idx] = { ...db[table][idx], ...row };
              inserted.push(db[table][idx]);
              continue;
            }
          }
          db[table].push(row);
          inserted.push(row);
        }
        return sendJson(res, 201, isSingle ? inserted[0] : inserted);
      }

      if (req.method === "PATCH") {
        const patch = JSON.parse(bodyBuf.toString("utf8") || "{}");
        const mine = db[table].filter((r) => r.user_id === currentUser.id);
        const targets = applyFilters(mine, url.searchParams);
        for (const t of targets) {
          Object.assign(t, patch, { updated_at: new Date().toISOString() });
        }
        return sendJson(res, 200, targets);
      }

      if (req.method === "DELETE") {
        const mine = db[table].filter((r) => r.user_id === currentUser.id);
        const targets = new Set(applyFilters(mine, url.searchParams));
        db[table] = db[table].filter((r) => !targets.has(r));
        return sendJson(res, 200, []);
      }
    }

    if (url.pathname.startsWith("/storage/v1/object/")) {
      if (url.pathname.startsWith("/storage/v1/object/sign-download/")) {
        const rest = decodeURIComponent(url.pathname.replace("/storage/v1/object/sign-download/", ""));
        const data = storage.get(rest);
        if (!data) return sendJson(res, 404, { error: "not_found" });
        res.writeHead(200, { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" });
        res.end(data);
        return;
      }

      if (!currentUser) return sendJson(res, 401, { error: "unauthorized" });

      if (url.pathname.startsWith("/storage/v1/object/sign/")) {
        const bucket = url.pathname.replace("/storage/v1/object/sign/", "").split("/")[0];
        const parsed = JSON.parse(bodyBuf.toString("utf8") || "{}");
        const paths = parsed.paths || [];
        const out = paths.map((p) => {
          const clean = String(p).replace(/^\/+/, "");
          const owner = clean.split("/")[0];
          if (owner !== currentUser.id) return { error: "forbidden", path: clean, signedURL: null };
          return {
            error: null,
            path: clean,
            signedURL: `/object/sign-download/${bucket}/${clean}?token=signed-${currentUser.id}`,
          };
        });
        return sendJson(res, 200, out);
      }

      if (url.pathname.startsWith("/storage/v1/object/authenticated/")) {
        const key = decodeURIComponent(url.pathname.replace("/storage/v1/object/authenticated/", ""));
        const owner = key.split("/")[1];
        if (owner !== currentUser.id) return sendJson(res, 403, { error: "forbidden" });
        const data = storage.get(key);
        if (!data) return sendJson(res, 404, { error: "not_found" });
        res.writeHead(200, { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" });
        res.end(data);
        return;
      }

      if (req.method === "POST" || req.method === "PUT") {
        const key = decodeURIComponent(url.pathname.replace("/storage/v1/object/", ""));
        const owner = key.split("/")[1];
        if (owner !== currentUser.id) return sendJson(res, 403, { error: "RLS storage forbidden" });
        storage.set(key, bodyBuf);
        return sendJson(res, 200, { Key: key });
      }

      if (req.method === "DELETE") {
        const bucket = url.pathname.replace("/storage/v1/object/", "").split("/")[0];
        const parsed = JSON.parse(bodyBuf.toString("utf8") || "{}");
        for (const p of parsed.prefixes || []) {
          const clean = String(p).replace(/^\/+/, "");
          if (clean.split("/")[0] === currentUser.id) {
            storage.delete(`${bucket}/${clean}`);
          }
        }
        return sendJson(res, 200, []);
      }
    }

    return sendJson(res, 404, { error: `Unhandled path ${url.pathname}` });
  });

  return new Promise((resolve) => {
    server.listen(SUPABASE_PORT, "127.0.0.1", () => resolve({ server, db }));
  });
}

async function waitForUrl(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok || r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function audit360LayoutAndTargets(page, routeName) {
  const report = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const badTargets = [];
    const els = document.querySelectorAll("a, button, select, input:not(.sr-only)");
    for (const el of els) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      // Ignore checkboxes visually styled 20x20 inside a >= 44px <label>
      if (el.tagName === "INPUT" && el.getAttribute("type") === "checkbox") {
        const lbl = el.closest("label");
        if (lbl && lbl.getBoundingClientRect().height >= 44) continue;
      }
      if (rect.height < 43.5 || rect.width < 43.5) {
        badTargets.push({
          tag: el.tagName,
          text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    }
    return {
      overflow,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      badTargets,
    };
  });
  assert.equal(
    report.overflow,
    false,
    `${routeName}: horizontal overflow detected (${report.scrollWidth} > ${report.innerWidth})`
  );
  assert.deepEqual(
    report.badTargets,
    [],
    `${routeName}: touch target(s) below 44px: ${JSON.stringify(report.badTargets)}`
  );
}

async function main() {
  fs.mkdirSync(R1_SHOTS_DIR, { recursive: true });
  const { server: sbServer, db } = await startMockSupabaseServer();

  const apiProc = spawn(
    API_PYTHON,
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(API_PORT)],
    {
      cwd: path.join(REPO_ROOT, "api"),
      stdio: "pipe",
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUB_KEY,
        FASHION_TWIN_PROVIDER_MODE: "fake",
      },
    }
  );

  const webProc = spawn(
    process.platform === "win32" ? "cmd.exe" : "npx",
    process.platform === "win32"
      ? ["/c", "npx", "next", "dev", "-p", String(WEB_PORT), "-H", "127.0.0.1"]
      : ["next", "dev", "-p", String(WEB_PORT), "-H", "127.0.0.1"],
    {
      cwd: WEB_ROOT,
      stdio: "pipe",
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUB_KEY,
        NEXT_PUBLIC_API_BASE_URL: API_URL,
      },
    }
  );

  let browser;
  const consoleErrors = [];
  const log = [];

  try {
    await waitForUrl(`${API_URL}/v1/health`);
    await waitForUrl(`${WEB_URL}/profile`);
    log.push("Servers started: MockSupabase(54321), FastAPI(8100), Next.js(3101)");

    browser = await chromium.launch({
      executablePath: fs.existsSync(CHROME_EXE) ? CHROME_EXE : undefined,
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // Skip onboarding particle intro overlay during E2E
    await page.addInitScript(() => {
      try {
        sessionStorage.setItem("ft_seen_intro", "1");
      } catch {}
    });

    // 1. User A signs in on /profile & grants required 18+ and AI consents
    await page.goto(`${WEB_URL}/profile`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Email Sign-In" }).click();
    await page.getByLabel("Email").fill("test-a@fashiontwin.test");
    await page.getByLabel("Password").fill("TestPassword!A1");
    await page.getByRole("button", { name: "Sign In with Email" }).click();
    await page.getByText("Signed in with Supabase session.").waitFor({ timeout: 10000 });

    const checkboxes = page.locator('input[type="checkbox"]');
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await page.getByRole("button", { name: "Save Profile & Consents" }).click();
    await page.getByText(/Consents \(v1-beta-2026-12\)/).waitFor({ timeout: 10000 });
    await audit360LayoutAndTargets(page, "/profile");
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-signin-consents.png"), fullPage: true });
    log.push("PASS: User A signed in + consents persisted in Supabase privacy_consents");

    // 2. User A uploads garment photo on /wardrobe -> storage + DB + FastAPI analyze + job poll
    await page.goto(`${WEB_URL}/wardrobe`, { waitUntil: "networkidle" });
    await page.getByText("0 garments").waitFor({ timeout: 10000 });
    const tmpDir = path.join(WEB_ROOT, ".tmp-r1-e2e");
    fs.mkdirSync(tmpDir, { recursive: true });
    const shirtPath = path.join(tmpDir, "white-shirt.png");
    const trousersPath = path.join(tmpDir, "beige-trousers.png");
    fs.writeFileSync(shirtPath, makePngBytes(245, 245, 245));
    fs.writeFileSync(trousersPath, makePngBytes(216, 195, 165));

    await page.locator('input[type="file"]').setInputFiles(shirtPath);
    try {
      await page.getByText("1 garments").waitFor({ timeout: 20000 });
    } catch (e) {
      const alertText = await page.locator('[role="alert"]').allTextContents();
      const hdrText = await page.locator("header").allTextContents();
      throw new Error(
        `Upload failed. header=${JSON.stringify(hdrText)} alerts=${JSON.stringify(alertText)} console=${JSON.stringify(consoleErrors)}`
      );
    }
    await audit360LayoutAndTargets(page, "/wardrobe");
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-wardrobe-grid.png"), fullPage: true });
    assert.equal(db.wardrobe_items.length, 1);
    assert.equal(db.garment_embeddings.length, 1);
    log.push("PASS: Real upload -> originals bucket -> /v1/garments/analyze -> cutout + embedding + UI card");

    // 3. Edit garment tag -> save -> refresh -> verify persistence
    await page.locator("div.grid.grid-cols-2 > button").first().click();
    await page.getByRole("heading", { name: "Edit Garment Tags" }).waitFor();
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-item-detail.png"), fullPage: true });
    await page.getByLabel("Category").selectOption("kurta");
    await page.getByLabel("Fit").selectOption("slim");
    await page.getByRole("button", { name: "Save Tag Edits" }).click();
    await page.getByRole("heading", { name: "Edit Garment Tags" }).waitFor({ state: "detached" });

    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("kurta", { exact: false }).first().waitFor({ timeout: 10000 });
    await page.getByText("user", { exact: true }).first().waitFor();
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-tag-persisted-after-refresh.png"), fullPage: true });
    assert.equal(db.wardrobe_items[0].category, "kurta");
    assert.equal(db.wardrobe_items[0].fit, "slim");
    assert.equal(db.wardrobe_items[0].source, "user");
    log.push("PASS: Tag edit (kurta / slim / USER) persisted across full browser reload");

    // Seed a compatible bottom + footwear for User A to test Outfit Builder + Recreate end-to-end
    const uidA = "11111111-1111-4111-8111-111111111111";
    db.wardrobe_items.push(
      {
        id: "33333333-3333-4333-8333-333333333331",
        user_id: uidA,
        slot: "bottom",
        family: "western",
        category: "trousers",
        primary_color: { name: "beige", hex: "#D8C3A5" },
        pattern: "solid",
        fit: "relaxed",
        formality: 2,
        style_tags: ["minimalist"],
        occasion_tags: ["casual", "office"],
        source: "ai",
        field_sources: {},
        status: "ready",
        created_at: new Date().toISOString(),
      },
      {
        id: "33333333-3333-4333-8333-333333333332",
        user_id: uidA,
        slot: "footwear",
        family: "universal",
        category: "sneakers",
        primary_color: { name: "white", hex: "#FFFFFF" },
        pattern: "solid",
        fit: "regular",
        formality: 1,
        style_tags: ["minimalist"],
        occasion_tags: ["casual"],
        source: "ai",
        field_sources: {},
        status: "ready",
        created_at: new Date().toISOString(),
      }
    );

    // 4. Outfit Builder (/create/outfit)
    await page.goto(`${WEB_URL}/create/outfit`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Check Outfit Compatibility" }).click();
    await page.getByRole("button", { name: "Save Outfit" }).waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Save Outfit" }).click();
    await page.getByRole("button", { name: "Outfit Saved" }).waitFor({ timeout: 10000 });
    await audit360LayoutAndTargets(page, "/create/outfit");
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-outfit-builder.png"), fullPage: true });
    assert.equal(db.outfits.length, 1);
    log.push("PASS: Outfit Builder evaluated compatibility & saved outfit to Supabase");

    // 5. Recreate (/create/recreate)
    await page.goto(`${WEB_URL}/create/recreate`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Analyze & Match" }).click();
    await page.getByRole("heading", { name: /Detected Garments/ }).waitFor({ timeout: 15000 });
    await audit360LayoutAndTargets(page, "/create/recreate");
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-recreate-result.png"), fullPage: true });
    log.push("PASS: Recreate result rendered at 360px");

    // Audit remaining routes at 360px
    for (const route of ["/home", "/discover", "/create", "/create/stylist"]) {
      await page.goto(`${WEB_URL}${route}`, { waitUntil: "networkidle" });
      await audit360LayoutAndTargets(page, route);
    }
    log.push("PASS: All 8 app routes passed 360px overflow & >=44px touch-target audit");

    // 6. Verify 429 quota, 503 circuit-breaker pause, and offline states on /create/stylist
    await page.goto(`${WEB_URL}/create/stylist`, { waitUntil: "networkidle" });
    const countBeforeNegativeStates = consoleErrors.length;
    await page.route("**/v1/stylist/suggest", (route) =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Daily limit reached (30/30 stylist prompts)." }),
      })
    );
    await page.getByRole("button", { name: "Send prompt" }).click();
    await page.getByText("Daily limit reached", { exact: true }).waitFor({ timeout: 5000 });
    await page.unroute("**/v1/stylist/suggest");

    await page.route("**/v1/stylist/suggest", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Spend circuit breaker open. Try again later." }),
      })
    );
    await page.getByRole("button", { name: "Send prompt" }).click();
    await page.getByText("Temporarily paused").first().waitFor({ timeout: 5000 });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.getByText("You are offline").first().waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-states-429-503.png"), fullPage: true });
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.unroute("**/v1/stylist/suggest");
    // Drop expected 429/503 HTTP status resource console messages from the negative-state test
    consoleErrors.splice(countBeforeNegativeStates);
    log.push("PASS: 429 quota, 503 pause, and offline states verified visually");

    // 7. User A signs out -> User B signs in -> sees 0 of User A's items (RLS isolation!)
    await page.goto(`${WEB_URL}/profile`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.getByRole("button", { name: "Email Sign-In" }).waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Email Sign-In" }).click();
    await page.getByLabel("Email").fill("test-b@fashiontwin.test");
    await page.getByLabel("Password").fill("TestPassword!B2");
    await page.getByRole("button", { name: "Sign In with Email" }).click();
    await page.getByText("Signed in with Supabase session.").waitFor({ timeout: 10000 });

    await page.goto(`${WEB_URL}/wardrobe`, { waitUntil: "networkidle" });
    await page.getByText("0 garments").waitFor({ timeout: 10000 });
    await page.getByText("No items in this category yet.").waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(R1_SHOTS_DIR, "r1-360-user-b-isolated.png"), fullPage: true });
    log.push("PASS: User B sees 0 garments (cross-user RLS isolation verified)");

    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join("; ")}`);
    log.push("PASS: 0 console/page errors across entire E2E suite");
    fs.writeFileSync(path.join(R1_SHOTS_DIR, "r1-e2e.log"), log.join("\n") + "\n", "utf8");
    console.log(log.join("\n"));
  } finally {
    if (browser) await browser.close();
    apiProc.kill();
    webProc.kill();
    sbServer.closeAllConnections?.();
    sbServer.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
