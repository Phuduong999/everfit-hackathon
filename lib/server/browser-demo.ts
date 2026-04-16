import { execFile as execFileCallback, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DEFAULT_WORKSPACE_URL } from "@/lib/demo-session";

const execFile = promisify(execFileCallback);

const PINCHTAB_PORT = 9867;
const PINCHTAB_BASE_URL = `http://127.0.0.1:${PINCHTAB_PORT}`;
const RUNTIME_DIR = path.join(process.cwd(), ".runtime", "browser-demo");
const PLAYWRIGHT_SESSION = "everfit-demo";
const PLAYWRIGHT_PROFILE_DIR = path.join(RUNTIME_DIR, "playwright-profile");
const PLAYWRIGHT_AUTH_PATH = path.join(RUNTIME_DIR, "everfit-auth.json");
const LOGIN_EMAIL_NAME = "Your Email Address";
const LOGIN_PASSWORD_NAME = "Password";
const LOGIN_BUTTON_NAME = "LOGIN";

type PinchTabConfig = {
  server?: {
    token?: string;
  };
};

type PinchTabHealthPayload = {
  status: string;
  version?: string;
  instances?: number;
  defaultInstance?: {
    id: string;
    status: string;
  } | null;
};

type PinchTabInteractiveNode = {
  ref: string;
  role: string;
  name?: string;
};

type PinchTabSnapshotPayload = {
  nodes?: PinchTabInteractiveNode[];
};

type BrowserStatus = {
  authStateReady: boolean;
  pinchTab: {
    ready: boolean;
    running: boolean;
    version?: string;
    currentUrl?: string;
    currentTitle?: string;
    currentNodeCount?: number;
    instanceId?: string | null;
    error?: string;
  };
  playwright: {
    sessionOpen: boolean;
    sessionName: string;
  };
};

type EverfitLoginResult = {
  authStatePath: string;
  pinchTabUrl?: string;
  playwrightSessionOpen: boolean;
};

type AddClientDraft = {
  firstName: string;
  lastName: string;
  email: string;
  clientType: "online" | "in_person" | "hybrid";
};

export async function ensurePinchTabReady(targetUrl?: string) {
  ensureRuntimeDir();

  const currentHealth = await getPinchTabHealth();
  if (!currentHealth) {
    startPinchTabServer();
    await waitForPinchTab();
  }

  if (targetUrl) {
    await runPinchTabCli(["nav", targetUrl]);
    await waitFor(async () => {
      const page = await readPinchTabCurrentPage();
      return Boolean(page?.url && page.url !== "about:blank");
    }, 20, 500, "PinchTab did not finish navigation.");
  }

  return getPinchTabHealth();
}

export async function getBrowserStatus(): Promise<BrowserStatus> {
  const health = await getPinchTabHealth();
  const currentPage = health ? await readPinchTabCurrentPage() : null;

  return {
    authStateReady: existsSync(PLAYWRIGHT_AUTH_PATH),
    pinchTab: {
      ready: health?.status === "ok",
      running: Boolean(health),
      version: health?.version,
      currentUrl: currentPage?.url,
      currentTitle: currentPage?.title,
      currentNodeCount: currentPage?.nodeCount,
      instanceId: health?.defaultInstance?.id ?? null
    },
    playwright: {
      sessionOpen: await isPlaywrightSessionOpen(),
      sessionName: PLAYWRIGHT_SESSION
    }
  };
}

export async function capturePinchTabScreenshot(): Promise<Buffer> {
  const token = readPinchTabToken();
  if (!token) {
    throw new Error("PinchTab token is not available.");
  }

  const response = await fetch(`${PINCHTAB_BASE_URL}/screenshot?fullPage=false`, {
    headers: {
      Authorization: `Bearer ${token}`
    },
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`PinchTab screenshot failed with status ${response.status}.`);
  }

  const payload = (await response.json()) as { base64?: string };
  if (!payload.base64) {
    throw new Error("PinchTab screenshot payload is empty.");
  }

  return Buffer.from(payload.base64, "base64");
}

export async function loginEverfitWithBrowserTools(email: string, password: string, url: string): Promise<EverfitLoginResult> {
  if (!email.trim() || !password.trim()) {
    throw new Error("Email and password are required.");
  }

  await ensurePinchTabReady(url);
  await maybeLoginPinchTab(email, password);
  await ensurePlaywrightSession(url);
  await maybeLoginPlaywright(email, password);
  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "state-save", PLAYWRIGHT_AUTH_PATH]);

  const status = await getBrowserStatus();

  return {
    authStatePath: PLAYWRIGHT_AUTH_PATH,
    pinchTabUrl: status.pinchTab.currentUrl,
    playwrightSessionOpen: status.playwright.sessionOpen
  };
}

export async function startAddClientFlow() {
  await ensurePlaywrightSession(`${DEFAULT_WORKSPACE_URL}/home/client`);
  await runPlaywrightCli([
    "-s=" + PLAYWRIGHT_SESSION,
    "run-code",
    `function(page){
      return page.locator('.add-client__button').click().then(async () => {
        await page.waitForURL(/view=invite-single-client/, { timeout: 10000 });
        return page.url();
      });
    }`
  ]);
}

export async function fillAddClientDraft(draft: AddClientDraft) {
  await ensurePlaywrightSession(`${DEFAULT_WORKSPACE_URL}/home/client?view=invite-single-client`);

  const clientTypeIndex = draft.clientType === "in_person" ? 1 : draft.clientType === "hybrid" ? 2 : 0;
  const code = `function(page){
    return (async () => {
      await page.waitForSelector('input[name="first_name"]', { timeout: 10000 });
      const radios = page.locator('input[name="clientType"]');
      await radios.nth(${clientTypeIndex}).check();
      await page.locator('input[name="first_name"]').fill(${JSON.stringify(draft.firstName)});
      await page.locator('input[name="last_name"]').fill(${JSON.stringify(draft.lastName)});
      await page.locator('input[name="email"]').fill(${JSON.stringify(draft.email)});
      return page.url();
    })();
  }`;

  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "run-code", code]);
}

export async function capturePlaywrightScreenshot(): Promise<Buffer> {
  ensureRuntimeDir();
  const screenshotPath = path.join(RUNTIME_DIR, "playwright-demo.png");
  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "screenshot", "--filename", screenshotPath]);
  return readFileSync(screenshotPath);
}

export async function capturePlaywrightScreenshotToFile(outputPath: string): Promise<void> {
  const dir = path.dirname(outputPath);
  mkdirSync(dir, { recursive: true });
  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "screenshot", "--filename", outputPath]);
}

export function getRecordingsDir(): string {
  return path.join(RUNTIME_DIR, "recordings");
}

export { RUNTIME_DIR, PLAYWRIGHT_SESSION };

function ensureRuntimeDir() {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  mkdirSync(PLAYWRIGHT_PROFILE_DIR, { recursive: true });
}

async function getPinchTabHealth(): Promise<PinchTabHealthPayload | null> {
  const token = readPinchTabToken();
  if (!token) {
    return null;
  }

  try {
    const response = await fetch(`${PINCHTAB_BASE_URL}/health`, {
      headers: {
        Authorization: `Bearer ${token}`
      },
      cache: "no-store"
    });
    if (!response.ok) {
      return null;
    }

    return (await response.json()) as PinchTabHealthPayload;
  } catch {
    return null;
  }
}

async function readPinchTabCurrentPage() {
  try {
    const output = await runPinchTabCli(["snap", "-i", "-c"]);
    const firstLine = output.stdout.split("\n").find((line) => line.startsWith("# "));
    if (!firstLine) {
      return null;
    }

    const match = /^# (?<title>.+) \| (?<url>https?:\/\/.+) \| (?<count>\d+) nodes$/.exec(firstLine.trim());
    if (!match?.groups) {
      return null;
    }

    return {
      title: match.groups.title,
      url: match.groups.url,
      nodeCount: Number(match.groups.count)
    };
  } catch {
    return null;
  }
}

function startPinchTabServer() {
  const child = spawn("npx", ["-y", "pinchtab"], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    env: process.env
  });
  child.unref();
}

async function waitForPinchTab() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const health = await getPinchTabHealth();
    if (health?.status === "ok") {
      return;
    }

    await delay(500);
  }

  throw new Error("PinchTab did not become ready in time.");
}

async function maybeLoginPinchTab(email: string, password: string) {
  const interactiveNodes = await getPinchTabInteractiveNodes();
  const emailField = interactiveNodes.find((node) => node.role === "textbox" && node.name === LOGIN_EMAIL_NAME);
  const passwordField = interactiveNodes.find((node) => node.role === "textbox" && node.name === LOGIN_PASSWORD_NAME);
  const loginButton = interactiveNodes.find((node) => node.role === "button" && node.name === LOGIN_BUTTON_NAME);

  if (!emailField || !passwordField || !loginButton) {
    return;
  }

  await runPinchTabCli(["fill", emailField.ref, email]);
  await runPinchTabCli(["fill", passwordField.ref, password]);
  await runPinchTabCli(["click", loginButton.ref]);

  await waitFor(async () => {
    const page = await readPinchTabCurrentPage();
    return Boolean(page?.url?.includes("/home/"));
  }, 20, 1000, "PinchTab did not reach the Everfit home screen after login.");
}

async function getPinchTabInteractiveNodes() {
  const token = readPinchTabToken();
  if (!token) {
    return [] as PinchTabInteractiveNode[];
  }

  const response = await fetch(`${PINCHTAB_BASE_URL}/snapshot?filter=interactive`, {
    headers: {
      Authorization: `Bearer ${token}`
    },
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`PinchTab snapshot failed with status ${response.status}.`);
  }

  const payload = (await response.json()) as PinchTabSnapshotPayload;
  return payload.nodes ?? [];
}

export async function ensurePlaywrightSession(url: string) {
  if (await isPlaywrightSessionOpen()) {
    await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "goto", url]);
    return;
  }

  await runPlaywrightCli([
    "-s=" + PLAYWRIGHT_SESSION,
    "open",
    url,
    "--persistent",
    `--profile=${PLAYWRIGHT_PROFILE_DIR}`
  ]);

  if (existsSync(PLAYWRIGHT_AUTH_PATH)) {
    try {
      await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "state-load", PLAYWRIGHT_AUTH_PATH]);
      await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "goto", url]);
    } catch {
      // Ignore stale state files and continue with the open browser.
    }
  }
}

async function maybeLoginPlaywright(email: string, password: string) {
  const snapshot = await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "snapshot"]);
  if (!snapshot.stdout.includes("Everfit Login")) {
    return;
  }

  const emailRef = extractPlaywrightRef(snapshot.stdout, LOGIN_EMAIL_NAME);
  const passwordRef = extractPlaywrightRef(snapshot.stdout, LOGIN_PASSWORD_NAME);
  const loginRef = extractPlaywrightRef(snapshot.stdout, LOGIN_BUTTON_NAME);

  if (!emailRef || !passwordRef || !loginRef) {
    throw new Error("Unable to locate the Everfit login controls in Playwright.");
  }

  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "fill", emailRef, email]);
  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "fill", passwordRef, password]);
  await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "click", loginRef]);

  await waitFor(async () => {
    const current = await runPlaywrightCli(["-s=" + PLAYWRIGHT_SESSION, "snapshot"]);
    return current.stdout.includes("/home/client") || current.stdout.includes("All Clients - Everfit");
  }, 20, 1000, "Playwright CLI did not reach the Everfit home screen after login.");
}

async function isPlaywrightSessionOpen() {
  try {
    const output = await runPlaywrightCli(["list"]);
    return output.stdout.includes(`- ${PLAYWRIGHT_SESSION}:`);
  } catch {
    return false;
  }
}

async function runPinchTabCli(args: string[]) {
  return runCommand("npx", ["-y", "pinchtab", ...args]);
}

export async function runPlaywrightCli(args: string[]) {
  return runCommand("npx", ["@playwright/cli@latest", ...args]);
}

async function runCommand(command: string, args: string[]) {
  try {
    return await execFile(command, args, {
      cwd: process.cwd(),
      env: process.env,
      maxBuffer: 20 * 1024 * 1024
    });
  } catch (error) {
    const details =
      error && typeof error === "object" && "stderr" in error
        ? String(error.stderr || error)
        : String(error);
    throw new Error(details.trim() || `Command failed: ${command} ${args.join(" ")}`);
  }
}

function readPinchTabToken() {
  const configPath = path.join(os.homedir(), ".pinchtab", "config.json");
  if (!existsSync(configPath)) {
    return null;
  }

  const config = JSON.parse(readFileSync(configPath, "utf8")) as PinchTabConfig;
  return config.server?.token ?? null;
}

function extractPlaywrightRef(snapshot: string, label: string) {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escapedLabel}"? \\[ref=(e\\d+)\\]`, "i").exec(snapshot);
  return match?.[1] ?? null;
}

async function waitFor(check: () => Promise<boolean>, attempts: number, intervalMs: number, errorMessage: string) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await check()) {
      return;
    }
    await delay(intervalMs);
  }

  throw new Error(errorMessage);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { DEFAULT_WORKSPACE_URL };
export type { AddClientDraft, BrowserStatus };
