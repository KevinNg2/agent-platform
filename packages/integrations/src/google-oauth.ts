import { prisma, type Prisma } from "@ap/db";
import { decryptSecret, encryptSecret } from "./crypto";

/**
 * Google OAuth (web server flow) for Google Calendar.
 * access_type=offline + prompt=consent so Google always returns a refresh token; access tokens
 * last ~1h and are refreshed in tokens.ts. One scope: read/write events (no calendar settings,
 * no sharing). Google's granular consent lets users untick it, so the callback checks it was granted.
 */

export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const SCOPES = ["openid", "email", GOOGLE_CALENDAR_SCOPE];

export class GoogleOAuthError extends Error {
  constructor(
    message: string,
    readonly code = "google_oauth_failed",
  ) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

function appConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_OAUTH_REDIRECT_URI ??
    `${process.env.WEB_APP_URL ?? "http://localhost:3000"}/integrations/google/callback`;
  if (!clientId || !clientSecret) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set");
  return { clientId, clientSecret, redirectUri };
}

/** Step 1: where to send the user. */
export function googleAuthorizeUrl(state: string): string {
  const { clientId, redirectUri } = appConfig();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  return url.toString();
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function exchangeCode(code: string) {
  const { clientId, clientSecret, redirectUri } = appConfig();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !body.access_token) {
    throw new GoogleOAuthError(`Code exchange failed: ${body.error_description ?? body.error ?? res.status}`);
  }
  return body as TokenResponse & { access_token: string };
}

export interface GoogleConnection {
  email: string;
}

/** Step 2: exchange the callback code, check the calendar scope, and store encrypted tokens. */
export async function connectGoogle(userId: string, code: string): Promise<GoogleConnection> {
  const tokens = await exchangeCode(code);
  const granted = (tokens.scope ?? "").split(" ");
  if (!granted.includes(GOOGLE_CALENDAR_SCOPE)) {
    // Granular consent: the user unticked calendar access. Don't keep a useless grant around.
    await revoke(tokens.access_token);
    throw new GoogleOAuthError("Calendar access wasn't granted. Connect again and allow calendar access.", "scope_missing");
  }
  if (!tokens.refresh_token) {
    throw new GoogleOAuthError("Google didn't return a refresh token. Remove the app's access in your Google account and connect again.");
  }

  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  if (!res.ok) throw new GoogleOAuthError(`Google userinfo failed: ${res.status}`);
  const info = (await res.json()) as { sub: string; email?: string };

  const metadata: Prisma.InputJsonValue = { email: info.email ?? null, googleUserId: info.sub };
  const data = {
    status: "ACTIVE" as const,
    externalId: info.sub,
    accessTokenEnc: encryptSecret(tokens.access_token),
    refreshTokenEnc: encryptSecret(tokens.refresh_token),
    expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
    scopes: granted,
    metadata,
  };
  await prisma.$transaction([
    prisma.integration.upsert({
      where: { userId_provider: { userId, provider: "GOOGLE_CALENDAR" } },
      update: data,
      create: { userId, provider: "GOOGLE_CALENDAR", ...data },
    }),
    prisma.auditLog.create({
      data: { userId, actor: "user", action: "integration.connected", targetType: "GOOGLE_CALENDAR", metadata },
    }),
  ]);
  return { email: info.email ?? "Google account" };
}

/** Best effort: revoking a refresh token also revokes its access tokens. */
async function revoke(token: string) {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  }).catch(() => undefined);
}

/** Revokes the grant on Google (best effort) and wipes local tokens. */
export async function disconnectGoogle(userId: string): Promise<void> {
  const integration = await prisma.integration.findUnique({
    where: { userId_provider: { userId, provider: "GOOGLE_CALENDAR" } },
  });
  if (!integration) return;

  const token = integration.refreshTokenEnc ?? integration.accessTokenEnc;
  if (token) await revoke(decryptSecret(token));

  await prisma.$transaction([
    prisma.integration.update({
      where: { id: integration.id },
      data: { status: "REVOKED", accessTokenEnc: null, refreshTokenEnc: null, expiresAt: null },
    }),
    prisma.auditLog.create({
      data: { userId, actor: "user", action: "integration.disconnected", targetType: "GOOGLE_CALENDAR" },
    }),
  ]);
}
