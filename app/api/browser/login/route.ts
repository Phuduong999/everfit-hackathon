import { NextRequest, NextResponse } from "next/server";
import { loginEverfitWithBrowserTools, DEFAULT_WORKSPACE_URL } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    email?: string;
    password?: string;
    url?: string;
  };

  try {
    const result = await loginEverfitWithBrowserTools(
      body.email ?? "",
      body.password ?? "",
      body.url?.trim() || DEFAULT_WORKSPACE_URL
    );

    return NextResponse.json({
      ok: true,
      result
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to log in with browser tools"
      },
      { status: 500 }
    );
  }
}
