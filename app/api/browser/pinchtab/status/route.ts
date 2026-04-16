import { NextResponse } from "next/server";
import { getBrowserStatus } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getBrowserStatus();
    return NextResponse.json({ ok: true, status });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to read browser status"
      },
      { status: 500 }
    );
  }
}
