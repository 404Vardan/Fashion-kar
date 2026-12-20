/**
 * Day 2 Live Supabase UI E2E Verification (`D-022` guarded).
 *
 * Requires two dedicated test accounts already created in Supabase Dashboard:
 *   VERIFY_ALLOWED_EMAILS=test-a@fashiontwin.test,test-b@fashiontwin.test
 *   TEST_USER_A_EMAIL=... TEST_USER_A_PASSWORD=...
 *   TEST_USER_B_EMAIL=... TEST_USER_B_PASSWORD=...
 * Never prints access tokens or signed URLs.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const WEB_URL = process.env.WEB_URL || "http://localhost:3000";
const ALLOWED = new Set(
  (process.env.VERIFY_ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);
const EMAIL_A = (process.env.TEST_USER_A_EMAIL || "").trim();
const PASS_A = process.env.TEST_USER_A_PASSWORD || "";
const EMAIL_B = (process.env.TEST_USER_B_EMAIL || "").trim();
const PASS_B = process.env.TEST_USER_B_PASSWORD || "";

if (!EMAIL_A || !PASS_A || !EMAIL_B || !PASS_B) {
  console.error("Missing TEST_USER_A_EMAIL/PASSWORD or TEST_USER_B_EMAIL/PASSWORD.");
  process.exit(2);
}
if (!ALLOWED.has(EMAIL_A.toLowerCase()) || !ALLOWED.has(EMAIL_B.toLowerCase())) {
  console.error("Refusing to run: test emails must be in VERIFY_ALLOWED_EMAILS (D-022).");
  process.exit(2);
}

const outDir = path.resolve(import.meta.dirname, "..", "..", "docs", "shots", "r1-live");
fs.mkdirSync(outDir, { recursive: true });

function makeSamplePng() {
  const png = new PNG({ width: 96, height: 96 });
  png.data.fill(240);
  return PNG.sync.write(png);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem("ft_seen_intro", "1");
    } catch {}
  });

  try {
    await page.goto(`${WEB_URL}/profile`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Email Sign-In" }).click();
    await page.getByLabel("Email").fill(EMAIL_A);
    await page.getByLabel("Password").fill(PASS_A);
    await page.getByRole("button", { name: "Sign In with Email" }).click();
    await page.getByText("Signed in with Supabase session.").waitFor({ timeout: 15000 });

    const checkboxes = page.locator('input[type="checkbox"]');
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await page.getByRole("button", { name: "Save Profile & Consents" }).click();
    await page.getByText(/Consents \(v1-beta-2026-12\)/).waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(outDir, "live-signin-consents.png"), fullPage: true });

    const tmpPng = path.join(outDir, "sample-garment.png");
    fs.writeFileSync(tmpPng, makeSamplePng());
    await page.goto(`${WEB_URL}/wardrobe`, { waitUntil: "networkidle" });
    await page.locator('input[type="file"]').setInputFiles(tmpPng);
    await page.getByText(/1 garments/).waitFor({ timeout: 25000 });
    fs.unlinkSync(tmpPng);
    await page.screenshot({ path: path.join(outDir, "live-wardrobe-uploaded.png"), fullPage: true });

    await page.locator("div.grid.grid-cols-2 > button").first().click();
    await page.getByLabel("Fit").selectOption("slim");
    await page.getByRole("button", { name: "Save Tag Edits" }).click();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("slim", { exact: false }).first().waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(outDir, "live-tag-persisted.png"), fullPage: true });

    await page.goto(`${WEB_URL}/profile`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.getByRole("button", { name: "Email Sign-In" }).waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Email Sign-In" }).click();
    await page.getByLabel("Email").fill(EMAIL_B);
    await page.getByLabel("Password").fill(PASS_B);
    await page.getByRole("button", { name: "Sign In with Email" }).click();
    await page.getByText("Signed in with Supabase session.").waitFor({ timeout: 15000 });

    await page.goto(`${WEB_URL}/wardrobe`, { waitUntil: "networkidle" });
    const countText = await page.locator("header p").textContent();
    assert.ok(countText && countText.includes("0 garments"), `Expected 0 garments for User B, got ${countText}`);
    await page.screenshot({ path: path.join(outDir, "live-user-b-isolated.png"), fullPage: true });
    console.log("PASS: Live Day 2 two-user E2E verified with zero tokens printed.");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
