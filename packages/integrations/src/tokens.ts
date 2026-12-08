import { prisma, type Provider } from "@ap/db";
import { decryptSecret, encryptSecret } from "./crypto";

/** Thrown when the user must reconnect an integration. Not retryable. */
export class IntegrationAuthError extends Error {
  constructor(
    readonly provider: Provider,
    message: string,
  ) {
    super(message);
    this.name = "IntegrationAuthError";
  }
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

const REFRESH_SKEW_MS = 60_000;

async function refresh(provider: Provider, refreshToken: string): Promise<TokenResponse> {
  const { url, clientId, clientSecret } =
    provider === "GOOGLE_CALENDAR"
      ? {
          url: "https://oauth2.googleapis.com/token",
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        }
      : {
          // GitHub App user-to-server tokens expire after 8h and are refreshable.
          url: "https://github.com/login/oauth/access_token",
          clientId: process.env.GITHUB_APP_CLIENT_ID,
          clientSecret: process.env.GITHUB_APP_CLIENT_SECRET,
        };
  if (!clientId || !clientSecret) throw new Error(`OAuth client credentials missing for ${provider}`);

  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string };
  if (!res.ok || !body.access_token) {
    throw new IntegrationAuthError(provider, `Token refresh failed: ${body.error ?? res.status}`);
  }
  return body as TokenResponse;
}

/** Returns a valid access token, refreshing (and persisting) it if needed. */
export async function getAccessToken(userId: string, provider: Provider): Promise<string> {
  const integration = await prisma.integration.findUnique({ where: { userId_provider: { userId, provider } } });
  if (!integration || integration.status !== "ACTIVE" || !integration.accessTokenEnc) {
    throw new IntegrationAuthError(provider, `${provider} is not connected`);
  }

  const expiresSoon = integration.expiresAt && integration.expiresAt.getTime() - Date.now() < REFRESH_SKEW_MS;
  if (!expiresSoon) return decryptSecret(integration.accessTokenEnc);

  if (!integration.refreshTokenEnc) {
    await prisma.integration.update({ where: { id: integration.id }, data: { status: "NEEDS_REAUTH" } });
    throw new IntegrationAuthError(provider, `${provider} token expired and cannot be refreshed`);
  }

  try {
    const tokens = await refresh(provider, decryptSecret(integration.refreshTokenEnc));
    await prisma.integration.update({
      where: { id: integration.id },
      data: {
        accessTokenEnc: encryptSecret(tokens.access_token),
        // Google omits refresh_token on refresh; GitHub rotates it.
        ...(tokens.refresh_token ? { refreshTokenEnc: encryptSecret(tokens.refresh_token) } : {}),
        expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
      },
    });
    return tokens.access_token;
  } catch (err) {
    if (err instanceof IntegrationAuthError) {
      await prisma.integration.update({ where: { id: integration.id }, data: { status: "NEEDS_REAUTH" } });
    }
    throw err;
  }
}

export async function isConnected(userId: string, provider: Provider): Promise<boolean> {
  const i = await prisma.integration.findUnique({
    where: { userId_provider: { userId, provider } },
    select: { status: true },
  });
  return i?.status === "ACTIVE";
}
