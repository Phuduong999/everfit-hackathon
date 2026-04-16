import { NextResponse } from "next/server";
import { capturePlaywrightScreenshot } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const screenshot = await capturePlaywrightScreenshot();
    return new NextResponse(new Uint8Array(screenshot), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to capture Playwright screenshot"
      },
      { status: 500 }
    );
  }
}
