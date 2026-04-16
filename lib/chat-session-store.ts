import type { RecordedDemo } from "@/lib/demo-session";
import type { BillingEvidencePayload, CodexThreadPayload, ContextBuilderPayload, EvidenceGatePayload, SourceReference } from "@/lib/types";

export type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
  demoQuestion?: string;
  demoSources?: SourceReference[];
  demoRecording?: RecordedDemo | null;
  codexThread?: CodexThreadPayload | null;
  contextBuilder?: ContextBuilderPayload;
  evidenceGate?: EvidenceGatePayload | null;
  billingEvidence?: BillingEvidencePayload | null;
  followUps?: string[];
  sources?: SourceReference[];
};

export type StoredChatSession = {
  id: string;
  title: string;
  preview: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
};

export const ACTIVE_CHAT_SESSION_STORAGE_KEY = "everfit-swarm-chat-session-id";
export const CHAT_SESSIONS_STORAGE_KEY = "everfit-swarm-chat-sessions";

const LEGACY_WELCOME_MESSAGE = "Ask about the Everfit Help Center or product workflows.";

export function createSessionId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `session-${Date.now()}`;
}

export function createStoredSession(initialMessages: ChatMessage[]): StoredChatSession {
  const timestamp = new Date().toISOString();

  return {
    id: createSessionId(),
    title: "New chat",
    preview: "Start a new question",
    createdAt: timestamp,
    updatedAt: timestamp,
    messages: initialMessages
  };
}

export function loadStoredSessions(): {
  activeSessionId: string | null;
  sessions: StoredChatSession[];
} {
  if (typeof window === "undefined") {
    return {
      activeSessionId: null,
      sessions: []
    };
  }

  try {
    const rawSessions = window.localStorage.getItem(CHAT_SESSIONS_STORAGE_KEY);
    const rawActiveSessionId = window.localStorage.getItem(ACTIVE_CHAT_SESSION_STORAGE_KEY);
    const parsedSessions = rawSessions ? JSON.parse(rawSessions) : [];

    if (!Array.isArray(parsedSessions)) {
      return {
        activeSessionId: rawActiveSessionId,
        sessions: []
      };
    }

    const sessions = normalizeStoredSessions(
      parsedSessions.filter(isStoredChatSession).sort(sortSessions)
    );
    const activeSessionId = sessions.some((session) => session.id === rawActiveSessionId)
      ? rawActiveSessionId
      : sessions[0]?.id ?? null;

    return {
      activeSessionId,
      sessions
    };
  } catch {
    return {
      activeSessionId: null,
      sessions: []
    };
  }
}

export function persistStoredSessions(
  sessions: StoredChatSession[],
  activeSessionId: string | null
) {
  if (typeof window === "undefined") {
    return;
  }

  const normalizedSessions = normalizeStoredSessions(sessions);
  window.localStorage.setItem(CHAT_SESSIONS_STORAGE_KEY, JSON.stringify(normalizedSessions));

  if (activeSessionId && normalizedSessions.some((session) => session.id === activeSessionId)) {
    window.localStorage.setItem(ACTIVE_CHAT_SESSION_STORAGE_KEY, activeSessionId);
    return;
  }

  window.localStorage.removeItem(ACTIVE_CHAT_SESSION_STORAGE_KEY);
}

export function syncSessionMetadata(session: StoredChatSession): StoredChatSession {
  const normalizedSession = normalizeSession(session);
  const firstUserMessage = normalizedSession.messages.find((message) => message.role === "user");
  const latestMessage = [...normalizedSession.messages]
    .reverse()
    .find((message) => message.role === "assistant" || message.role === "user");

  return {
    ...normalizedSession,
    title: firstUserMessage ? truncate(firstUserMessage.content, 28) : "New chat",
    preview: latestMessage ? truncate(latestMessage.content, 54) : "Start a new question"
  };
}

export function isEmptySession(session: StoredChatSession) {
  return session.messages.length === 0;
}

export function normalizeStoredSessions(sessions: StoredChatSession[]) {
  const sortedSessions = [...sessions].map(normalizeSession).sort(sortSessions);
  const emptySession = sortedSessions.find((session) => isEmptySession(session)) ?? null;

  return sortedSessions.filter((session) => !isEmptySession(session) || session.id === emptySession?.id);
}

export function sortSessions(a: StoredChatSession, b: StoredChatSession) {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

function truncate(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1)}…`;
}

function isStoredChatSession(value: unknown): value is StoredChatSession {
  if (!value || typeof value !== "object") {
    return false;
  }

  const session = value as StoredChatSession;

  return (
    typeof session.id === "string" &&
    typeof session.title === "string" &&
    typeof session.preview === "string" &&
    typeof session.createdAt === "string" &&
    typeof session.updatedAt === "string" &&
    Array.isArray(session.messages)
  );
}

function normalizeSession(session: StoredChatSession): StoredChatSession {
  const isLegacyWelcomeOnly =
    session.messages.length === 1 &&
    session.messages[0]?.role === "assistant" &&
    session.messages[0]?.content.trim() === LEGACY_WELCOME_MESSAGE;

  if (!isLegacyWelcomeOnly) {
    return session;
  }

  return {
    ...session,
    messages: []
  };
}
