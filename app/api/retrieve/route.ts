import { NextRequest, NextResponse } from "next/server";


export const dynamic = "force-dynamic";

const backendBaseUrl =
  process.env.SWARM_API_BASE_URL ?? "http://127.0.0.1:8051";

export async function GET(request: NextRequest) {
  const queryString = request.nextUrl.searchParams.toString();

  try {
    const response = await fetch(
      `${backendBaseUrl}/v1/retrieve${queryString ? `?${queryString}` : ""}`,
      {
        cache: "no-store"
      }
    );
    const payload = await response.json();

    return NextResponse.json(payload, {
      status: response.status
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to reach the local Python API"
      },
      {
        status: 503
      }
    );
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json();

  try {
    const response = await fetch(`${backendBaseUrl}/v1/retrieve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      cache: "no-store"
    });
    const payload = await response.json();

    return NextResponse.json(payload, {
      status: response.status
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to reach the local Python API"
      },
      {
        status: 503
      }
    );
  }
}
