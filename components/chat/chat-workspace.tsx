"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  LayoutPanelLeft,
  Loader2,
  MessageSquarePlus,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Send,
  Sparkles
} from "lucide-react";
import { ChatMessageCard } from "@/components/chat/chat-message-card";
import { ChatSessionSidebar } from "@/components/chat/chat-session-sidebar";
import { ShinyText } from "@/components/reactbits/shiny-text";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  createStoredSession,
  isEmptySession,
  loadStoredSessions,
  normalizeStoredSessions,
  persistStoredSessions,
  sortSessions,
  syncSessionMetadata,
  type ChatMessage,
  type StoredChatSession
} from "@/lib/chat-session-store";
import type { RecordedDemo } from "@/lib/demo-session";
import { cn } from "@/lib/utils";
import type { AskResponse, SourceReference } from "@/lib/types";

const initialMessages: ChatMessage[] = [];
const MAX_COMPOSER_HEIGHT = 160;
const SIDEBAR_COLLAPSE_KEY = "everfit-chat-sidebar-collapsed";
const REQUEST_TIMEOUT_MS = 120000;

type ContentTab = "answer" | "links";

const starterPrompts = [
  "How do I add a client?",
  "Summarize client management workflows.",
  "What can I do with public invite links?",
  "Explain the relationship between Client Features and Client Management."
];

const railItems = [
  { icon: MessageSquarePlus, label: "New" }
];

export function ChatWorkspace() {
  const [query, setQuery] = useState("");
  const [sessions, setSessions] = useState<StoredChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ContentTab>("answer");
  const [error, setError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isAwaitingResponse, setIsAwaitingResponse] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showVisualGuides, setShowVisualGuides] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) ?? null,
    [activeSessionId, sessions]
  );

  const messages = activeSession?.messages ?? [];
  const hasConversation = messages.length > 0 || isAwaitingResponse || isPending;
  const isBusy = isAwaitingResponse || isPending;
  const canSubmit = !isBusy;

  const linkSources = useMemo(() => {
    const sourceMap = new Map<string, SourceReference>();

    messages.forEach((message) => {
      if (!message.sources) {
        return;
      }

      message.sources.forEach((source) => {
        if (!sourceMap.has(source.url)) {
          sourceMap.set(source.url, source);
        }
      });
    });

    return Array.from(sourceMap.values());
  }, [messages]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1");
  }, []);

  useEffect(() => {
    const stored = loadStoredSessions();

    if (stored.sessions.length > 0) {
      const nextActiveSessionId =
        stored.activeSessionId && stored.sessions.some((session) => session.id === stored.activeSessionId)
          ? stored.activeSessionId
          : stored.sessions[0]?.id ?? null;

      setSessions(normalizeStoredSessions(stored.sessions));
      setActiveSessionId(nextActiveSessionId);
      setIsReady(true);
      return;
    }

    setSessions([]);
    setActiveSessionId(null);
    setIsReady(true);
  }, []);

  useEffect(() => {
    if (!isReady) {
      return;
    }

    persistStoredSessions(sessions, activeSessionId);
  }, [activeSessionId, isReady, sessions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    if (activeSession?.title) {
      document.title = activeSession.title;
      return;
    }
    document.title = "Ask anything";
  }, [activeSession?.title, messages.length, activeSessionId, isPending, streamingMessageId, activeTab]);

  useEffect(() => {
    resizeComposer();
  }, [query]);

  const resizeComposer = () => {
    const textarea = composerRef.current;
    if (!textarea) {
      return;
    }

    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_COMPOSER_HEIGHT)}px`;
  };

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? "1" : "0");
    }
  };

  const createNewSession = () => {
    const existingDraftSession = sessions.find((session) => isEmptySession(session));
    if (existingDraftSession) {
      setActiveSessionId(existingDraftSession.id);
      setQuery("");
      setError(null);
      setIsAwaitingResponse(false);
      setActiveTab("answer");
      return existingDraftSession.id;
    }

    const nextSession = createStoredSession(initialMessages);
    setSessions((current) => normalizeStoredSessions([nextSession, ...current].sort(sortSessions)));
    setActiveSessionId(nextSession.id);
    setQuery("");
    setError(null);
    setActiveTab("answer");
    return nextSession.id;
  };

  const resetBusyState = () => {
    setIsAwaitingResponse(false);
    setStreamingMessageId(null);
    setError(null);
  };

  const currentComposerValue = () => {
    return composerRef.current?.value ?? query;
  };

  const selectSession = (sessionId: string) => {
    setActiveSessionId(sessionId);
    setQuery("");
    setError(null);
    setActiveTab("answer");
  };

  const renameSession = (sessionId: string, title: string) => {
    setSessions((current) =>
      current.map((session) =>
        session.id === sessionId
          ? { ...session, title, updatedAt: new Date().toISOString() }
          : session
      )
    );
  };

  const deleteSession = (sessionId: string) => {
    const remainingSessions = normalizeStoredSessions(
      sessions.filter((session) => session.id !== sessionId)
    );

    setSessions(remainingSessions);

    if (activeSessionId === sessionId) {
      setActiveSessionId(remainingSessions[0]?.id ?? null);
      setQuery("");
      setError(null);
      setIsAwaitingResponse(false);
      setActiveTab("answer");
    }
  };

  const updateSessionMessages = (
    sessionId: string,
    updater: (session: StoredChatSession) => StoredChatSession
  ) => {
    setSessions((current) =>
      normalizeStoredSessions(
        current
          .map((session) => {
            if (session.id !== sessionId) {
              return session;
            }

            return syncSessionMetadata(updater(session));
          })
          .sort(sortSessions)
      )
    );
  };

  const updateMessageRecording = (messageId: string, recording: RecordedDemo) => {
    if (!activeSessionId) {
      return;
    }

    updateSessionMessages(activeSessionId, (session) => ({
      ...session,
      updatedAt: new Date().toISOString(),
      messages: session.messages.map((message) =>
        message.id === messageId
          ? {
              ...message,
              demoRecording: recording
            }
          : message
      )
    }));
  };

  const submitPrompt = async (rawPrompt: string) => {
    const trimmedPrompt = rawPrompt.trim();
    if (!trimmedPrompt || isBusy || !isReady) {
      return;
    }

    const currentSessionId = activeSessionId ?? createNewSession();

    setError(null);
    setQuery("");
    setIsAwaitingResponse(true);
    setActiveTab("answer");

    const userMessage: ChatMessage = {
      id: `${Date.now()}-user`,
      role: "user",
      content: trimmedPrompt
    };

    updateSessionMessages(currentSessionId, (session) => ({
      ...session,
      updatedAt: new Date().toISOString(),
      messages: [...session.messages, userMessage]
    }));

    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: trimmedPrompt,
            include_context: false,
            include_prompt: false,
            session_id: currentSessionId
          }),
          signal: controller.signal
        });
      } finally {
        window.clearTimeout(timeoutId);
      }

      const payload = (await response.json()) as AskResponse & { error?: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.error ?? "Unable to answer the request");
      }

      const assistantMessage: ChatMessage = {
        id: `${Date.now()}-assistant`,
        role: "assistant",
        content: payload.answer,
        demoQuestion: trimmedPrompt,
        demoSources: payload.sources,
        demoRecording: null,
        codexThread: payload.codex_thread,
        contextBuilder: payload.context_builder,
        evidenceGate: payload.evidence_gate,
        billingEvidence: payload.billing_evidence,
        followUps: buildFollowUps(trimmedPrompt, payload.answer, payload.sources),
        sources: payload.sources
      };

      setIsAwaitingResponse(false);
      setStreamingMessageId(assistantMessage.id);

      startTransition(() => {
        updateSessionMessages(currentSessionId, (session) => ({
          ...session,
          updatedAt: new Date().toISOString(),
          messages: [...session.messages, assistantMessage]
        }));
      });
    } catch (requestError) {
      const message =
        requestError instanceof DOMException && requestError.name === "AbortError"
          ? "The request took too long. Please try again."
          : requestError instanceof Error
            ? requestError.message
            : "Unable to answer the request";
      setIsAwaitingResponse(false);
      setError(message);
    }
  };

  return (
    <div className="flex h-full overflow-hidden bg-[#fcfbf7] text-[#27241f]">
      <aside className="hidden h-full min-h-0 border-r border-[#ece7dc] bg-[#faf8f2] lg:flex">
        <div className="flex w-11 flex-col items-center justify-between py-2">
          <div className="flex flex-col items-center gap-2">
            <button
              aria-label={sidebarCollapsed ? "Show threads" : "Hide threads"}
              className="group relative flex size-8 items-center justify-center rounded-xl text-[#35322d] transition hover:bg-black/4"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? "Show threads" : "Hide threads"}
              type="button"
            >
              <Sparkles className="size-4 transition group-hover:scale-75 group-hover:opacity-0 group-focus-visible:scale-75 group-focus-visible:opacity-0" />
              {sidebarCollapsed ? (
                <PanelLeftOpen className="absolute size-4 scale-75 opacity-0 transition group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100" />
              ) : (
                <PanelLeftClose className="absolute size-4 scale-75 opacity-0 transition group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100" />
              )}
            </button>
            {railItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  className="flex size-8 items-center justify-center rounded-xl text-[#777066] hover:bg-black/4 hover:text-[#2f2b25]"
                  key={item.label}
                  onClick={() => {
                    if (item.label === "New") {
                      createNewSession();
                    }
                  }}
                  type="button"
                >
                  <Icon className="size-4" />
                </button>
              );
            })}
          </div>

          <div />
        </div>

        {!sidebarCollapsed ? (
          <div className="h-full min-h-0 w-[270px] border-l border-[#ece7dc] px-3 py-4">
            <ChatSessionSidebar
              activeSessionId={activeSessionId}
              onCreateSession={createNewSession}
              onDeleteSession={deleteSession}
              onRenameSession={renameSession}
              onSelectSession={selectSession}
              sessions={sessions}
            />
          </div>
        ) : null}
      </aside>

      <div className="min-h-0 min-w-0 flex-1">
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0 flex items-center justify-between px-4 py-3 sm:px-6 lg:hidden">
            <Sheet>
              <SheetTrigger className={cn(buttonVariants({ variant: "outline" }), "rounded-full")}>
                <LayoutPanelLeft className="size-4" />
                Threads
              </SheetTrigger>
              <SheetContent className="w-[320px] border-[#ece7dc] bg-[#faf8f2] p-0" side="left">
                <SheetHeader className="border-b border-[#ece7dc] px-6 py-4 text-left">
                  <SheetTitle>Everfit</SheetTitle>
                  <SheetDescription>Threads</SheetDescription>
                </SheetHeader>
                <div className="px-4 py-4">
                  <ChatSessionSidebar
                    activeSessionId={activeSessionId}
                    onCreateSession={createNewSession}
                    onDeleteSession={deleteSession}
                    onRenameSession={renameSession}
                    onSelectSession={selectSession}
                    sessions={sessions}
                  />
                </div>
              </SheetContent>
            </Sheet>

            <Link
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "rounded-full")}
              href="/graph"
            >
              <Network className="size-4" />
              Graph
            </Link>
          </div>

          {!hasConversation ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="mx-auto flex w-full max-w-5xl justify-center px-6 pt-10">
                <h1 className="mb-6 text-center text-[42px] font-medium leading-tight tracking-normal text-[#23201b]">
                  <ShinyText
                    color="#25221d"
                    delay={0.7}
                    shineColor="#9a948b"
                    speed={2.8}
                    text="Ask anything"
                  />
                </h1>
              </div>

              <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center px-6 pb-20">
                <div className="w-full max-w-[720px] rounded-[24px] border border-[#e6dfd2] bg-white p-3 shadow-sm sm:max-w-[640px]">
                  <Textarea
                    className="min-h-9 resize-none border-none bg-transparent px-0 py-0 text-base shadow-none focus-visible:ring-0"
                    onChange={(event) => setQuery(event.currentTarget.value)}
                    onInput={resizeComposer}
                    onKeyDown={(event) => {
                      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                        event.preventDefault();
                        if (canSubmit) {
                          void submitPrompt(currentComposerValue());
                        }
                      }
                    }}
                    placeholder="Type / for search modes and shortcuts"
                    ref={composerRef}
                    rows={1}
                    style={{ maxHeight: MAX_COMPOSER_HEIGHT }}
                    value={query}
                  />

                  <div className="mt-3 flex items-center justify-end">
                    <button
                      className={cn(
                        "rounded-full p-2.5 text-white transition",
                        canSubmit ? "bg-[#1d1b18] hover:bg-[#11100e]" : "bg-[#a29d95] opacity-70"
                      )}
                      aria-disabled={!canSubmit}
                      onClick={() => {
                        if (canSubmit) {
                          void submitPrompt(currentComposerValue());
                        }
                      }}
                      type="button"
                    >
                      <Send className="size-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-6 w-full max-w-[760px] rounded-[24px] border border-[#ece5d8] bg-[#f7f4ee] p-4 text-[#5a534b] shadow-sm sm:max-w-[680px]">
                  <div className="mb-3 flex items-center gap-2 text-sm">
                    <Search className="size-4" />
                    Try Everfit
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {starterPrompts.map((prompt) => (
                      <button
                        className="rounded-full bg-white px-4 py-2 text-sm text-[#4a453e] shadow-sm transition hover:bg-[#fcfaf5]"
                        key={prompt}
                        onClick={() => void submitPrompt(prompt)}
                        type="button"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="sticky top-0 z-20 border-b border-[#ece7dc] bg-[#fcfbf7]/95 backdrop-blur">
                <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3">
                  <div className="flex items-center gap-8 text-sm text-[#625c54]">
                    <button
                      className={cn(
                        "border-b-2 pb-2 transition",
                        activeTab === "answer"
                          ? "border-[#22201c] font-medium text-[#22201c]"
                          : "border-transparent hover:text-[#22201c]"
                      )}
                      onClick={() => setActiveTab("answer")}
                      type="button"
                    >
                      Answer
                    </button>
                    <button
                      className={cn(
                        "border-b-2 pb-2 transition",
                        activeTab === "links"
                          ? "border-[#22201c] font-medium text-[#22201c]"
                          : "border-transparent hover:text-[#22201c]"
                      )}
                      onClick={() => setActiveTab("links")}
                      type="button"
                    >
                      Links
                    </button>
                    <button
                      className={cn(
                        "border-b-2 pb-2 transition",
                        showVisualGuides
                          ? "border-[#8d806f] font-medium text-[#22201c]"
                          : "border-transparent hover:text-[#22201c]"
                      )}
                      onClick={() => setShowVisualGuides((current) => !current)}
                      type="button"
                    >
                      Visual Guide {showVisualGuides ? "On" : "Off"}
                    </button>
                  </div>

                  <Link
                    className={cn(buttonVariants({ size: "sm" }), "rounded-full bg-[#25221d] text-white hover:bg-[#1d1b17]")}
                    href="/graph"
                  >
                    Open graph
                  </Link>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
                <div className="mx-auto max-w-3xl pb-40">
                  {activeTab === "answer" ? (
                    <div className="flex flex-col gap-8">
                      {messages.map((message) => (
                        <ChatMessageCard
                          key={message.id}
                          content={message.content}
                          demoQuestion={message.demoQuestion}
                          demoRecording={message.demoRecording}
                          demoSources={message.demoSources}
                          codexThread={message.codexThread}
                          contextBuilder={message.contextBuilder}
                          evidenceGate={message.evidenceGate}
                          billingEvidence={message.billingEvidence}
                          followUps={message.followUps}
                          id={message.id}
                          onDemoRecordingChange={updateMessageRecording}
                          onFollowUpClick={(prompt) => void submitPrompt(prompt)}
                          onStreamComplete={(messageId) => {
                            setStreamingMessageId((current) => (current === messageId ? null : current));
                          }}
                          role={message.role}
                          showVisualGuides={showVisualGuides}
                          sources={message.sources}
                          streaming={message.id === streamingMessageId}
                        />
                      ))}

                      {isAwaitingResponse ? <PendingAssistantCard /> : null}
                      <div ref={messagesEndRef} />
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {linkSources.length === 0 ? (
                        <div className="rounded-[24px] border border-[#ece5d8] bg-white p-6 text-sm text-[#6f685f] shadow-sm">
                          No links available for this thread yet.
                        </div>
                      ) : (
                        linkSources.map((source) => (
                          <a
                            className="block rounded-[24px] border border-[#ece5d8] bg-white p-5 shadow-sm transition hover:bg-[#faf7f1]"
                            href={source.url}
                            key={source.url}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="text-sm font-medium text-[#2f2a24]">{source.title}</div>
                              <div className="flex shrink-0 items-center gap-2">
                                {source.media_assets?.length ? (
                                  <Badge className="rounded-full bg-[#e9f5ec] text-[#356447]" variant="secondary">
                                    {source.media_assets.length} visual
                                  </Badge>
                                ) : null}
                                <Badge className="rounded-full bg-[#f3eee4] text-[#5b554c]" variant="secondary">
                                  {source.kind}
                                </Badge>
                              </div>
                            </div>
                            <div className="mt-2 text-sm text-[#7a736a]">{source.url}</div>
                          </a>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-6">
                <div className="pointer-events-auto w-full max-w-xl rounded-[24px] border border-[#e6dfd2] bg-white shadow-[0_12px_30px_rgba(0,0,0,0.08)]">
                  <div className="m-2 overflow-hidden rounded-[22px] border border-[#e8e2d8] bg-white">
                    <Textarea
                      className="min-h-0 resize-none border-none bg-transparent px-4 py-3 text-base shadow-none focus-visible:ring-0"
                      onChange={(event) => setQuery(event.currentTarget.value)}
                      onInput={resizeComposer}
                      onKeyDown={(event) => {
                      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                        event.preventDefault();
                          if (canSubmit) {
                            void submitPrompt(currentComposerValue());
                          }
                      }
                    }}
                      placeholder="Ask a follow-up"
                      ref={composerRef}
                      rows={1}
                      style={{ maxHeight: MAX_COMPOSER_HEIGHT }}
                      value={query}
                    />
                    <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm text-[#6d665d]">
                      <div className="min-w-0">
                        {isBusy ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-[#7a736a]">Sending… this can take 15-30s</span>
                            <button
                              className="rounded-full px-3 py-1.5 text-xs font-medium text-[#6a6258] transition hover:bg-[#f3eee4] hover:text-[#29251f]"
                              onClick={resetBusyState}
                              type="button"
                            >
                              Reset
                            </button>
                          </div>
                        ) : error ? (
                          <span className="text-xs text-red-700">{error}</span>
                        ) : (
                          <span />
                        )}
                      </div>
                      <button
                        className={cn(
                          "rounded-full p-2.5 text-white transition",
                          canSubmit ? "bg-[#1d1b18] hover:bg-[#11100e]" : "bg-[#a29d95] opacity-70"
                        )}
                        aria-disabled={!canSubmit}
                        onClick={() => {
                          if (canSubmit) {
                            void submitPrompt(currentComposerValue());
                          }
                        }}
                        type="button"
                      >
                        {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function buildFollowUps(
  query: string,
  answer: string,
  sources: SourceReference[]
) {
  const sourceTitle = sources[0]?.title;
  const normalizedTopic = normalizeFollowUpTopic(sourceTitle ?? query);
  const candidates = [
    `What are the exact steps for ${normalizedTopic}?`,
    `What should I check before using ${normalizedTopic}?`,
    `What are common mistakes with ${normalizedTopic}?`,
    `How does ${normalizedTopic} connect to client workflows?`,
    `Show an example for ${normalizedTopic}.`
  ];

  const lowerAnswer = answer.toLowerCase();
  if (lowerAnswer.includes("invite")) {
    candidates.unshift("How do invite links affect this workflow?");
  }
  if (lowerAnswer.includes("client")) {
    candidates.unshift("What changes for adding multiple clients?");
  }

  return Array.from(new Set(candidates)).slice(0, 5);
}

function normalizeFollowUpTopic(value: string) {
  return value
    .replace(/[#*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[?.!]+$/, "")
    .toLowerCase();
}

function PendingAssistantCard() {
  return (
    <div className="message-enter flex w-full justify-start">
      <div className="thinking-text text-[15px] font-medium text-[#6c655c]">
        Thinking
        <span className="thinking-dot">.</span>
        <span className="thinking-dot">.</span>
        <span className="thinking-dot">.</span>
      </div>
    </div>
  );
}
