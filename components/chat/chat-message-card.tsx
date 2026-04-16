"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownRight, ExternalLink, FileText, Search } from "lucide-react";
import type { RecordedDemo } from "@/lib/demo-session";
import type { BillingEvidencePayload, CodexThreadPayload, ContextBuilderPayload, EvidenceGatePayload, SourceReference } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { ThreadGuidePanel } from "@/components/chat/thread-guide-panel";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type ChatMessageCardProps = {
  content: string;
  demoQuestion?: string;
  demoSources?: SourceReference[];
  demoRecording?: RecordedDemo | null;
  codexThread?: CodexThreadPayload | null;
  contextBuilder?: ContextBuilderPayload;
  evidenceGate?: EvidenceGatePayload | null;
  billingEvidence?: BillingEvidencePayload | null;
  id: string;
  followUps?: string[];
  onDemoRecordingChange?: (messageId: string, recording: RecordedDemo) => void;
  onFollowUpClick?: (prompt: string) => void;
  onStreamComplete?: (messageId: string) => void;
  role: "assistant" | "user";
  showVisualGuides?: boolean;
  sources?: SourceReference[];
  streaming?: boolean;
};

type DrawerView = "retrieval" | "sources" | null;

export function ChatMessageCard({
  content,
  demoQuestion,
  demoSources = [],
  demoRecording,
  codexThread,
  contextBuilder,
  evidenceGate,
  billingEvidence,
  followUps = [],
  id,
  onDemoRecordingChange,
  onFollowUpClick,
  onStreamComplete,
  role,
  showVisualGuides = false,
  sources = [],
  streaming = false
}: ChatMessageCardProps) {
  const isAssistant = role === "assistant";
  const [drawerView, setDrawerView] = useState<DrawerView>(null);
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null);
  const [visibleContent, setVisibleContent] = useState(streaming ? "" : content);
  const articleRef = useRef<HTMLDivElement | null>(null);

  const characters = useMemo(() => Array.from(content), [content]);
  const visualGuideAssets = useMemo(
    () =>
      sources.flatMap((source) =>
        (source.media_assets ?? []).map((asset) => ({
          ...asset,
          sourceTitle: source.title,
          sourceUrl: source.url,
        }))
      ),
    [sources]
  );

  useEffect(() => {
    if (!streaming) {
      setVisibleContent(content);
      return;
    }

    setVisibleContent("");
    let index = 0;

    const interval = window.setInterval(() => {
      const nextStep = /[\.,!?;:\n]/.test(characters[index] ?? "") ? 1 : 2;
      index += nextStep;
      const nextContent = characters.slice(0, index).join("");
      setVisibleContent(nextContent);

      if (index >= characters.length) {
        window.clearInterval(interval);
        onStreamComplete?.(id);
      }
    }, 16);

    return () => {
      window.clearInterval(interval);
    };
  }, [characters, content, id, onStreamComplete, streaming]);

  useEffect(() => {
    if (!highlightedSourceId) {
      return;
    }

    const target = articleRef.current?.querySelector<HTMLButtonElement>(
      `[data-source-id="${highlightedSourceId}"]`
    );

    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightedSourceId]);

  const handleCitationOpen = (sourceId: string) => {
    setHighlightedSourceId(sourceId);
    setDrawerView("sources");
  };

  return (
    <>
      <div className={cn("message-enter flex w-full", isAssistant ? "justify-start" : "justify-end")}>
        {isAssistant ? (
          <div className="w-full max-w-[760px] space-y-7 text-[#2b2721]">
            <article className="space-y-7" ref={articleRef}>
              <MarkdownContent
                content={visibleContent}
                highlightedSourceId={highlightedSourceId}
                onCitationClick={handleCitationOpen}
                sources={sources}
              />
              {streaming ? <span className="inline-block size-2 animate-pulse rounded-full bg-[#575149] align-middle" /> : null}
            </article>

            {showVisualGuides && !streaming && visualGuideAssets.length > 0 ? (
              <div className="space-y-4 rounded-[24px] border border-[#ece5d8] bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#312d28]">Visual Guide</p>
                    <p className="mt-1 text-xs text-[#7a736a]">
                      Screenshots and media pulled from source articles.
                    </p>
                  </div>
                  <Badge variant="secondary">{visualGuideAssets.length}</Badge>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {visualGuideAssets.slice(0, 8).map((asset, index) => (
                    <div
                      className="overflow-hidden rounded-2xl border border-[#ece5d8] bg-[#faf8f2]"
                      key={`${asset.url}-${index}`}
                    >
                      {asset.kind === "image" ? (
                        <a href={asset.url} rel="noreferrer" target="_blank">
                          <img
                            alt={asset.alt ?? asset.heading ?? `${asset.sourceTitle} visual ${index + 1}`}
                            className="max-h-72 w-full object-contain"
                            loading="lazy"
                            src={asset.url}
                          />
                        </a>
                      ) : (
                        <a
                          className="flex items-center justify-between gap-3 px-3 py-3 text-sm text-[#625c54] hover:text-[#2f2a24]"
                          href={asset.url}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <span>{asset.kind === "video" ? "Open video" : "Open media"}</span>
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      <div className="space-y-1 px-3 py-2">
                        <p className="text-xs font-medium text-[#4b463f]">
                          {asset.heading ?? asset.caption ?? asset.sourceTitle}
                        </p>
                        <a
                          className="text-xs text-[#8a8277] underline-offset-2 hover:underline"
                          href={asset.sourceUrl}
                          rel="noreferrer"
                          target="_blank"
                        >
                          {asset.sourceTitle}
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {contextBuilder || evidenceGate || billingEvidence || codexThread || sources.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {contextBuilder ? (
                  <Button
                    className="h-9 rounded-full border border-[#e8e1d6] bg-[#f7f3eb] px-3 text-[#433e38] shadow-none hover:bg-[#f1ece2]"
                    onClick={() => setDrawerView("retrieval")}
                    size="sm"
                    variant="ghost"
                  >
                    <Search className="size-4" />
                    Retrieval
                  </Button>
                ) : null}
                {sources.length > 0 ? (
                  <Button
                    className="h-9 rounded-full border border-[#e8e1d6] bg-[#f7f3eb] px-3 text-[#433e38] shadow-none hover:bg-[#f1ece2]"
                    onClick={() => setDrawerView("sources")}
                    size="sm"
                    variant="ghost"
                  >
                    <FileText className="size-4 text-violet-500" />
                    Sources
                  </Button>
                ) : null}
              </div>
            ) : null}

            {!streaming && demoQuestion ? (
              <ThreadGuidePanel
                initialRecording={demoRecording ?? undefined}
                onRecordingChange={(recording) => onDemoRecordingChange?.(id, recording)}
                question={demoQuestion}
                sources={demoSources.length > 0 ? demoSources : sources}
              />
            ) : null}

            {!streaming && followUps.length > 0 ? (
              <div className="pt-3">
                <h2 className="text-[28px] font-semibold tracking-normal text-[#2b2721]">
                  Follow-ups
                </h2>
                <div className="mt-5 divide-y divide-[#ece7dc] border-y border-[#ece7dc]">
                  {followUps.map((followUp) => (
                    <button
                      className="flex w-full items-center gap-4 py-4 text-left text-[20px] font-medium leading-snug text-[#2f2b25] transition hover:text-[#15130f]"
                      key={followUp}
                      onClick={() => onFollowUpClick?.(followUp)}
                      type="button"
                    >
                      <CornerDownRight className="size-4 shrink-0 text-[#7b746b]" />
                      <span>{followUp}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="max-w-md rounded-full bg-[#f3eee4] px-5 py-3.5 text-[15px] font-medium text-[#35302a] shadow-sm">
            <div className="flex items-center gap-2">
              <span className="truncate">{content}</span>
            </div>
          </div>
        )}
      </div>

      <Sheet
        onOpenChange={(open) => {
          if (!open) {
            setDrawerView(null);
            setHighlightedSourceId(null);
          }
        }}
        open={drawerView !== null}
      >
        <SheetContent className="w-full border-[#ece7dc] bg-[#fcfbf7] p-0 sm:max-w-lg" side="right">
          {drawerView === "retrieval" && (contextBuilder || evidenceGate || billingEvidence || codexThread) ? (
            <>
              <SheetHeader className="border-b border-[#ece7dc] px-6 py-5 text-left">
                <SheetTitle>Retrieval query</SheetTitle>
                <SheetDescription>
                  Query and carry-over context used for this answer.
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-4 px-6 py-5 text-sm text-[#3d3933]">
                {contextBuilder ? (
                  <div className="rounded-2xl border border-[#ece5d8] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">Standalone query</p>
                      <Badge variant={contextBuilder.used_memory ? "secondary" : "outline"}>
                        {contextBuilder.used_memory ? "session context" : "direct"}
                      </Badge>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap leading-6">
                      {contextBuilder.standalone_query}
                    </p>
                  </div>
                ) : null}

                {contextBuilder?.retrieval_planner ? (
                  <div className="rounded-2xl border border-[#ece5d8] bg-white p-4">
                    <p className="font-medium">Planner</p>
                    <div className="mt-3 space-y-2 text-[#777066]">
                      <p>Topic: {contextBuilder.retrieval_planner.resolved_topic || "Not resolved"}</p>
                      <p>Confidence: {contextBuilder.retrieval_planner.confidence || "unknown"}</p>
                      <p>Source: {contextBuilder.retrieval_planner.source}</p>
                      <p>Topic switch: {contextBuilder.retrieval_planner.is_topic_switch ? "yes" : "no"}</p>
                      <p>Uses previous topic: {contextBuilder.retrieval_planner.refers_to_previous_topic ? "yes" : "no"}</p>
                      {contextBuilder.retrieval_planner.user_intent ? (
                        <p>User intent: {contextBuilder.retrieval_planner.user_intent}</p>
                      ) : null}
                      {contextBuilder.retrieval_planner.retrieval_facets?.length ? (
                        <div className="space-y-1">
                          <p>Facets:</p>
                          {contextBuilder.retrieval_planner.retrieval_facets.map((facet) => (
                            <p key={facet}>- {facet}</p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {evidenceGate ? (
                  <div className="rounded-2xl border border-[#ece5d8] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">Evidence gate</p>
                      <Badge variant={evidenceGate.status === "sufficient" ? "secondary" : "outline"}>
                        {evidenceGate.status}
                      </Badge>
                    </div>
                    <p className="mt-2 leading-6 text-[#777066]">{evidenceGate.reason}</p>
                    <p className="mt-2 text-xs text-[#8a8277]">
                      {evidenceGate.seed_node_count} seed nodes, {evidenceGate.source_count} sources
                    </p>
                  </div>
                ) : null}

                {billingEvidence ? (
                  <div className="rounded-2xl border border-[#ece5d8] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">Billing evidence</p>
                      <Badge variant={billingEvidence.status === "sufficient" ? "secondary" : "outline"}>
                        {billingEvidence.status}
                      </Badge>
                    </div>
                    <p className="mt-2 leading-6 text-[#777066]">{billingEvidence.reason}</p>
                    <p className="mt-2 text-xs text-[#8a8277]">
                      {billingEvidence.claims.length} claim(s), {billingEvidence.billing_sources.length} billing source(s)
                      {billingEvidence.review_required ? " · review required" : ""}
                    </p>
                    {billingEvidence.billing_sources.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {billingEvidence.billing_sources.slice(0, 4).map((source) => (
                          <a
                            className="block truncate text-xs text-[#625c54] underline-offset-2 hover:underline"
                            href={String(source.metadata.url ?? "#")}
                            key={source.id}
                            rel="noreferrer"
                            target="_blank"
                          >
                            {source.label}
                          </a>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {codexThread ? (
                  <div className="rounded-2xl border border-[#ece5d8] bg-white p-4">
                    <p className="font-medium">Codex thread</p>
                    <div className="mt-3 space-y-2 text-[#777066]">
                      <p>ID: {codexThread.thread_id ?? "unknown"}</p>
                      <p>Messages: {codexThread.message_count ?? "unknown"}</p>
                      {codexThread.summary ? <p>Summary: {codexThread.summary}</p> : null}
                    </div>
                  </div>
                ) : null}

                {contextBuilder?.conversation_summary ? (
                  <div className="rounded-2xl border border-[#ece5d8] bg-white p-4">
                    <p className="font-medium">Conversation summary</p>
                    <p className="mt-2 whitespace-pre-wrap text-[#777066] leading-6">
                      {contextBuilder.conversation_summary}
                    </p>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {drawerView === "sources" ? (
            <>
              <SheetHeader className="border-b border-[#ece7dc] px-6 py-5 text-left">
                <SheetTitle>Sources</SheetTitle>
                <SheetDescription>
                  References used to ground this answer.
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-3 px-6 py-5 text-sm">
                {sources.map((source) => (
                  <div
                    className={cn(
                      "rounded-2xl border border-[#ece5d8] bg-white p-4",
                      highlightedSourceId === source.source_id && "ring-2 ring-[#d9ccb6]"
                    )}
                    key={source.source_id}
                  >
                    <button
                      className="block w-full text-left"
                      onClick={() => setHighlightedSourceId(source.source_id)}
                      type="button"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="secondary">{source.source_id}</Badge>
                        <Badge variant="outline">{source.kind}</Badge>
                      </div>
                      <p className="mt-3 font-medium leading-6 text-[#312d28]">{source.title}</p>
                    </button>
                    <a
                      className="mt-3 inline-flex items-center gap-1 text-[#777066] hover:text-[#514c45]"
                      href={source.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Open source
                      <ExternalLink className="size-3.5" />
                    </a>
                    {source.media_assets?.length ? (
                      <div className="mt-4 space-y-3">
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#8a8277]">
                          Visual guide
                        </p>
                        <div className="grid gap-3">
                          {source.media_assets.slice(0, 6).map((asset, index) => (
                            <div
                              className="overflow-hidden rounded-xl border border-[#ece5d8] bg-[#faf8f2]"
                              key={`${asset.url}-${index}`}
                            >
                              {asset.kind === "image" ? (
                                <a href={asset.url} rel="noreferrer" target="_blank">
                                  <img
                                    alt={asset.alt ?? asset.heading ?? `${source.title} visual ${index + 1}`}
                                    className="max-h-72 w-full object-contain"
                                    loading="lazy"
                                    src={asset.url}
                                  />
                                </a>
                              ) : (
                                <a
                                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-[#625c54] hover:text-[#2f2a24]"
                                  href={asset.url}
                                  rel="noreferrer"
                                  target="_blank"
                                >
                                  <span>{asset.kind === "video" ? "Open video" : "Open media"}</span>
                                  <ExternalLink className="size-3.5" />
                                </a>
                              )}
                              {asset.heading || asset.caption ? (
                                <p className="px-3 py-2 text-xs leading-5 text-[#6f685f]">
                                  {asset.caption ?? asset.heading}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
