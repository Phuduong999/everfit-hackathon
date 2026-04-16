import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getRecordingsDir } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

type RouteParams = {
  params: Promise<{
    recordingId: string;
  }>;
};

const MIME_TYPES: Record<string, string> = {
  ".webm": "video/webm",
  ".mp4": "video/mp4"
};

function findVideoFile(recordingDir: string): { filePath: string; mimeType: string } | null {
  if (!existsSync(recordingDir)) return null;

  const files = readdirSync(recordingDir);
  // Prefer webm (native Playwright), fallback to mp4
  for (const ext of [".webm", ".mp4"]) {
    const file = files.find(f => f.endsWith(ext));
    if (file) {
      return {
        filePath: path.join(recordingDir, file),
        mimeType: MIME_TYPES[ext]!
      };
    }
  }
  return null;
}

export async function GET(request: Request, { params }: RouteParams) {
  const { recordingId } = await params;

  if (!/^rec-\d+$/.test(recordingId)) {
    return NextResponse.json({ ok: false, error: "Invalid recording ID" }, { status: 400 });
  }

  const recordingDir = path.join(getRecordingsDir(), recordingId);
  const video = findVideoFile(recordingDir);

  if (!video) {
    return NextResponse.json({ ok: false, error: "Video not found" }, { status: 404 });
  }

  const stat = statSync(video.filePath);
  const range = request.headers.get("range");

  // Support range requests for video seeking
  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0]!, 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunkSize = end - start + 1;
    const buffer = Buffer.alloc(chunkSize);
    const fd = openSync(video.filePath, "r");
    readSync(fd, buffer, 0, chunkSize, start);
    closeSync(fd);

    return new NextResponse(buffer, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkSize),
        "Content-Type": video.mimeType,
        "Cache-Control": "public, max-age=3600, immutable"
      }
    });
  }

  const buffer = readFileSync(video.filePath);

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": video.mimeType,
      "Content-Length": String(stat.size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=3600, immutable"
    }
  });
}
