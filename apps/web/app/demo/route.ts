import { auth } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

/**
 * Public: starts a demo session. Asks the API for a one-time Clerk sign-in ticket for the shared
 * demo account, then hands it to Clerk's <SignIn>, which signs in automatically via __clerk_ticket.
 */
export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (userId) return NextResponse.redirect(new URL("/", req.url)); // already signed in

  try {
    // The API rate-limits per visitor, but sees this server's IP; pass the visitor's along.
    const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const res = await fetch(`${API_URL}/demo/session`, {
      method: "POST",
      cache: "no-store",
      headers: clientIp ? { "x-demo-client-ip": clientIp } : undefined,
    });
    if (!res.ok) throw new Error(`demo session ${res.status}`);
    const { ticket } = (await res.json()) as { ticket: string };
    const url = new URL("/sign-in", req.url);
    url.searchParams.set("__clerk_ticket", ticket);
    return NextResponse.redirect(url);
  } catch {
    return NextResponse.redirect(new URL("/sign-in?demo=unavailable", req.url));
  }
}
