import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  createDemoSessionState,
  DEMO_SESSION_COOKIE,
  DEMO_SESSION_MAX_AGE,
  mergeDemoSessionState,
  parseDemoSessionCookie,
  type DemoFlowPlan
} from "@/lib/demo-session";

export const dynamic = "force-dynamic";

export async function GET() {
  const cookieStore = await cookies();
  const session = parseDemoSessionCookie(cookieStore.get(DEMO_SESSION_COOKIE)?.value);

  return NextResponse.json({
    ok: true,
    session: session ?? createDemoSessionState()
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    accountEmail?: string;
    accountLabel?: string;
    flowPlan?: DemoFlowPlan;
    helperExplanation?: string;
    lastAnswer?: string;
    lastQuestion?: string;
    workspaceUrl?: string;
  };

  const cookieStore = await cookies();
  const current = parseDemoSessionCookie(cookieStore.get(DEMO_SESSION_COOKIE)?.value);
  const nextSession = mergeDemoSessionState(current, body);

  const response = NextResponse.json({
    ok: true,
    session: nextSession
  });

  response.cookies.set(DEMO_SESSION_COOKIE, JSON.stringify(nextSession), {
    httpOnly: false,
    maxAge: DEMO_SESSION_MAX_AGE,
    path: "/",
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:"
  });

  return response;
}
