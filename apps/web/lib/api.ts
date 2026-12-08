import "server-only";
import { auth } from "@clerk/nextjs/server";

/**
 * Server-side client for the Express API. Runs only in Server Components and Server Actions,
 * so the browser never talks to the API directly (no CORS, no token in client JS).
 */

const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: { path: (string | number)[]; message: string }[],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  // protect() redirects signed-out users to sign-in, so every data read enforces auth.
  const { getToken } = await auth.protect();
  const token = await getToken();
  if (!token) throw new ApiError(401, "unauthenticated", "Not signed in");

  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1${path}`, {
      method: init.method ?? "GET",
      headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(503, "api_unreachable", `Can't reach the API at ${API_URL}. Is it running?`);
  }

  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string; issues?: ApiError["issues"] } };
  if (!res.ok) {
    throw new ApiError(res.status, body.error?.code ?? "error", body.error?.message ?? `API error ${res.status}`, body.error?.issues);
  }
  return body as T;
}
