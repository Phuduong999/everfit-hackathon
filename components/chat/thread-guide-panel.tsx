"use client";

import { useMemo, useState } from "react";
import {
  CheckCheck,
  Clapperboard,
  List,
  Loader2,
  Sparkles
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StepPlayer } from "@/components/chat/step-player";
import { buildThreadGuide } from "@/lib/chat-guides";
import type { RecordedDemo } from "@/lib/demo-session";
import type { SourceReference } from "@/lib/types";

type ThreadGuidePanelProps = {
  question: string;
  sources: SourceReference[];
  initialRecording?: RecordedDemo;
  onRecordingChange?: (recording: RecordedDemo) => void;
};

type RecordingProgress = {
  label: string;
} | null;

export function ThreadGuidePanel({
  question,
  sources,
  initialRecording,
  onRecordingChange
}: ThreadGuidePanelProps) {
  const guide = useMemo(() => buildThreadGuide(question, sources), [question, sources]);
  const [panelMode, setPanelMode] = useState<"recommended" | "all" | null>(null);
  const [recording, setRecording] = useState<RecordedDemo | null>(initialRecording ?? null);
  const [recordingProgress, setRecordingProgress] = useState<RecordingProgress>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);

  if (!guide) {
    return null;
  }

  const recommendedMethod =
    guide.methods.find((method) => method.key === guide.recommendedMethodKey) ?? guide.methods[0];
  const isRecording = recordingProgress !== null;

  const runRecordedDemo = async () => {
    setRecordingProgress({ label: "Preparing browser session..." });
    setRecordingError(null);
    setRecording(null);

    try {
      const response = await fetch("/api/browser/flows/add-client/record", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft: guide.placeholderDraft })
      });

      const payload = (await response.json()) as {
        ok: boolean;
        recording?: RecordedDemo;
        error?: string;
      };

      if (!payload.ok || !payload.recording) {
        throw new Error(payload.error ?? "Unable to record the demo flow.");
      }

      setRecording(payload.recording);
      onRecordingChange?.(payload.recording);
    } catch (error) {
      setRecordingError(
        error instanceof Error ? error.message : "Unable to record the demo."
      );
    } finally {
      setRecordingProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Main panel */}
      <div className="space-y-4 rounded-[20px] border border-[#e6dfd2] bg-white p-5 shadow-sm">
        {/* Header */}
        <div>
          <div className="flex items-center gap-2">
            <Clapperboard className="size-4 text-[#8a8277]" />
            <p className="text-sm font-semibold text-[#2f2a24]">Interactive Demo</p>
          </div>
          <p className="mt-1 text-sm text-[#7a736a]">
            See how to {guide.title.toLowerCase().replace(" guide", "")}, step by step.
          </p>
        </div>

        {/* Primary CTA: Watch Demo */}
        {!recording ? (
          <button
            className="group flex w-full items-center gap-4 rounded-2xl border border-[#e6dfd2] bg-[#faf8f2] px-4 py-4 text-left transition hover:border-[#d8d1c4] hover:bg-[#f5f1e9] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isRecording}
            onClick={() => void runRecordedDemo()}
            type="button"
          >
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#25221d] text-white transition group-hover:bg-[#1d1b17]">
              {isRecording ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <Clapperboard className="size-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#2f2a24]">
                {isRecording ? "Recording demo..." : "Watch Step-by-Step Demo"}
              </p>
              <p className="mt-0.5 text-xs text-[#8a8277]">
                {isRecording
                  ? recordingProgress?.label ?? "Please wait..."
                  : `${guide.methods[0]?.steps.length ?? 8} steps \u00B7 ~15 seconds`}
              </p>
            </div>
          </button>
        ) : null}

        {/* Recording error */}
        {recordingError ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {recordingError}
          </div>
        ) : null}

        {/* Recording progress skeleton */}
        {isRecording ? (
          <div className="overflow-hidden rounded-[20px] border border-[#e6dfd2] bg-[#f5f2ec]">
            <div className="flex aspect-video items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="size-8 animate-spin text-[#8a8277]" />
                <p className="text-sm font-medium text-[#5b554c]">
                  {recordingProgress?.label}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {/* StepPlayer inline */}
        {recording && !isRecording ? (
          <StepPlayer recording={recording} />
        ) : null}

        {/* Secondary buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            className="h-9 rounded-full border border-[#e8e1d6] bg-[#f7f3eb] px-3 text-[#433e38] shadow-none hover:bg-[#f1ece2]"
            onClick={() => setPanelMode((current) => (current === "recommended" ? null : "recommended"))}
            size="sm"
            variant="ghost"
          >
            <Sparkles className="size-4" />
            Quick Summary
          </Button>
          <Button
            className="h-9 rounded-full border border-[#e8e1d6] bg-[#f7f3eb] px-3 text-[#433e38] shadow-none hover:bg-[#f1ece2]"
            onClick={() => setPanelMode((current) => (current === "all" ? null : "all"))}
            size="sm"
            variant="ghost"
          >
            <List className="size-4" />
            All Methods
          </Button>

          {/* Re-record if already has a recording */}
          {recording ? (
            <Button
              className="h-9 rounded-full border border-[#e8e1d6] bg-[#f7f3eb] px-3 text-[#433e38] shadow-none hover:bg-[#f1ece2]"
              disabled={isRecording}
              onClick={() => void runRecordedDemo()}
              size="sm"
              variant="ghost"
            >
              <Clapperboard className="size-4" />
              Re-record
            </Button>
          ) : null}
        </div>

        {/* Quick Summary (recommended method) */}
        {panelMode === "recommended" && recommendedMethod ? (
          <div className="space-y-3 border-t border-[#ece7dc] pt-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#2f2a24]">{recommendedMethod.title}</p>
                <p className="mt-1 text-sm text-[#625c54]">{recommendedMethod.summary}</p>
              </div>
              <Badge className="rounded-full bg-[#ece5d8] text-[#4b463f]" variant="secondary">
                {recommendedMethod.speedLabel}
              </Badge>
            </div>

            <div className="rounded-2xl border border-[#ece5d8] bg-[#faf8f2] px-4 py-3 text-sm text-[#5f584f]">
              {guide.recommendationReason}
            </div>

            <div className="space-y-2 text-sm text-[#5f584f]">
              {recommendedMethod.steps.map((step) => (
                <div className="flex items-start gap-2" key={step}>
                  <CheckCheck className="mt-0.5 size-4 shrink-0 text-[#6a6258]" />
                  <span>{step}</span>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-[#ece5d8] bg-[#faf8f2] px-4 py-3 text-sm text-[#5f584f]">
              Placeholder data: `{guide.placeholderDraft.firstName}` / `{guide.placeholderDraft.lastName}` / `{guide.placeholderDraft.email}`
            </div>

            <a
              className="inline-block text-sm font-medium text-[#2f2a24] underline underline-offset-2"
              href={guide.articleUrl}
              rel="noreferrer"
              target="_blank"
            >
              {guide.articleTitle}
            </a>
          </div>
        ) : null}

        {/* All Methods */}
        {panelMode === "all" ? (
          <div className="space-y-3 border-t border-[#ece7dc] pt-4">
            {guide.methods.map((method) => (
              <div className="rounded-2xl border border-[#ece5d8] bg-[#faf8f2] px-4 py-3" key={method.key}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#2f2a24]">{method.title}</p>
                    <p className="mt-1 text-sm text-[#625c54]">{method.summary}</p>
                  </div>
                  <Badge className="rounded-full bg-white text-[#4b463f]" variant="secondary">
                    {method.speedLabel}
                  </Badge>
                </div>
                <p className="mt-3 text-sm text-[#5f584f]">
                  <span className="font-medium text-[#2f2a24]">Phu hop:</span> {method.goodFor}
                </p>
                <p className="mt-1 text-sm text-[#5f584f]">
                  <span className="font-medium text-[#2f2a24]">Trade-off:</span> {method.tradeoff}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
