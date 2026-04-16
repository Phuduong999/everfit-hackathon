import type { SourceReference } from "@/lib/types";

export type RecordedDemoStep = {
  index: number;
  title: string;
  description: string;
  action: "navigate" | "click" | "fill" | "wait";
  screenshotFilename: string;
  timestamp: string;
};

export type RecordedDemo = {
  flowKey: string;
  recordingId: string;
  title: string;
  steps: RecordedDemoStep[];
  videoFilename?: string | null;
  startedAt: string;
  completedAt: string;
};

export const DEMO_SESSION_COOKIE = "everfit-demo-session";
export const DEFAULT_WORKSPACE_URL = "https://app.everfit.io";
export const DEMO_SESSION_MAX_AGE = 60 * 60 * 12;

export type DemoFlowPlan = {
  key: "add-client";
  title: string;
  summary: string;
  articleTitle: string;
  articleUrl: string;
  steps: string[];
  sources: Array<Pick<SourceReference, "source_id" | "title" | "url" | "kind">>;
};

export type DemoSessionState = {
  workspaceUrl: string;
  accountEmail?: string;
  accountLabel?: string;
  helperExplanation?: string;
  flowPlan?: DemoFlowPlan;
  lastQuestion?: string;
  lastAnswer?: string;
  updatedAt: string;
};

export function createDemoSessionState(
  partial: Partial<Omit<DemoSessionState, "updatedAt">> = {}
): DemoSessionState {
  return {
    workspaceUrl: partial.workspaceUrl?.trim() || DEFAULT_WORKSPACE_URL,
    accountEmail: normalizeOptionalText(partial.accountEmail),
    accountLabel: normalizeOptionalText(partial.accountLabel),
    helperExplanation: normalizeOptionalText(partial.helperExplanation),
    flowPlan: partial.flowPlan,
    lastQuestion: normalizeOptionalText(partial.lastQuestion),
    lastAnswer: normalizeOptionalText(partial.lastAnswer),
    updatedAt: new Date().toISOString()
  };
}

export function mergeDemoSessionState(
  current: DemoSessionState | null,
  patch: Partial<Omit<DemoSessionState, "updatedAt">>
): DemoSessionState {
  return createDemoSessionState({
    ...(current ?? {}),
    ...patch
  });
}

export function parseDemoSessionCookie(rawValue: string | undefined): DemoSessionState | null {
  if (!rawValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue) as Partial<DemoSessionState>;
    return createDemoSessionState(parsed);
  } catch {
    return null;
  }
}

function normalizeOptionalText(value: string | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

export function buildDemoFlowFromAnswer(
  question: string,
  sources: SourceReference[]
): DemoFlowPlan | undefined {
  const normalizedQuestion = question.toLowerCase();
  const addClientSource = sources.find((source) => source.url.includes("/2836186-add-a-client"));

  if (!addClientSource && !normalizedQuestion.includes("add client")) {
    return undefined;
  }

  const relatedSources = (sources.length > 0 ? sources : addClientSource ? [addClientSource] : [])
    .slice(0, 3)
    .map((source) => ({
      source_id: source.source_id,
      title: source.title,
      url: source.url,
      kind: source.kind
    }));

  return {
    key: "add-client",
    title: "Add Client Flow",
    summary: "Open the Add new client modal, collect the client details, fill the form, and stop for review before sending the invite.",
    articleTitle: addClientSource?.title ?? "Add a client",
    articleUrl: addClientSource?.url ?? "https://help.everfit.io/en/articles/2836186-add-a-client",
    steps: [
      "Open Add Client from the All Clients page.",
      "Choose the client type and enter first name, last name, and email.",
      "Assign the coach if needed and keep Send email invitation aligned with the invite plan.",
      "Review the details in Everfit before clicking Invite."
    ],
    sources: relatedSources
  };
}
