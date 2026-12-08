import { clerkClient, getAuth } from "@clerk/express";
import type { Request, RequestHandler } from "express";
import { prisma, type User } from "@ap/db";
import { syncAgentSchedule } from "@ap/jobs";
import { HttpError } from "./errors";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/** Default agents every new user gets. CALENDAR_ASSISTANT needs Google Calendar, so it starts unscheduled. */
const DEFAULT_AGENTS = [
  { type: "TASK_MANAGER", schedule: "0 8 * * 1-5" },
  { type: "CALENDAR_ASSISTANT", schedule: null },
  { type: "GITHUB_TRACKER", schedule: "0 17 * * 5" }, // Fridays 5pm: weekly report
] as const;

export async function provisionUser(clerkId: string): Promise<User> {
  const clerkUser = await clerkClient.users.getUser(clerkId);
  const email = clerkUser.primaryEmailAddress?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress;
  if (!email) throw new HttpError(400, "Account has no email address", "no_email");

  // upsert handles the race of two concurrent first requests.
  const user = await prisma.user.upsert({ where: { clerkId }, update: {}, create: { clerkId, email } });
  await prisma.agentConfig.createMany({
    data: DEFAULT_AGENTS.map((a) => ({ userId: user.id, type: a.type, schedule: a.schedule })),
    skipDuplicates: true,
  });
  const configs = await prisma.agentConfig.findMany({ where: { userId: user.id } });
  await Promise.all(configs.map((c) => syncAgentSchedule({ ...c, timezone: user.timezone })));
  return user;
}

/** Requires a Clerk session; loads (or provisions) the local User. Responds 401 JSON instead of redirecting. */
export const requireUser: RequestHandler = async (req, _res, next) => {
  const { userId: clerkId } = getAuth(req);
  if (!clerkId) throw new HttpError(401, "Not authenticated", "unauthenticated");
  req.user = (await prisma.user.findUnique({ where: { clerkId } })) ?? (await provisionUser(clerkId));
  next();
};

export function currentUser(req: Request): User {
  if (!req.user) throw new HttpError(401, "Not authenticated", "unauthenticated");
  return req.user;
}
