import { everfitApiBaseUrl, requestTimeoutMs } from "./config";

export async function postEverfitJson<TPayload extends object, TResult>(
  path: string,
  payload: TPayload,
): Promise<TResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  try {
    const response = await fetch(`${everfitApiBaseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = (await response.json()) as TResult & { error?: string };
    if (!response.ok) {
      throw new Error(body.error ?? `Everfit API request failed with ${response.status}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}
