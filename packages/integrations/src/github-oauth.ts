import { prisma, type Prisma } from "@ap/db";
import { encryptSecret, decryptSecret } from "./crypto";

/**
 * GitHub App user authorization ("user-to-server" tokens).
 * Tokens expire after 8h and come with a refresh token; refresh is handled in tokens.ts.
 * Repo access is controlled by which repos the user installs the App on, not by scopes.
 */

const API = "https://api.github.com";

export class GitHubOAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubOAuthError";
  }
}

function appConfig() {
  const clientId = process.env.GITHUB_APP_CLIENT_ID;
  const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET;
  const slug = process.env.GITHUB_APP_SLUG;
  const redirectUri = process.env.GITHUB_OAUTH_REDIRECT_URI ?? "http://localhost:4000/integrations/github/callback";
  if (!clientId || !clientSecret || !slug) {
    throw new Error("GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET and GITHUB_APP_SLUG must be set");
  }
  return { clientId, clientSecret, slug, redirectUri };
}

/** Step 1: where to send the user. */
export function githubAuthorizeUrl(state: string): string {
  const { clientId, redirectUri } = appConfig();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state }).toString();
  return url.toString();
}

/** If the user authorized but hasn't installed the App on any repos yet, send them here. */
export function githubInstallUrl(state: string): string {
  const { slug } = appConfig();
  return `https://github.com/apps/${slug}/installations/new?state=${encodeURIComponent(state)}`;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

async function exchangeCode(code: string) {
  const { clientId, clientSecret } = appConfig();
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code }),
  });
  // GitHub returns 200 with an `error` field for bad/expired codes.
  const body = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !body.access_token) {
    throw new GitHubOAuthError(`Code exchange failed: ${body.error_description ?? body.error ?? res.status}`);
  }
  return body as TokenResponse & { access_token: string };
}

async function ghGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!res.ok) throw new GitHubOAuthError(`GitHub ${path} failed: ${res.status}`);
  return (await res.json()) as T;
}

export interface GitHubConnection {
  login: string;
  installationId: number | null;
}

/** Step 2: exchange the callback code, look up the account + installation, and store encrypted tokens. */
export async function connectGitHub(userId: string, code: string): Promise<GitHubConnection> {
  const tokens = await exchangeCode(code);
  const user = await ghGet<{ id: number; login: string }>(tokens.access_token, "/user");
  // For a user-to-server token this lists only installations of *this* App the user can access.
  const { installations } = await ghGet<{ installations: { id: number; account: { login: string } }[] }>(
    tokens.access_token,
    "/user/installations",
  );
  const installation = installations.find((i) => i.account.login === user.login) ?? installations[0] ?? null;

  const metadata: Prisma.InputJsonValue = {
    githubUserId: user.id,
    login: user.login,
    installationId: installation?.id ?? null,
    installationAccount: installation?.account.login ?? null,
  };
  const data = {
    status: "ACTIVE" as const,
    externalId: installation ? String(installation.id) : null,
    accessTokenEnc: encryptSecret(tokens.access_token),
    refreshTokenEnc: tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
    expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
    scopes: [],
    metadata,
  };
  await prisma.$transaction([
    prisma.integration.upsert({
      where: { userId_provider: { userId, provider: "GITHUB" } },
      update: data,
      create: { userId, provider: "GITHUB", ...data },
    }),
    prisma.auditLog.create({
      data: { userId, actor: "user", action: "integration.connected", targetType: "GITHUB", metadata },
    }),
  ]);

  return { login: user.login, installationId: installation?.id ?? null };
}

/** Revokes the grant on GitHub (best effort) and wipes local tokens. */
export async function disconnectGitHub(userId: string): Promise<void> {
  const integration = await prisma.integration.findUnique({
    where: { userId_provider: { userId, provider: "GITHUB" } },
  });
  if (!integration) return;

  if (integration.accessTokenEnc) {
    const { clientId, clientSecret } = appConfig();
    await fetch(`${API}/applications/${clientId}/grant`, {
      method: "DELETE",
      headers: {
        authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ access_token: decryptSecret(integration.accessTokenEnc) }),
    }).catch(() => undefined); // token may already be expired/revoked; local wipe still happens
  }

  await prisma.$transaction([
    prisma.integration.update({
      where: { id: integration.id },
      data: { status: "REVOKED", accessTokenEnc: null, refreshTokenEnc: null, expiresAt: null },
    }),
    prisma.auditLog.create({
      data: { userId, actor: "user", action: "integration.disconnected", targetType: "GITHUB" },
    }),
  ]);
}
