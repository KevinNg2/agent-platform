/**
 * DEV ONLY: print a GitHub connect link for a Clerk user, until the web app exists.
 *   npm run github:connect-url -w @ap/api -- you@example.com
 * Requires Postgres + Redis running and Clerk keys in .env. The user must already exist in Clerk.
 */
import { clerkClient } from "@clerk/express";
import { prisma } from "@ap/db";
import { closeQueues } from "@ap/jobs";
import { createOAuthState, githubAuthorizeUrl } from "@ap/integrations";
import { provisionUser } from "../src/lib/auth";

const email = process.argv[2];
if (!email) {
  console.error("Usage: npm run github:connect-url -w @ap/api -- <email used in Clerk>");
  process.exit(1);
}

try {
  const { data } = await clerkClient.users.getUserList({ emailAddress: [email] });
  const clerkUser = data[0];
  if (!clerkUser) {
    throw new Error(`No Clerk user with email ${email}. Create one in the Clerk dashboard (Users > Create user) first.`);
  }
  const user = (await prisma.user.findUnique({ where: { clerkId: clerkUser.id } })) ?? (await provisionUser(clerkUser.id));
  console.log(`\nOpen this link within 10 minutes to connect GitHub for ${user.email}:\n`);
  console.log(githubAuthorizeUrl(createOAuthState(user.id, "GITHUB")));
  console.log();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await Promise.all([prisma.$disconnect(), closeQueues()]);
}
