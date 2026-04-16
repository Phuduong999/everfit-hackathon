#!/usr/bin/env node
/**
 * Standalone Playwright video recorder for Everfit demo flows.
 *
 * Usage:
 *   node scripts/record-demo.mjs <recordingDir> <authStatePath> <workspaceUrl> <flow> <argsJSON>
 *
 * Flows: "add-single", "add-multiple"
 * argsJSON: '{"firstName":"...","lastName":"...","email":"...","clientTypeIndex":0}'
 */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { chromium } from "playwright";

const [, , recordingDir, authStatePath, workspaceUrl, flow, argsJSON] =
  process.argv;

if (!recordingDir || !workspaceUrl || !flow) {
  console.error(
    "Usage: record-demo.mjs <dir> <authPath> <url> <flow> <argsJSON>"
  );
  process.exit(1);
}

const args = argsJSON ? JSON.parse(argsJSON) : {};
mkdirSync(recordingDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Smoothly glide the mouse cursor to the center of a locator.
 * Uses many small steps so Playwright's video captures a visible trail.
 */
async function glideToLocator(page, locator, opts = {}) {
  const el = locator.first();
  await el.waitFor({ state: "visible", timeout: 8000 });
  const box = await el.boundingBox();
  if (!box) return;
  const targetX = box.x + box.width / 2;
  const targetY = box.y + box.height / 2;
  await page.mouse.move(targetX, targetY, { steps: opts.steps ?? 25 });
  await sleep(opts.pause ?? 300);
}

/** Glide to a locator then click it. */
async function glideAndClick(page, locator, opts = {}) {
  await glideToLocator(page, locator, opts);
  await locator.first().click();
}

/** Glide to an input, click it, then type character-by-character. */
async function glideAndType(page, locator, text, opts = {}) {
  await glideToLocator(page, locator, opts);
  await locator.first().click();
  await sleep(200);
  // Type one character at a time for a realistic feel
  for (const ch of text) {
    await page.keyboard.type(ch, { delay: 0 });
    await sleep(35);
  }
  await sleep(300);
}

/* ───── Flow: Add Single Client ───── */

async function flowAddSingle(page) {
  const {
    firstName = "First Name",
    lastName = "Last Name",
    email = "client@email.com",
    clientTypeIndex = 0
  } = args;

  const timestamps = [];

  // Step 0: All Clients page
  timestamps.push(new Date().toISOString());
  await page.goto(`${workspaceUrl}/home/client`, {
    waitUntil: "networkidle",
    timeout: 30000
  });
  await sleep(1200);

  // Step 1: Glide to Add Client button and click
  timestamps.push(new Date().toISOString());
  await glideAndClick(page, page.locator(".add-client__button"));
  await page.waitForURL(/view=invite-single-client/, { timeout: 10000 });
  await sleep(800);

  // Step 2: Modal opens — wait for form
  timestamps.push(new Date().toISOString());
  await page.waitForSelector('input[name="first_name"]', { timeout: 10000 });
  await sleep(600);

  // Step 3: Glide to client type radio and select
  timestamps.push(new Date().toISOString());
  const radio = page.locator('input[name="clientType"]').nth(clientTypeIndex);
  await glideToLocator(page, radio);
  await radio.check();
  await sleep(500);

  // Step 4: Glide and type first name
  timestamps.push(new Date().toISOString());
  await glideAndType(page, page.locator('input[name="first_name"]'), firstName);

  // Step 5: Glide and type last name
  timestamps.push(new Date().toISOString());
  await glideAndType(page, page.locator('input[name="last_name"]'), lastName);

  // Step 6: Glide and type email
  timestamps.push(new Date().toISOString());
  await glideAndType(page, page.locator('input[name="email"]'), email);

  // Step 7: Review — move cursor away and pause
  timestamps.push(new Date().toISOString());
  await page.mouse.move(640, 200, { steps: 15 });
  await sleep(2500);

  return timestamps;
}

/* ───── Flow: Add Multiple Clients ───── */

async function flowAddMultiple(page) {
  const { clients = [] } = args;

  // Default clients if none provided
  const clientList =
    clients.length > 0
      ? clients
      : [
          { firstName: "Alice", lastName: "Nguyen", email: "alice@demo.com" },
          { firstName: "Bob", lastName: "Tran", email: "bob@demo.com" }
        ];

  const timestamps = [];

  // Step 0: All Clients page
  timestamps.push(new Date().toISOString());
  await page.goto(`${workspaceUrl}/home/client`, {
    waitUntil: "networkidle",
    timeout: 30000
  });
  await sleep(1200);

  // Step 1: Open Add Client dropdown
  timestamps.push(new Date().toISOString());
  await glideAndClick(page, page.locator(".add-client__button"));
  await page.waitForURL(/view=invite-single-client/, { timeout: 10000 });
  await sleep(800);

  // Step 2: Click "Add Multiple Clients" link/button
  timestamps.push(new Date().toISOString());
  const multiBtn = page.locator("text=Add Multiple Clients").first();
  await glideAndClick(page, multiBtn);
  await sleep(1000);

  // Step 3+: Fill each client row
  for (let i = 0; i < clientList.length; i++) {
    const client = clientList[i];
    timestamps.push(new Date().toISOString());

    // If there's an "add row" button for subsequent clients, click it
    if (i > 0) {
      const addRowBtn = page.locator('[class*="add-row"], button:has-text("+")').first();
      try {
        await glideAndClick(page, addRowBtn, { pause: 400 });
        await sleep(500);
      } catch {
        // Row might already exist
      }
    }

    // Fill the row fields — selectors may vary
    const firstNameInput = page.locator('input[name="first_name"]').nth(i);
    const lastNameInput = page.locator('input[name="last_name"]').nth(i);
    const emailInput = page.locator('input[name="email"]').nth(i);

    await glideAndType(page, firstNameInput, client.firstName || "Client");
    await glideAndType(page, lastNameInput, client.lastName || `Demo${i + 1}`);
    await glideAndType(page, emailInput, client.email || `client${i + 1}@demo.com`);
  }

  // Final review
  timestamps.push(new Date().toISOString());
  await page.mouse.move(640, 200, { steps: 15 });
  await sleep(2500);

  return timestamps;
}

/* ───── Main ───── */

async function main() {
  const browser = await chromium.launch({ headless: true });

  const contextOptions = {
    recordVideo: {
      dir: recordingDir,
      size: { width: 1280, height: 720 }
    },
    viewport: { width: 1280, height: 720 }
  };

  if (authStatePath && existsSync(authStatePath)) {
    contextOptions.storageState = authStatePath;
  }

  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();

  // Inject a visible cursor overlay since headless Chrome hides the mouse
  await page.addInitScript(() => {
    const cursor = document.createElement("div");
    cursor.id = "__demo-cursor__";
    Object.assign(cursor.style, {
      position: "fixed",
      zIndex: "2147483647",
      pointerEvents: "none",
      width: "20px",
      height: "20px",
      borderRadius: "50%",
      background: "rgba(255, 80, 80, 0.7)",
      border: "2px solid rgba(255, 255, 255, 0.9)",
      boxShadow: "0 0 8px rgba(255, 80, 80, 0.5)",
      transform: "translate(-50%, -50%)",
      transition: "width 0.1s, height 0.1s, background 0.1s",
      left: "-100px",
      top: "-100px"
    });
    document.addEventListener("DOMContentLoaded", () => {
      document.body.appendChild(cursor);
    });
    // If DOM already loaded
    if (document.body) document.body.appendChild(cursor);

    document.addEventListener("mousemove", (e) => {
      const el = document.getElementById("__demo-cursor__");
      if (el) {
        el.style.left = e.clientX + "px";
        el.style.top = e.clientY + "px";
      }
    });
    document.addEventListener("mousedown", () => {
      const el = document.getElementById("__demo-cursor__");
      if (el) {
        el.style.width = "14px";
        el.style.height = "14px";
        el.style.background = "rgba(255, 50, 50, 0.9)";
      }
    });
    document.addEventListener("mouseup", () => {
      const el = document.getElementById("__demo-cursor__");
      if (el) {
        el.style.width = "20px";
        el.style.height = "20px";
        el.style.background = "rgba(255, 80, 80, 0.7)";
      }
    });
  });

  let timestamps = [];

  try {
    switch (flow) {
      case "add-multiple":
        timestamps = await flowAddMultiple(page);
        break;
      case "add-single":
      default:
        timestamps = await flowAddSingle(page);
        break;
    }

    await page.close();
    await context.close();
  } catch (err) {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    console.log(JSON.stringify({ ok: false, error: err.message, timestamps }));
    process.exit(0);
  }

  await browser.close();

  const videoFile =
    readdirSync(recordingDir).find(
      (f) => f.endsWith(".webm") || f.endsWith(".mp4")
    ) || null;

  console.log(JSON.stringify({ ok: true, videoFile, timestamps }));
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: err.message, timestamps: [] }));
  process.exit(0);
});
