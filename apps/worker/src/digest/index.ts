import { prisma } from "@ap/db";
import { emailConfigured, sendEmail } from "@ap/integrations";
import { enqueueNotification } from "@ap/jobs";
import { logger } from "../logger";
import { composeDigest, isDigestEmpty } from "./compose";
import { renderDigest, type RenderedDigest } from "./render";
import { isDigestDue, localDate, localDayBounds } from "./time";

export { composeDigest, isDigestEmpty, type DigestData } from "./compose";
export { renderDigest, type RenderedDigest } from "./render";
export { isDigestDue } from "./time";

const appUrl = () => process.env.WEB_APP_URL ?? "http://localhost:3000";

export interface DigestPreview extends RenderedDigest {
  empty: boolean;
  emailConfigured: boolean;
}

export async function previewDigest(userId: string, now = new Date()): Promise<DigestPreview> {
  const data = await composeDigest(userId, now);
  return { ...renderDigest(data, appUrl()), empty: isDigestEmpty(data), emailConfigured: emailConfigured() };
}

export type DigestResult =
  | { status: "sent"; emailed: boolean; emailError?: string }
  | { status: "skipped"; reason: "empty" | "already_sent" | "demo" };

/**
 * Builds and delivers one digest: an in-app notification (plus mobile push via the notifications
 * queue) and, when Resend is configured, an email.
 * Scheduled sends (manual=false) first claim today's slot atomically by moving lastDigestAt, so two
 * workers (or overlapping sweeps) can't both send. Manual sends ("Send now") skip the claim and
 * don't count as the day's scheduled digest.
 */
export async function sendDigest(userId: string, { manual = false, now = new Date() } = {}): Promise<DigestResult> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, timezone: true, isDemo: true },
  });
  if (user.isDemo) return { status: "skipped", reason: "demo" }; // the demo address isn't real

  if (!manual) {
    const { start } = localDayBounds(now, user.timezone);
    const claimed = await prisma.user.updateMany({
      where: { id: userId, OR: [{ lastDigestAt: null }, { lastDigestAt: { lt: start } }] },
      data: { lastDigestAt: now },
    });
    if (claimed.count === 0) return { status: "skipped", reason: "already_sent" };
  }

  const data = await composeDigest(userId, now);
  // Nothing to report: skip quietly. The claim above still counts, so it isn't rebuilt every 5 minutes.
  if (isDigestEmpty(data) && !manual) return { status: "skipped", reason: "empty" };
  const digest = renderDigest(data, appUrl());

  let emailed = false;
  let emailError: string | undefined;
  if (emailConfigured()) {
    try {
      // Same key for the same local day means a retried scheduled send can't double-email.
      const day = localDate(now, user.timezone);
      await sendEmail({
        to: user.email,
        subject: digest.subject,
        html: digest.html,
        text: digest.text,
        idempotencyKey: manual ? `digest-${userId}-${day}-manual-${now.getTime()}` : `digest-${userId}-${day}`,
      });
      emailed = true;
    } catch (err) {
      emailError = err instanceof Error ? err.message : String(err);
      logger.warn({ userId, err }, "digest email failed; in-app notification still sent");
    }
  }

  await enqueueNotification({
    userId,
    kind: "digest.daily",
    title: digest.subject,
    body: digest.preview,
    data: { emailed },
  });
  logger.info({ userId, manual, emailed }, "digest sent");
  return { status: "sent", emailed, ...(emailError ? { emailError } : {}) };
}

/** Called from the worker's periodic sweep: sends every digest that's due right now. */
export async function runDueDigests(now = new Date()): Promise<void> {
  const users = await prisma.user.findMany({
    where: { digestEnabled: true, isDemo: false },
    select: { id: true, timezone: true, digestHour: true, lastDigestAt: true },
  });
  for (const u of users) {
    if (!isDigestDue({ now, timeZone: u.timezone, digestHour: u.digestHour, lastDigestAt: u.lastDigestAt })) continue;
    try {
      await sendDigest(u.id, { now });
    } catch (err) {
      logger.error({ userId: u.id, err }, "digest failed");
    }
  }
}
