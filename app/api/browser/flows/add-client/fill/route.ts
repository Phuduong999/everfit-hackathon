import { NextRequest, NextResponse } from "next/server";
import { fillAddClientDraft, type AddClientDraft } from "@/lib/server/browser-demo";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<AddClientDraft>;
  const draft: AddClientDraft = {
    firstName: body.firstName?.trim() ?? "",
    lastName: body.lastName?.trim() ?? "",
    email: body.email?.trim() ?? "",
    clientType:
      body.clientType === "in_person" || body.clientType === "hybrid" ? body.clientType : "online"
  };

  if (!draft.firstName || !draft.lastName || !draft.email) {
    return NextResponse.json(
      {
        ok: false,
        error: "First name, last name, and email are required."
      },
      { status: 400 }
    );
  }

  try {
    await fillAddClientDraft(draft);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unable to fill the Add Client form"
      },
      { status: 500 }
    );
  }
}
