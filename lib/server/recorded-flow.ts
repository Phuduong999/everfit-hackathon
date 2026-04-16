import { execFile as execFileCallback } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getRecordingsDir } from "@/lib/server/browser-demo";
import { DEFAULT_WORKSPACE_URL } from "@/lib/demo-session";
import type { RecordedDemo, RecordedDemoStep } from "@/lib/demo-session";

const execFile = promisify(execFileCallback);

let isRecording = false;

const AUTH_STATE_PATH = path.join(
  process.cwd(),
  ".runtime",
  "browser-demo",
  "everfit-auth.json"
);

const RECORD_SCRIPT = path.join(process.cwd(), "scripts", "record-demo.mjs");

const ADD_SINGLE_STEPS: Omit<RecordedDemoStep, "screenshotFilename" | "timestamp">[] = [
  { index: 0, title: "Open All Clients page", description: "Navigate to the client list.", action: "navigate" },
  { index: 1, title: "Click Add Client", description: "Open the Add Client modal.", action: "click" },
  { index: 2, title: "Modal opens", description: "The form is now visible.", action: "wait" },
  { index: 3, title: "Select client type", description: "Choose the client type.", action: "click" },
  { index: 4, title: "Fill first name", description: "Enter the first name.", action: "fill" },
  { index: 5, title: "Fill last name", description: "Enter the last name.", action: "fill" },
  { index: 6, title: "Fill email", description: "Enter the email address.", action: "fill" },
  { index: 7, title: "Review", description: "Review before clicking Invite.", action: "wait" }
];

const ADD_MULTIPLE_STEPS: Omit<RecordedDemoStep, "screenshotFilename" | "timestamp">[] = [
  { index: 0, title: "Open All Clients page", description: "Navigate to the client list.", action: "navigate" },
  { index: 1, title: "Click Add Client", description: "Open the Add Client menu.", action: "click" },
  { index: 2, title: "Select Add Multiple", description: "Switch to Add Multiple Clients.", action: "click" },
];

type AddClientDraft = {
  firstName: string;
  lastName: string;
  email: string;
  clientType: "online" | "in_person" | "hybrid";
};

type AddMultipleClient = {
  firstName: string;
  lastName: string;
  email: string;
};

async function runRecordScript(
  recordingDir: string,
  flow: string,
  flowArgs: Record<string, unknown>
): Promise<{ videoFile: string | null; timestamps: string[] }> {
  const result = await execFile(
    "node",
    [
      RECORD_SCRIPT,
      recordingDir,
      AUTH_STATE_PATH,
      DEFAULT_WORKSPACE_URL,
      flow,
      JSON.stringify(flowArgs)
    ],
    {
      cwd: process.cwd(),
      timeout: 120000,
      maxBuffer: 10 * 1024 * 1024
    }
  );

  const parsed = JSON.parse(result.stdout.trim()) as {
    ok: boolean;
    videoFile?: string | null;
    error?: string;
    timestamps?: string[];
  };

  if (!parsed.ok) {
    throw new Error(parsed.error ?? "Recording script failed.");
  }

  return {
    videoFile: parsed.videoFile ?? null,
    timestamps: parsed.timestamps ?? []
  };
}

export async function runRecordedAddClientFlow(
  draft: AddClientDraft
): Promise<RecordedDemo> {
  if (isRecording) {
    throw new Error("A recording is already in progress.");
  }

  isRecording = true;
  const recordingId = `rec-${Date.now()}`;
  const recordingDir = path.join(getRecordingsDir(), recordingId);
  mkdirSync(recordingDir, { recursive: true });
  const startedAt = new Date().toISOString();

  const clientTypeIndex =
    draft.clientType === "in_person" ? 1 : draft.clientType === "hybrid" ? 2 : 0;

  try {
    const { videoFile, timestamps } = await runRecordScript(
      recordingDir,
      "add-single",
      { firstName: draft.firstName, lastName: draft.lastName, email: draft.email, clientTypeIndex }
    );

    const steps: RecordedDemoStep[] = ADD_SINGLE_STEPS.map((step, i) => ({
      ...step,
      screenshotFilename: "",
      timestamp: timestamps[i] ?? new Date().toISOString()
    }));

    return {
      flowKey: "add-client",
      recordingId,
      title: "Add Client Demo",
      steps,
      videoFilename: videoFile,
      startedAt,
      completedAt: new Date().toISOString()
    };
  } finally {
    isRecording = false;
  }
}

export async function runRecordedAddMultipleFlow(
  clients?: AddMultipleClient[]
): Promise<RecordedDemo> {
  if (isRecording) {
    throw new Error("A recording is already in progress.");
  }

  isRecording = true;
  const recordingId = `rec-${Date.now()}`;
  const recordingDir = path.join(getRecordingsDir(), recordingId);
  mkdirSync(recordingDir, { recursive: true });
  const startedAt = new Date().toISOString();

  try {
    const { videoFile, timestamps } = await runRecordScript(
      recordingDir,
      "add-multiple",
      { clients: clients ?? [] }
    );

    // Build dynamic steps: base steps + one per client row
    const clientList = clients && clients.length > 0
      ? clients
      : [
          { firstName: "Alice", lastName: "Nguyen", email: "alice@demo.com" },
          { firstName: "Bob", lastName: "Tran", email: "bob@demo.com" }
        ];

    const dynamicSteps: Omit<RecordedDemoStep, "screenshotFilename" | "timestamp">[] = [
      ...ADD_MULTIPLE_STEPS,
      ...clientList.map((c, i) => ({
        index: ADD_MULTIPLE_STEPS.length + i,
        title: `Fill client ${i + 1}`,
        description: `${c.firstName} ${c.lastName} (${c.email})`,
        action: "fill" as const
      })),
      {
        index: ADD_MULTIPLE_STEPS.length + clientList.length,
        title: "Review",
        description: "Review all clients before submitting.",
        action: "wait" as const
      }
    ];

    const steps: RecordedDemoStep[] = dynamicSteps.map((step, i) => ({
      ...step,
      screenshotFilename: "",
      timestamp: timestamps[i] ?? new Date().toISOString()
    }));

    return {
      flowKey: "add-multiple",
      recordingId,
      title: "Add Multiple Clients Demo",
      steps,
      videoFilename: videoFile,
      startedAt,
      completedAt: new Date().toISOString()
    };
  } finally {
    isRecording = false;
  }
}

export function isRecordingInProgress(): boolean {
  return isRecording;
}
