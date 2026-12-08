import { Router } from "express";
import { z } from "zod";
import type { Provider } from "@ap/db";
import {
  GitHubOAuthError,
  GoogleOAuthError,
  InvalidOAuthStateError,
  connectGitHub,
  connectGoogle,
  createOAuthState,
  disconnectGitHub,
  disconnectGoogle,
  githubAuthorizeUrl,
  githubInstallUrl,
  googleAuthorizeUrl,
  googleConfigured,
  verifyOAuthState,
} from "@ap/integrations";
import { assertNotDemo } from "../demo";
import { currentUser } from "../lib/auth";
import { HttpError } from "../lib/errors";
import { logger } from "../lib/logger";

const callbackInput = z.object({ code: z.string().min(1), state: z.string().min(1) });

/** Authenticated routes, mounted under /v1/integrations. */
export const integrationsRouter = Router();

integrationsRouter.post("/github/connect", (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Connecting accounts");
  res.json({ url: githubAuthorizeUrl(createOAuthState(user.id, "GITHUB")) });
});

/**
 * Production path: GitHub redirects to the web app, which forwards {code, state} here
 * with the user's session. Requiring the session to match the state prevents an attacker
 * from attaching their GitHub account to someone else's user (login CSRF).
 */
integrationsRouter.post("/github/callback", async (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Connecting accounts");
  const { code, state } = callbackInput.parse(req.body);
  const parsed = verifyStateOr400(state, "GITHUB");
  if (parsed.userId !== user.id) throw new HttpError(403, "OAuth state belongs to another user", "state_mismatch");
  const connection = await connectOr400(user.id, code);
  res.json({
    connection,
    installUrl: connection.installationId ? null : githubInstallUrl(createOAuthState(user.id, "GITHUB")),
  });
});

integrationsRouter.delete("/github", async (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Disconnecting accounts");
  await disconnectGitHub(user.id);
  res.status(204).end();
});

integrationsRouter.post("/google/connect", (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Connecting accounts");
  if (!googleConfigured()) {
    throw new HttpError(503, "Google Calendar isn't set up on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)", "not_configured");
  }
  res.json({ url: googleAuthorizeUrl(createOAuthState(user.id, "GOOGLE_CALENDAR")) });
});

/** Google redirects to the web app, which forwards {code, state} here with the user's session. */
integrationsRouter.post("/google/callback", async (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Connecting accounts");
  const { code, state } = callbackInput.parse(req.body);
  const parsed = verifyStateOr400(state, "GOOGLE_CALENDAR");
  if (parsed.userId !== user.id) throw new HttpError(403, "OAuth state belongs to another user", "state_mismatch");
  try {
    res.json({ connection: await connectGoogle(user.id, code) });
  } catch (err) {
    if (err instanceof GoogleOAuthError) throw new HttpError(400, err.message, err.code);
    throw err;
  }
});

integrationsRouter.delete("/google", async (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Disconnecting accounts");
  await disconnectGoogle(user.id);
  res.status(204).end();
});

/**
 * DEV ONLY: lets GitHub redirect straight to the API before the web app exists.
 * It trusts the signed state without a session check, so it is never mounted in production.
 */
export const devIntegrationsRouter = Router();

devIntegrationsRouter.get("/github/callback", async (req, res) => {
  const { code, state } = callbackInput.parse(req.query);
  const { userId } = verifyStateOr400(state, "GITHUB");
  const connection = await connectOr400(userId, code);
  logger.info({ userId, login: connection.login, installationId: connection.installationId }, "github connected");

  const body = connection.installationId
    ? `<h1>GitHub connected</h1><p>Signed in as <b>${escapeHtml(connection.login)}</b>, installation ${connection.installationId}. You can close this tab.</p>`
    : `<h1>Almost there</h1><p>Authorized as <b>${escapeHtml(connection.login)}</b>, but the App isn't installed on any repos yet.</p>
       <p><a href="${escapeHtml(githubInstallUrl(createOAuthState(userId, "GITHUB")))}">Install it and pick repos &rarr;</a></p>`;
  const back = `${process.env.WEB_APP_URL ?? "http://localhost:3000"}/integrations`;
  res
    .type("html")
    .send(
      `<!doctype html><meta charset="utf-8"><title>GitHub</title><body style="font-family:system-ui;max-width:40rem;margin:4rem auto">${body}<p><a href="${escapeHtml(back)}">&larr; Back to the app</a></p></body>`,
    );
});

function verifyStateOr400(state: string, provider: Provider) {
  try {
    return verifyOAuthState(state, provider);
  } catch (err) {
    if (err instanceof InvalidOAuthStateError) throw new HttpError(400, err.message, "invalid_state");
    throw err;
  }
}

async function connectOr400(userId: string, code: string) {
  try {
    return await connectGitHub(userId, code);
  } catch (err) {
    if (err instanceof GitHubOAuthError) throw new HttpError(400, err.message, "github_oauth_failed");
    throw err;
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
