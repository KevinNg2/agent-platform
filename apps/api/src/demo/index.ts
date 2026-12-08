import { clerkClient } from "@clerk/express";
import { Ratelimit } from "@upstash/ratelimit";
import { Router, type Request } from "express";
import { prisma, type User } from "@ap/db";
import { currentUser } from "../lib/auth";
import { HttpError } from "../lib/errors";
import { logger } from "../lib/logger";
import { redis } from "../lib/redis";
import { lastSeededAt, seedDemoData } from "./seed";

/**
 * Demo mode: one shared Clerk account with sample data, signed into via a one-time Clerk
 * sign-in token, so portfolio visitors can try the app without creating an account.
 * Safety: agent runs and integration changes are blocked for demo users (no OpenAI spend,
 * no real accounts), and the worker simulates external actions (GitHub, Google) on approval.
 */

const RESEED_AFTER_MS = 30 * 60_000;
const DEMO_EMAIL = () => process.env.DEMO_USER_EMAIL ?? "demo+clerk_test@example.com";
export const demoEnabled = () => process.env.DEMO_ENABLED === "true";

export function assertNotDemo(user: User, what: string): void {
  if (user.isDemo) throw new HttpError(403, `${what} is disabled in the demo. Sign up to use it for real.`, "demo_readonly");
}

/** Finds or creates the demo user in Clerk and locally. */
async function ensureDemoUser(): Promise<User> {
  const existing = await prisma.user.findFirst({ where: { isDemo: true } });
  if (existing) return existing;

  const email = DEMO_EMAIL();
  const { data } = await clerkClient.users.getUserList({ emailAddress: [email] });
  const clerkUser =
    data[0] ??
    (await clerkClient.users.createUser({
      emailAddress: [email],
      firstName: "Demo",
      lastName: "User",
      skipPasswordRequirement: true,
    }));

  return prisma.user.upsert({
    where: { clerkId: clerkUser.id },
    update: { isDemo: true },
    create: { clerkId: clerkUser.id, email, isDemo: true, timezone: "America/New_York" },
  });
}

async function reseedIfStale(user: User): Promise<void> {
  const last = await lastSeededAt(user.id);
  if (last && Date.now() - last.getTime() < RESEED_AFTER_MS) return;
  await seedDemoData(user.id);
  logger.info({ userId: user.id }, "demo data seeded");
}

// Rate limits for the public endpoint. Backed by Upstash so they survive restarts (Render's free
// tier sleeps and restarts often); in-memory fallback when Upstash isn't configured (local dev).
interface Limiter {
  limit(key: string): Promise<{ success: boolean }>;
}

function makeLimiter(prefix: string, max: number, windowSec: number): Limiter {
  if (redis) {
    // timeout: if Upstash is slow, allow the request rather than block demo sign-ins.
    return new Ratelimit({ redis, prefix, limiter: Ratelimit.slidingWindow(max, `${windowSec} s`), timeout: 1000 });
  }
  const hits = new Map<string, number[]>();
  return {
    async limit(key) {
      const now = Date.now();
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowSec * 1000);
      recent.push(now);
      hits.set(key, recent);
      return { success: recent.length <= max };
    },
  };
}

// Per visitor, plus an overall cap. The visitor IP arrives in a header from the web app's server
// (it calls the API on the visitor's behalf). Anyone can set that header, so the global cap is
// what actually bounds abuse.
const perClient = makeLimiter("ratelimit:demo:client", 10, 60);
const overall = makeLimiter("ratelimit:demo:global", 60, 60);

function clientKey(req: Request): string {
  const forwarded = req.get("x-demo-client-ip")?.trim();
  return forwarded && forwarded.length <= 64 ? forwarded : (req.ip ?? "unknown");
}

async function rateLimited(req: Request): Promise<boolean> {
  try {
    const client = await perClient.limit(clientKey(req));
    if (!client.success) return true;
    return !(await overall.limit("all")).success;
  } catch (err) {
    logger.warn({ err }, "demo rate limit check failed; allowing request");
    return false;
  }
}

/** Public (no session): mounted at /demo. */
export const publicDemoRouter = Router();

publicDemoRouter.post("/session", async (req, res) => {
  if (!demoEnabled()) throw new HttpError(404, "Demo mode is not enabled", "not_found");
  if (await rateLimited(req)) throw new HttpError(429, "Too many demo sign-ins; try again in a minute", "rate_limited");

  const user = await ensureDemoUser();
  await reseedIfStale(user);
  // Short-lived, single-use ticket. The web app passes it to Clerk's <SignIn> as __clerk_ticket.
  const token = await clerkClient.signInTokens.createSignInToken({ userId: user.clerkId, expiresInSeconds: 120 });
  res.json({ ticket: token.token });
});

/** Authenticated: mounted at /v1/demo. */
export const demoRouter = Router();

demoRouter.post("/reset", async (req, res) => {
  const user = currentUser(req);
  if (!user.isDemo) throw new HttpError(403, "Only the demo account can be reset", "forbidden");
  await seedDemoData(user.id);
  res.status(204).end();
});
