import { NextResponse, type NextRequest } from "next/server";
import { ApiError, api } from "@/lib/api";

/**
 * Google OAuth callback. Google redirects here; we forward {code, state} to the API with the
 * signed-in user's session, and the API checks the state belongs to that user (login-CSRF safe).
 * This URL must be listed under "Authorized redirect URIs" on the Google OAuth client.
 */
export async function GET(req: NextRequest) {
  const back = (q: string) => NextResponse.redirect(new URL(`/integrations?${q}`, req.url));
  // The user cancelled on Google's consent screen.
  if (req.nextUrl.searchParams.get("error")) return back("google=cancelled");

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state) return back("google=error&reason=missing_code");

  try {
    await api("/integrations/google/callback", { method: "POST", body: { code, state } });
    return back("google=connected");
  } catch (err) {
    return back(`google=error&reason=${encodeURIComponent(err instanceof ApiError ? err.code : "unexpected")}`);
  }
}
