import * as Sentry from "@sentry/node";
import { Worker, type Job } from "bullmq";
import { prisma } from "@ap/db";
import { QUEUES, closeQueues, enqueueActionExec, getRedis, syncAgentSchedule } from "@ap/jobs";
import { processActionExecJob } from "./executeProposal";
import { logger } from "./logger";
import { processNotificationJob } from "./notify";
import { processAgentRunJob } from "./runAgent";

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
}

await syncAllSchedules();
const sweepTimer = setInterval(() => sweep().catch((err) => logger.error({ err }, "sweep failed")), 5 * 60_000);
logger.info("worker started");

async function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  clearInterval(sweepTimer);
  await Promise.all(workers.map((w) => w.close()));
  await closeQueues();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
