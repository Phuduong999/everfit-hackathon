import { NextRequest, NextResponse } from "next/server";
import { ensurePinchTabReady, DEFAULT_WORKSPACE_URL } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    url?: string;
  };

  try {
    await ensurePinchTabReady(body.url?.trim() || DEFAULT_WORKSPACE_URL);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to prepare PinchTab"
      },
      { status: 500 }
    );
  }
}
