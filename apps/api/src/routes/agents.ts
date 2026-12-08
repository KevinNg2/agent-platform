import { Router } from "express";
import { Prisma, prisma } from "@ap/db";
import { agentRegistry } from "@ap/agents";
import { isConnected } from "@ap/integrations";
import { enqueueAgentRun, syncAgentSchedule } from "@ap/jobs";
import { agentTypeParam, startRunInput, updateAgentConfigInput } from "@ap/shared";
import { assertNotDemo } from "../demo";
import { currentUser } from "../lib/auth";
import { HttpError, notFound } from "../lib/errors";

export const agentsRouter = Router();

agentsRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const configs = await prisma.agentConfig.findMany({ where: { userId: user.id }, orderBy: { type: "asc" } });
  res.json({
    agents: configs.map((c) => ({ ...c, available: agentRegistry[c.type].available })),
  });
});

agentsRouter.patch("/:type", async (req, res) => {
  const user = currentUser(req);
  const type = agentTypeParam.parse(req.params.type);
  const input = updateAgentConfigInput.parse(req.body);
  const config = await prisma.agentConfig.update({
    where: { userId_type: { userId: user.id, type } },
    data: { ...input, settings: input.settings as Prisma.InputJsonValue | undefined },
  });
  await syncAgentSchedule({ ...config, timezone: user.timezone });
  res.json({ agent: config });
});

/** Trigger a manual run (optionally with a natural-language instruction). */
agentsRouter.post("/:type/runs", async (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Running agents"); // public demo must not spend OpenAI credits
  const type = agentTypeParam.parse(req.params.type);
  const { input } = startRunInput.parse(req.body ?? {});
  if (!agentRegistry[type].available) throw new HttpError(400, `${type} is not available yet`, "agent_unavailable");

  const config = await prisma.agentConfig.findUnique({ where: { userId_type: { userId: user.id, type } } });
  if (!config) throw notFound("Agent");
  if (!config.enabled) throw new HttpError(400, "Agent is disabled", "agent_disabled");
  const requires = agentRegistry[type].requires;
  if (requires && !(await isConnected(user.id, requires))) {
    const name = requires === "GITHUB" ? "GitHub" : "Google Calendar";
    throw new HttpError(409, `Connect ${name} on the Integrations page first`, "integration_required");
  }

  const inFlight = await prisma.agentRun.count({
    where: { agentConfigId: config.id, status: { in: ["QUEUED", "RUNNING"] } },
  });
  if (inFlight > 0) throw new HttpError(409, "A run is already in progress", "run_in_progress");

  const run = await prisma.agentRun.create({
    data: { userId: user.id, agentConfigId: config.id, trigger: "MANUAL", input: input ? { text: input } : undefined },
  });
  await enqueueAgentRun(run.id);
  res.status(202).json({ run });
});

export const runsRouter = Router();

runsRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const runs = await prisma.agentRun.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { agentConfig: { select: { type: true } }, _count: { select: { proposals: true } } },
  });
  res.json({ runs });
});

runsRouter.get("/:id", async (req, res) => {
  const user = currentUser(req);
  const run = await prisma.agentRun.findFirst({
    where: { id: req.params.id, userId: user.id },
    include: { agentConfig: { select: { type: true } }, proposals: { orderBy: { createdAt: "asc" } } },
  });
  if (!run) throw notFound("Run");
  res.json({ run });
});
