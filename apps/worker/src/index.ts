// Standalone worker process. On hosts where a separate worker costs extra, the API can run the
// same workers in-process instead (RUN_WORKER_IN_API=true); see start.ts.
import { prisma } from "@ap/db";
import { closeQueues } from "@ap/jobs";
import { logger } from "./logger";
import { startWorker } from "./start";

const stopWorker = await startWorker();

async function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  await stopWorker();
  await closeQueues();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
