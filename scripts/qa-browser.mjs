import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ARTIFACTS_DIR = path.resolve("artifacts/qa");
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

const PORT = 3105;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function run() {
  const { chromium } = await import("playwright");

  const server = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      stdio: "pipe",
      shell: process.platform === "win32",
      env: { ...process.env },
    }
  );

  let serverLogs = "";
  server.stdout.on("data", (d) => (serverLogs += d.toString()));
  server.stderr.on("data", (d) => (serverLogs += d.toString()));

  const browser = await chromium.launch({ headless: true });

  try {
    await waitForServer(`${BASE_URL}/login`);
    console.log("Server ready on", BASE_URL);

    // ---------------------------------------------------------------------
    // 1. Unauthenticated redirects + no redirect loops
    // ---------------------------------------------------------------------
    for (const protectedPath of ["/queue", "/eval", "/dashboard", "/knowledge-base"]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      let requestCount = 0;
      page.on("request", (req) => {
        const pathname = new URL(req.url()).pathname;
        if (pathname === protectedPath || pathname === "/login") requestCount += 1;
      });

      await page.goto(`${BASE_URL}${protectedPath}`, { waitUntil: "networkidle" });
      assert.equal(
        new URL(page.url()).pathname,
        "/login",
        `Expected ${protectedPath} to redirect to /login`
      );
      assert.ok(
        requestCount < 6,
        `Redirect chain for ${protectedPath} looks like a loop (${requestCount} requests)`
      );
      await context.close();
    }
    console.log("PASS: Unauthenticated redirects (/queue, /eval, /dashboard, /knowledge-base -> /login) with no loops");

    // Root path + refresh stability while unauthenticated
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
      assert.equal(new URL(page.url()).pathname, "/login", "Expected / to redirect to /login");

      await page.reload({ waitUntil: "networkidle" });
      assert.equal(
        new URL(page.url()).pathname,
        "/login",
        "Expected /login to stay /login after refresh while unauthenticated"
      );
      await context.close();
    }
    console.log("PASS: / -> /login and unauthenticated refresh does not loop");

    // ---------------------------------------------------------------------
    // 2. OAuth callback handling (no Google credentials required)
    // ---------------------------------------------------------------------
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();

      // Provider cancellation / access_denied
      await page.goto(
        `${BASE_URL}/auth/callback?error=access_denied&error_description=cancelled+by+user`,
        { waitUntil: "networkidle" }
      );
      assert.equal(new URL(page.url()).pathname, "/login");
      assert.equal(new URL(page.url()).searchParams.get("auth_error"), "cancelled");
      await page.waitForSelector('text=Google sign-in was cancelled');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "login-oauth-cancelled-1440x900.png") });

      // Missing code
      await page.goto(`${BASE_URL}/auth/callback`, { waitUntil: "networkidle" });
      assert.equal(new URL(page.url()).pathname, "/login");
      assert.equal(new URL(page.url()).searchParams.get("auth_error"), "missing_code");

      // Invalid/consumed code -> exchange failure (never an off-site redirect)
      await page.goto(
        `${BASE_URL}/auth/callback?code=invalid-code&next=https%3A%2F%2Fevil.example%2Fsteal`,
        { waitUntil: "networkidle" }
      );
      const failedUrl = new URL(page.url());
      assert.equal(failedUrl.pathname, "/login");
      assert.equal(failedUrl.hostname, "127.0.0.1", "Callback must never redirect off-origin");
      assert.equal(failedUrl.searchParams.get("auth_error"), "exchange_failed");
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "login-oauth-exchange-failed-1440x900.png") });

      await context.close();
    }
    console.log("PASS: /auth/callback handles cancellation, missing codes, and invalid codes without open redirects");

    // ---------------------------------------------------------------------
    // 3. Login page, Google button, validation, navigation to Signup
    // ---------------------------------------------------------------------
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();

      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForSelector('h1:has-text("Welcome to TriageOS")');
      await page.waitForSelector('[data-testid="google-signin-button"]');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "login-google-1440x900.png") });

      // Password visibility toggle
      const pwInput = page.locator("#password");
      assert.equal(await pwInput.getAttribute("type"), "password");
      await page.locator('button[aria-label="Show password"]').click();
      assert.equal(await pwInput.getAttribute("type"), "text");

      // Google button behaviour when the provider is not enabled in Supabase.
      const setupNotice = page.locator('text=Google sign-in is not enabled for this Supabase project yet');
      const setupNoticeVisible = await setupNotice.isVisible().catch(() => false);
      if (setupNoticeVisible) {
        await page.locator('[data-testid="google-signin-button"]').click();
        await page.waitForSelector('[role="alert"]:has-text("not configured for this Supabase project")');
        assert.equal(new URL(page.url()).pathname, "/login", "Google click must not navigate when unconfigured");
        await page.screenshot({ path: path.join(ARTIFACTS_DIR, "login-google-setup-error-1440x900.png") });
        console.log("LIVE_GOOGLE_STATUS: provider disabled in Supabase (setup error shown, no broken redirect)");
      } else {
        console.log("LIVE_GOOGLE_STATUS: provider enabled (setup notice hidden)");
      }

      // Email/password validation
      await page.locator("#email").fill("invalid-email");
      await pwInput.fill("123");
      await page.locator('button[type="submit"]:visible').click();
      await page.waitForSelector('[role="alert"]');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "login-validation-1440x900.png") });

      // Navigate to Signup
      await page.locator('a[href="/signup"]:visible').click();
      await page.waitForURL("**/signup");
      await page.waitForSelector('h1:has-text("Create your account"):visible');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "signup-1440x900.png") });

      // Signup validation (mismatched passwords)
      await page.locator("#full-name").fill("QA Agent");
      await page.locator("#signup-email").fill("qa-agent@example.com");
      await page.locator("#signup-password").fill("password123");
      await page.locator("#confirm-password").fill("mismatch123");
      await page.locator('button[type="submit"]:visible').click();
      await page.waitForSelector('text=Passwords do not match');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "signup-validation-1440x900.png") });

      await page.locator('a[href="/login"]:visible').click();
      await page.waitForURL("**/login");
      await context.close();
    }
    console.log("PASS: Login (incl. Google button), Signup rendering, validation, toggles, navigation at 1440x900");

    // ---------------------------------------------------------------------
    // 4. Desktop 1280x800 rendering
    // ---------------------------------------------------------------------
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();

      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForSelector('h1:has-text("Welcome to TriageOS")');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "login-1280x800.png") });

      await page.goto(`${BASE_URL}/signup`, { waitUntil: "networkidle" });
      await page.waitForSelector('h1:has-text("Create your account")');
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "signup-1280x800.png") });

      await context.close();
    }
    console.log("PASS: Login & Signup rendering at 1280x800");

    // ---------------------------------------------------------------------
    // 5. Live Supabase signup probe (reports the real response, never faked)
    // ---------------------------------------------------------------------
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/signup`, { waitUntil: "networkidle" });

      const testEmail = `triageos.qa.${Date.now()}@example.com`;
      await page.locator("#full-name").fill("QA Verification Agent");
      await page.locator("#signup-email").fill(testEmail);
      await page.locator("#signup-password").fill("QaPass123!");
      await page.locator("#confirm-password").fill("QaPass123!");
      await page.locator('button[type="submit"]:visible').click();

      await page.waitForTimeout(4000);
      const currentPath = new URL(page.url()).pathname;
      const statusText = await page.locator('[role="status"]').textContent().catch(() => null);
      const alertText = await page.locator('[role="alert"]').textContent().catch(() => null);
      console.log("LIVE_SIGNUP_RESULT:", JSON.stringify({ currentPath, statusText, alertText }));

      if (currentPath === "/queue") {
        await page.waitForSelector('h1:has-text("Queue")');
        await page.screenshot({ path: path.join(ARTIFACTS_DIR, "queue-authenticated-1440x900.png") });
      } else {
        await page.screenshot({ path: path.join(ARTIFACTS_DIR, "signup-live-result-1440x900.png") });
      }

      await context.close();
    }
  } finally {
    await browser.close();
    server.kill();
    if (serverLogs && process.env.DEBUG_QA) {
      console.log(serverLogs);
    }
  }
}

run().catch((err) => {
  console.error("QA_FAILED:", err);
  process.exit(1);
});
