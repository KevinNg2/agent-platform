import { clerkMiddleware } from "@clerk/express";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { prisma } from "@ap/db";
import { closeQueues } from "@ap/jobs";
import { requireUser } from "./lib/auth";
import { env } from "./lib/env";
import { errorHandler } from "./lib/errors";
import { logger } from "./lib/logger";
import { demoRouter, publicDemoRouter } from "./demo";
import { agentsRouter, runsRouter } from "./routes/agents";
import { devIntegrationsRouter, integrationsRouter } from "./routes/integrations";
import { digestRouter } from "./routes/digest";
import { meRouter } from "./routes/me";
import { proposalsRouter } from "./routes/proposals";
import { tasksRouter } from "./routes/tasks";

const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGINS.split(",").map((o) => o.trim()), credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === "/health" } }));

app.get("/health", async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});

// Public: one-click demo sign-in (404 unless DEMO_ENABLED=true).
app.use("/demo", publicDemoRouter);

const v1 = express.Router();
v1.use(clerkMiddleware(), requireUser);
v1.use(meRouter);
v1.use("/tasks", tasksRouter);
v1.use("/proposals", proposalsRouter);
v1.use("/agents", agentsRouter);
v1.use("/runs", runsRouter);
v1.use("/integrations", integrationsRouter);
v1.use("/demo", demoRouter);
v1.use("/digest", digestRouter);
app.use("/v1", v1);

if (env.NODE_ENV === "development") {
  app.use("/integrations", devIntegrationsRouter);
}

app.use((_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Route not found" } });
});
app.use(errorHandler);

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, "api listening"));

// Free hosting tiers charge for a separate background worker, so the API can run it in-process.
// Locally and on paid hosts, run apps/worker as its own process instead.
const stopWorker = env.RUN_WORKER_IN_API ? await (await import("@ap/worker")).startWorker() : null;

async function shutdown() {
  server.close();
  await stopWorker?.();
  await closeQueues();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
