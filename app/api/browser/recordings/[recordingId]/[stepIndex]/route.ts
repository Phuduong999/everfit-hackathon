import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getRecordingsDir } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

type RouteParams = {
  params: Promise<{
    recordingId: string;
    stepIndex: string;
  }>;
};

export async function GET(_request: Request, { params }: RouteParams) {
  const { recordingId, stepIndex } = await params;

  if (!/^rec-\d+$/.test(recordingId) || !/^\d+$/.test(stepIndex)) {
    return NextResponse.json({ ok: false, error: "Invalid parameters" }, { status: 400 });
  }

  const screenshotPath = path.join(
    getRecordingsDir(),
    recordingId,
    `step-${stepIndex}.png`
  );

  if (!existsSync(screenshotPath)) {
    return NextResponse.json({ ok: false, error: "Screenshot not found" }, { status: 404 });
  }

  const buffer = readFileSync(screenshotPath);

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=3600, immutable"
    }
  });
}
