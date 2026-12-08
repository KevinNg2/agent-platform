import { run } from "@openai/agents";
import type { Job } from "bullmq";
import { Prisma, prisma } from "@ap/db";
import { agentRegistry, type AgentRunContext } from "@ap/agents";
import { isConnected } from "@ap/integrations";
import { enqueueNotification, type AgentRunJob } from "@ap/jobs";
import { logger } from "./logger";

const MAX_TURNS = 12;

function costUsd(inputTokens: number, outputTokens: number): number {
  const inRate = Number(process.env.OPENAI_INPUT_USD_PER_MTOK ?? 0);
  const outRate = Number(process.env.OPENAI_OUTPUT_USD_PER_MTOK ?? 0);
  return (inputTokens * inRate + outputTokens * outRate) / 1_000_000;
}

async function tokensUsedLast24h(userId: string): Promise<number> {
  const agg = await prisma.agentRun.aggregate({
    where: { userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    _sum: { inputTokens: true, outputTokens: true },
  });
  return (agg._sum.inputTokens ?? 0) + (agg._sum.outputTokens ?? 0);
}

async function createScheduledRun(agentConfigId: string): Promise<string | null> {
  const config = await prisma.agentConfig.findUnique({ where: { id: agentConfigId } });
  if (!config?.enabled) return null; // disabled or deleted since scheduling
  const created = await prisma.agentRun.create({
    data: { userId: config.userId, agentConfigId, trigger: "SCHEDULE" },
  });
  return created.id;
}

export async function processAgentRunJob(job: Job<AgentRunJob>) {
  const runId = job.data.kind === "run" ? job.data.runId : await createScheduledRun(job.data.agentConfigId);
  if (runId) await executeRun(runId);
}

export async function executeRun(runId: string) {
  // Atomic claim: protects against duplicate deliveries.
  const claimed = await prisma.agentRun.updateMany({
    where: { id: runId, status: "QUEUED" },
    data: { status: "RUNNING", startedAt: new Date() },
  });
  if (claimed.count === 0) {
    logger.warn({ runId }, "run already claimed or missing; skipping");
    return;
  }

  const record = await prisma.agentRun.findUniqueOrThrow({
    where: { id: runId },
    include: { agentConfig: true, user: { select: { timezone: true, isDemo: true } } },
  });
  const log = logger.child({ runId, agentType: record.agentConfig.type, userId: record.userId });

  const fail = (error: string) =>
    prisma.agentRun.update({ where: { id: runId }, data: { status: "FAILED", error, finishedAt: new Date() } });

  // The API already refuses demo runs; this also stops scheduled ones (no OpenAI spend from the public demo).
  if (record.user.isDemo) {
    await fail("Agent runs are disabled for the demo account");
    log.info("skipped run for demo account");
    return;
  }

  const budget = Number(process.env.DAILY_TOKEN_BUDGET ?? 200_000);
  if ((await tokensUsedLast24h(record.userId)) >= budget) {
    await fail("Daily token budget exceeded");
    log.warn("daily token budget exceeded");
    return;
  }

  const definition = agentRegistry[record.agentConfig.type];
  // Fail fast without spending tokens when the agent's data source isn't connected.
  if (definition.requires && !(await isConnected(record.userId, definition.requires))) {
    const name = definition.requires === "GITHUB" ? "GitHub" : "Google Calendar";
    await fail(`Connect ${name} on the Integrations page to run this agent`);
    log.info({ requires: definition.requires }, "skipped run: integration not connected");
    return;
  }
  const settings = (record.agentConfig.settings ?? {}) as { model?: string };
  const model = settings.model ?? process.env.OPENAI_MODEL ?? "gpt-5-mini";
  const input = (record.input as { text?: string } | null)?.text ?? definition.defaultInput;

  const context: AgentRunContext = {
    userId: record.userId,
    runId,
    agentType: record.agentConfig.type,
    timezone: record.user.timezone,
    now: new Date(),
    proposalIds: [],
  };

  try {
    const agent = definition.build(model);
    const result = await run(agent, input, { context, maxTurns: MAX_TURNS });

    const usage = result.state.usage;
    const toolCalls = result.newItems
      .filter((item) => item.type === "tool_call_item")
      .map((item) => {
        const raw = item.rawItem as { name?: string; arguments?: string };
        return { name: raw.name ?? "unknown", arguments: raw.arguments ?? null };
      });

    const output = (result.finalOutput ?? null) as { summary?: string } | null;
    await prisma.agentRun.update({
      where: { id: runId },
      data: {
        status: "SUCCEEDED",
        output: (output ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        toolCalls,
        model,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd: costUsd(usage.inputTokens, usage.outputTokens),
        finishedAt: new Date(),
      },
    });
    log.info({ proposals: context.proposalIds.length, tokens: usage.totalTokens }, "run succeeded");

    const n = context.proposalIds.length;
    await enqueueNotification({
      userId: record.userId,
      kind: n > 0 ? "proposal.created" : "run.completed",
      title: n > 0 ? `${n} new suggestion${n === 1 ? "" : "s"} to review` : definition.doneTitle,
      body: output?.summary?.slice(0, 180) ?? "Open the app to see details.",
      data: { runId, proposalIds: context.proposalIds },
    });
  } catch (err) {
    await fail(err instanceof Error ? err.message : String(err));
    log.error({ err }, "run failed");
    throw err; // marks the BullMQ job failed (no retry; attempts = 1)
  }
}
