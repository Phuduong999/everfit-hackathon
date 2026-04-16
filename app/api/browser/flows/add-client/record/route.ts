import { NextResponse } from "next/server";
import {
  runRecordedAddClientFlow,
  runRecordedAddMultipleFlow
} from "@/lib/server/recorded-flow";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type RecordRequestBody = {
  flow?: "add-single" | "add-multiple";
  draft?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    clientType?: "online" | "in_person" | "hybrid";
  };
  clients?: Array<{
    firstName?: string;
    lastName?: string;
    email?: string;
  }>;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as RecordRequestBody;
    const flowType = body.flow ?? "add-single";

    if (flowType === "add-multiple") {
      const clients = (body.clients ?? []).map((c) => ({
        firstName: c.firstName ?? "Client",
        lastName: c.lastName ?? "Demo",
        email: c.email ?? "demo@example.com"
      }));

      const recording = await runRecordedAddMultipleFlow(
        clients.length > 0 ? clients : undefined
      );

      return NextResponse.json({ ok: true, recording });
    }

    const draft = {
      firstName: body.draft?.firstName ?? "First Name",
      lastName: body.draft?.lastName ?? "Last Name",
      email: body.draft?.email ?? "client@email.com",
      clientType: body.draft?.clientType ?? ("online" as const)
    };

    const recording = await runRecordedAddClientFlow(draft);

    return NextResponse.json({ ok: true, recording });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to record the flow"
      },
      { status: 500 }
    );
  }
}
