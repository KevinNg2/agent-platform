import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Provider } from "@ap/db";

/**
 * Signed, short-lived OAuth `state` values. The state carries the local userId
 * through the provider redirect, so it must be tamper-proof (HMAC) and expire
 * quickly. Format: "<base64url(json)>.<base64url(hmac)>".
 */

const DEFAULT_TTL_MS = 10 * 60_000;

export interface OAuthState {
  userId: string;
  provider: Provider;
  nonce: string;
  exp: number; // epoch ms
}

export class InvalidOAuthStateError extends Error {
  constructor(reason: string) {
    super(`Invalid OAuth state: ${reason}`);
    this.name = "InvalidOAuthStateError";
  }
}

/** Derived from TOKEN_ENCRYPTION_KEY so there's one fewer secret to manage. */
function stateKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY is not set");
  return createHash("sha256").update("oauth-state:v1:").update(raw).digest();
}

const sign = (body: string) => createHmac("sha256", stateKey()).update(body).digest();

export function createOAuthState(userId: string, provider: Provider, ttlMs = DEFAULT_TTL_MS): string {
  const state: OAuthState = { userId, provider, nonce: randomBytes(12).toString("base64url"), exp: Date.now() + ttlMs };
  const body = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${body}.${sign(body).toString("base64url")}`;
}

export function verifyOAuthState(value: string, provider: Provider): OAuthState {
  const [body, sig] = value.split(".");
  if (!body || !sig) throw new InvalidOAuthStateError("malformed");

  const expected = sign(body);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new InvalidOAuthStateError("bad signature");
  }

  const state = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OAuthState;
  if (state.provider !== provider) throw new InvalidOAuthStateError("wrong provider");
  if (Date.now() > state.exp) throw new InvalidOAuthStateError("expired");
  return state;
}
