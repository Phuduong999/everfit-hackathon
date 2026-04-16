import { NextResponse } from "next/server";
import { capturePinchTabScreenshot, ensurePinchTabReady } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensurePinchTabReady();
    const screenshot = await capturePinchTabScreenshot();

    return new NextResponse(new Uint8Array(screenshot), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to capture PinchTab screenshot"
      },
      { status: 500 }
    );
  }
}
