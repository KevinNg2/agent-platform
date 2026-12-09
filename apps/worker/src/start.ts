import * as Sentry from "@sentry/node";
import { Worker, type Job } from "bullmq";
import { prisma } from "@ap/db";
import { QUEUES, enqueueActionExec, getRedis, syncAgentSchedule } from "@ap/jobs";
import { runDueDigests } from "./digest";
import { processActionExecJob } from "./executeProposal";
import { logger } from "./logger";
import { processNotificationJob } from "./notify";
import { processAgentRunJob } from "./runAgent";

/** Re-sync repeatable schedules on boot so Redis matches the DB (e.g. after a Redis flush). */
async function syncAllSchedules() {
  const configs = await prisma.agentConfig.findMany({ include: { user: { select: { timezone: true } } } });
  await Promise.all(configs.map((c) => syncAgentSchedule({ ...c, timezone: c.user.timezone })));
  logger.info({ count: configs.length }, "agent schedules synced");
}

/** Mark undecided proposals past their TTL as EXPIRED. */
async function expireProposals() {
  const { count } = await prisma.actionProposal.updateMany({
    where: { status: "PENDING", expiresAt: { lt: new Date() } },
    data: { status: "EXPIRED" },
  });
  if (count) logger.info({ count }, "expired stale proposals");
}

/**
 * Recover approvals whose enqueue failed after the DB update (API crash, Redis blip).
 * Safe to re-add: jobId = exec-<proposalId> dedupes against existing/retrying jobs.
 */
async function recoverStuckApprovals() {
  const stuck = await prisma.actionProposal.findMany({
    where: { status: "APPROVED", decidedAt: { lt: new Date(Date.now() - 2 * 60_000) } },
    select: { id: true },
    take: 100,
  });
  await Promise.all(stuck.map((p) => enqueueActionExec(p.id)));
}

async function sweep() {
  await expireProposals();
  await recoverStuckApprovals();
  await runDueDigests();
}

// The API uses these for the digest preview and "Send now".
export { previewDigest, sendDigest, type DigestPreview, type DigestResult } from "./digest";

/**
 * Starts the BullMQ workers and the periodic sweep. Used by the standalone worker (index.ts)
 * and, on hosts where a separate worker costs extra, inside the API process
 * (RUN_WORKER_IN_API=true). Returns a function that stops everything this started.
 * It does not close shared resources (Redis connection, Prisma); the caller owns those.
 */
export async function startWorker(): Promise<() => Promise<void>> {
  const connection = getRedis();
  const workers = [
    new Worker(QUEUES.agentRuns, processAgentRunJob, { connection, concurrency: 4 }),
    new Worker(QUEUES.actionExec, processActionExecJob, { connection, concurrency: 8 }),
    new Worker(QUEUES.notifications, processNotificationJob, { connection, concurrency: 16 }),
  ];

  for (const worker of workers) {
    worker.on("failed", (job: Job | undefined, err) => {
      logger.error({ queue: worker.name, jobId: job?.id, err }, "job failed");
      Sentry.captureException(err, { tags: { queue: worker.name, jobId: job?.id } });
    });
  }

  await syncAllSchedules();
  // Run once at boot too: on hosts that sleep when idle, the interval may rarely get to fire.
  await sweep().catch((err) => logger.error({ err }, "sweep failed"));
  const sweepTimer = setInterval(() => sweep().catch((err) => logger.error({ err }, "sweep failed")), 5 * 60_000);
  logger.info("worker started");

  return async () => {
    clearInterval(sweepTimer);
    await Promise.all(workers.map((w) => w.close()));
  };
}
