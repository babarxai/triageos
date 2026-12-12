import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ARTIFACTS_DIR = path.resolve("artifacts/qa");
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

const PORT = 3106;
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
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

function origin(url) {
  return new URL(url).hostname;
}

async function checkMigrationSchema() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !anonKey) {
    console.log("MIGRATION_SCHEMA: skipped (Supabase env not configured)");
    return;
  }

  const targets = [
    ["ticket_corrections", "id"],
    ["ticket_queue_view", "id"],
  ];

  for (const [table, column] of targets) {
    const url = `${supabaseUrl}/rest/v1/${table}?select=${column}&limit=1`;
    let response;
    try {
      response = await fetch(url, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
      });
    } catch (error) {
      console.log(`MIGRATION_SCHEMA: ${table} request failed (${error.message})`);
      continue;
    }

    const body = await response.text();
    const missing = response.status === 404 && body.includes("PGRST205");
    console.log(
      `MIGRATION_SCHEMA: ${table} -> ${response.status} ${
        missing ? "(NOT APPLIED)" : "(relation exposed)"
      }`
    );
  }
}

async function checkUnauthenticatedApi() {
  const validUuid = "22222222-2222-2222-2222-222222222222";

  const invalidId = await fetch(
    `${BASE_URL}/api/tickets/not-a-uuid/corrections`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "bug" }),
    }
  );
  assert.equal(invalidId.status, 400, "invalid ticket id must be rejected");
  const invalidBody = await invalidId.json();
  assert.equal(invalidBody.ok, false);
  console.log("PASS: corrections API rejects malformed ticket id with 400");

  const anonymous = await fetch(
    `${BASE_URL}/api/tickets/${validUuid}/corrections`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "bug" }),
    }
  );
  assert.equal(anonymous.status, 401, "anonymous correction must be 401");
  const anonymousBody = await anonymous.json();
  assert.equal(anonymousBody.ok, false);
  console.log("PASS: corrections API rejects anonymous request with 401");

  const invalidPayload = await fetch(
    `${BASE_URL}/api/tickets/${validUuid}/corrections`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    }
  );
  assert.equal(invalidPayload.status, 400, "invalid JSON must be 400");
  console.log("PASS: corrections API rejects invalid JSON with 400");

  const unknownRoute = await fetch(
    `${BASE_URL}/api/tickets/${validUuid}/corrections`
  );
  assert.equal(unknownRoute.status, 405, "GET on the corrections route is 405");
  console.log("PASS: corrections route only accepts POST (GET -> 405)");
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
  server.stdout.on("data", (data) => (serverLogs += data.toString()));
  server.stderr.on("data", (data) => (serverLogs += data.toString()));

  const browser = await chromium.launch({ headless: true });

  try {
    await waitForServer(`${BASE_URL}/login`);
    console.log("Server ready on", BASE_URL);

    // ---------------------------------------------------------------------
    // 1. Protected routes, including the new Phase 3 routes
    // ---------------------------------------------------------------------
    const ticketId = "22222222-2222-2222-2222-222222222222";
    const protectedPaths = [
      "/queue",
      "/queue/new",
      `/queue/${ticketId}`,
      `/queue/${ticketId}?category=billing&page=2`,
    ];

    for (const protectedPath of protectedPaths) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      let count = 0;
      page.on("request", (request) => {
        const pathname = new URL(request.url()).pathname;
        if (pathname === "/queue" || pathname === "/login") count += 1;
      });

      await page.goto(`${BASE_URL}${protectedPath}`, {
        waitUntil: "networkidle",
      });
      assert.equal(
        new URL(page.url()).pathname,
        "/login",
        `${protectedPath} must redirect to /login`
      );
      assert.ok(count < 6, `redirect loop suspected for ${protectedPath}`);
      assert.equal(origin(page.url()), "127.0.0.1");
      await context.close();
    }
    console.log(
      "PASS: /queue, /queue/new and /queue/[id] redirect unauthenticated users to /login with no loops"
    );

    // ---------------------------------------------------------------------
    // 2. Invalid detail ids never expose ticket content
    // ---------------------------------------------------------------------
    for (const invalidId of ["not-a-uuid", "22222222-2222-2222-2222-22222222222z"]) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      const response = await page.goto(`${BASE_URL}/queue/${invalidId}`, {
        waitUntil: "networkidle",
      });
      assert.equal(new URL(page.url()).pathname, "/login");
      assert.ok(response, "navigation must produce a response");
      await context.close();
    }
    console.log("PASS: malformed ticket detail ids are rejected at the route guard");

    // ---------------------------------------------------------------------
    // 3. Desktop rendering at 1440x900 and 1280x800
    // ---------------------------------------------------------------------
    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
    ]) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();

      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForSelector('h1:has-text("Welcome to TriageOS")');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      assert.equal(overflow, false, `login overflows horizontally at ${width}x${height}`);

      await page.screenshot({
        path: path.join(ARTIFACTS_DIR, `phase3-login-${width}x${height}.png`),
        fullPage: true,
      });

      await context.close();
    }
    console.log("PASS: login renders without horizontal overflow at 1440x900 and 1280x800");

    // ---------------------------------------------------------------------
    // 4. Unauthenticated corrections API
    // ---------------------------------------------------------------------
    await checkUnauthenticatedApi();

    // ---------------------------------------------------------------------
    // 5. Migration/schema probe (reports the real state, never assumes it)
    // ---------------------------------------------------------------------
    await checkMigrationSchema();
  } finally {
    await browser.close();
    server.kill();
    if (serverLogs && process.env.DEBUG_QA) {
      console.log(serverLogs);
    }
  }
}

run().catch((error) => {
  console.error("QA_FAILED:", error);
  process.exit(1);
});
