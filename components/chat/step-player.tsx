"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Images,
  Pause,
  Play,
  RotateCcw
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { RecordedDemo } from "@/lib/demo-session";

type StepPlayerProps = {
  recording: RecordedDemo;
};

type ViewMode = "video" | "steps";
const AUTOPLAY_INTERVAL_MS = 2500;

export function StepPlayer({ recording }: StepPlayerProps) {
  const { steps, recordingId, title, videoFilename } = recording;
  const hasVideo = Boolean(videoFilename);
  const [viewMode, setViewMode] = useState<ViewMode>(hasVideo ? "video" : "steps");

  return (
    <div className="overflow-hidden rounded-[24px] shadow-lg">
      {/* ── Showcase gradient background (OpenScreen-style) ── */}
      <div className="relative bg-gradient-to-br from-[#1a1625] via-[#2d1f42] to-[#1b2838] p-5 pb-0 sm:p-8 sm:pb-0">
        {/* Decorative blurred orbs */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-20 -left-20 size-72 rounded-full bg-purple-500/20 blur-[80px]" />
          <div className="absolute -right-16 top-10 size-60 rounded-full bg-blue-500/15 blur-[70px]" />
          <div className="absolute -bottom-10 left-1/3 size-52 rounded-full bg-pink-500/10 blur-[60px]" />
        </div>

        {/* Header row */}
        <div className="relative z-10 mb-4 flex items-center justify-between sm:mb-6">
          <div>
            <p className="text-base font-semibold text-white/90 sm:text-lg">{title}</p>
            <p className="mt-0.5 text-xs text-white/40">Product demo recording</p>
          </div>
          {hasVideo ? (
            <div className="flex rounded-full border border-white/10 bg-white/5 p-0.5 backdrop-blur">
              <button
                className={cn(
                  "flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition",
                  viewMode === "video"
                    ? "bg-white/15 text-white"
                    : "text-white/40 hover:text-white/70"
                )}
                onClick={() => setViewMode("video")}
                type="button"
              >
                <Film className="size-3" />
                Video
              </button>
              <button
                className={cn(
                  "flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition",
                  viewMode === "steps"
                    ? "bg-white/15 text-white"
                    : "text-white/40 hover:text-white/70"
                )}
                onClick={() => setViewMode("steps")}
                type="button"
              >
                <Images className="size-3" />
                Steps
              </button>
            </div>
          ) : (
            <Badge className="rounded-full border-white/10 bg-white/10 text-white/60" variant="secondary">
              {steps.length} steps
            </Badge>
          )}
        </div>

        {/* Video/Slideshow in a "device frame" */}
        <div className="relative z-10 overflow-hidden rounded-t-xl border border-b-0 border-white/10 bg-black/40 shadow-2xl shadow-black/30">
          {/* Fake browser bar */}
          <div className="flex items-center gap-2 border-b border-white/5 bg-white/5 px-4 py-2">
            <div className="flex gap-1.5">
              <div className="size-2.5 rounded-full bg-white/15" />
              <div className="size-2.5 rounded-full bg-white/15" />
              <div className="size-2.5 rounded-full bg-white/15" />
            </div>
            <div className="ml-3 flex-1 rounded-md bg-white/5 px-3 py-1">
              <span className="text-[10px] text-white/25">app.everfit.io</span>
            </div>
          </div>

          {viewMode === "video" && hasVideo ? (
            <VideoPlayer recordingId={recordingId} steps={steps} />
          ) : (
            <StepSlideshow recordingId={recordingId} steps={steps} />
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Video Player ─── */

function VideoPlayer({
  recordingId,
}: {
  recordingId: string;
  steps: RecordedDemo["steps"];
}) {
  const videoUrl = `/api/browser/recordings/${recordingId}/video`;

  return (
    <video
      src={videoUrl}
      className="w-full"
      controls
      playsInline
      preload="auto"
    />
  );
}

/* ─── Step Slideshow (fallback) ─── */

function StepSlideshow({
  recordingId,
  steps
}: {
  recordingId: string;
  steps: RecordedDemo["steps"];
}) {
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const totalSteps = steps.length;
  const step = steps[currentStep];

  const stepUrl = (index: number) =>
    `/api/browser/recordings/${recordingId}/${index}`;

  useEffect(() => {
    let loaded = 0;
    for (let i = 0; i < totalSteps; i++) {
      const img = new Image();
      img.src = stepUrl(i);
      img.onload = img.onerror = () => {
        loaded++;
        if (loaded >= totalSteps) setImagesLoaded(true);
      };
    }
  }, [recordingId, totalSteps]);

  const goTo = useCallback((index: number) => {
    setCurrentStep(Math.max(0, Math.min(index, totalSteps - 1)));
  }, [totalSteps]);

  const next = useCallback(() => {
    setCurrentStep((current) => {
      if (current >= totalSteps - 1) {
        setIsPlaying(false);
        return current;
      }
      return current + 1;
    });
  }, [totalSteps]);

  const prev = useCallback(() => {
    setCurrentStep((current) => Math.max(0, current - 1));
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((current) => {
      if (!current && currentStep >= totalSteps - 1) {
        setCurrentStep(0);
        return true;
      }
      return !current;
    });
  }, [currentStep, totalSteps]);

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (isPlaying && imagesLoaded) {
      intervalRef.current = setInterval(next, AUTOPLAY_INTERVAL_MS);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isPlaying, imagesLoaded, next]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
      if (!containerRef.current?.contains(target) && target !== document.body) return;
      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault(); prev(); setIsPlaying(false); break;
        case "ArrowRight":
          event.preventDefault(); next(); setIsPlaying(false); break;
        case " ":
          event.preventDefault(); togglePlay(); break;
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [next, prev, togglePlay]);

  if (!step) return null;

  return (
    <div ref={containerRef} tabIndex={0} className="outline-none">
      {/* Screenshot area */}
      <div className="relative aspect-video overflow-hidden bg-black/20">
        {!imagesLoaded ? (
          <div className="flex h-full items-center justify-center">
            <div className="flex items-center gap-2 text-sm text-white/40">
              <div className="size-4 animate-spin rounded-full border-2 border-white/10 border-t-white/40" />
              Loading...
            </div>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.img
              key={currentStep}
              src={stepUrl(currentStep)}
              alt={step.title}
              className="h-full w-full object-contain"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
            />
          </AnimatePresence>
        )}
      </div>

      {/* Bottom controls bar */}
      <div className="flex items-center gap-3 bg-black/30 px-4 py-2.5">
        {/* Play/Pause */}
        <button
          className="flex size-7 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
          onClick={togglePlay}
          type="button"
        >
          {currentStep >= totalSteps - 1 && !isPlaying ? (
            <RotateCcw className="size-3.5" />
          ) : isPlaying ? (
            <Pause className="size-3.5" />
          ) : (
            <Play className="ml-0.5 size-3.5" />
          )}
        </button>

        {/* Prev */}
        <button
          className="flex size-7 items-center justify-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
          disabled={currentStep <= 0}
          onClick={() => { prev(); setIsPlaying(false); }}
          type="button"
        >
          <ChevronLeft className="size-3.5" />
        </button>

        {/* Segmented progress */}
        <div className="flex flex-1 gap-0.5">
          {steps.map((_, index) => (
            <button
              key={index}
              className="relative h-1 flex-1 overflow-hidden rounded-full bg-white/10"
              onClick={() => { goTo(index); setIsPlaying(false); }}
              type="button"
            >
              <motion.div
                className="absolute inset-y-0 left-0 rounded-full bg-white/70"
                initial={false}
                animate={{ width: index <= currentStep ? "100%" : "0%" }}
                transition={{ duration: 0.3, ease: "easeOut" }}
              />
            </button>
          ))}
        </div>

        {/* Next */}
        <button
          className="flex size-7 items-center justify-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
          disabled={currentStep >= totalSteps - 1}
          onClick={() => { next(); setIsPlaying(false); }}
          type="button"
        >
          <ChevronRight className="size-3.5" />
        </button>

        {/* Step counter */}
        <span className="text-[10px] font-medium text-white/30">
          {currentStep + 1}/{totalSteps}
        </span>
      </div>
    </div>
  );
}
