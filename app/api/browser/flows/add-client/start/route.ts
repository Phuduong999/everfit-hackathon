import { NextResponse } from "next/server";
import { startAddClientFlow } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    await startAddClientFlow();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to start the Add Client flow"
      },
      { status: 500 }
    );
  }
}
