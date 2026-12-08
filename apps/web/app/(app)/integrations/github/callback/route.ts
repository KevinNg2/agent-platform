import { NextResponse, type NextRequest } from "next/server";
import { ApiError, api } from "@/lib/api";

/**
 * Production OAuth callback. GitHub redirects here; we forward {code, state} to the API with the
 * signed-in user's session, and the API checks the state belongs to that user (login-CSRF safe).
 * To use it, add http://localhost:3000/integrations/github/callback (or your deployed URL) as the
 * FIRST callback URL in the GitHub App and set GITHUB_OAUTH_REDIRECT_URI to match.
 */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const back = (q: string) => NextResponse.redirect(new URL(`/integrations?${q}`, req.url));
  if (!code || !state) return back("github=error&reason=missing_code");

  try {
    const { installUrl } = await api<{ installUrl: string | null }>("/integrations/github/callback", {
      method: "POST",
      body: { code, state },
    });
    // Authorized but not installed on any repos yet: continue straight to the install page.
    return installUrl ? NextResponse.redirect(installUrl) : back("github=connected");
  } catch (err) {
    return back(`github=error&reason=${encodeURIComponent(err instanceof ApiError ? err.code : "unexpected")}`);
  }
}
