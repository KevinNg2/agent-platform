import { tool, type RunContext } from "@openai/agents";
import { z } from "zod";
import { prisma } from "@ap/db";
import { ctx, type AgentRunContext } from "../context";
import { createProposal } from "../proposals";

// NOTE: tool parameter schemas use .nullable() rather than .optional() - OpenAI strict
// function calling requires every field to be present. Nulls are stripped before proposing.

const isoDateTime = z.string().describe("ISO 8601 datetime with offset, e.g. 2026-12-08T09:00:00-05:00");

export const listTasks = tool({
  name: "list_tasks",
  description: "List the user's tasks. Defaults to open tasks (TODO and IN_PROGRESS).",
  parameters: z.object({
    status: z.enum(["TODO", "IN_PROGRESS", "DONE"]).nullable().describe("Filter by status; null = all open tasks"),
    limit: z.number().int().min(1).max(100).nullable(),
  }),
  async execute({ status, limit }, runContext?: RunContext<AgentRunContext>) {
    const { userId } = ctx(runContext);
    const tasks = await prisma.task.findMany({
      where: { userId, status: status ?? { in: ["TODO", "IN_PROGRESS"] } },
      orderBy: [{ priority: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }],
      take: limit ?? 50,
      select: { id: true, title: true, status: true, priority: true, dueAt: true, estimateMin: true, scheduledAt: true },
    });
    return { count: tasks.length, tasks };
  },
});

export const proposeCreateTask = tool({
  name: "propose_create_task",
  description: "Propose adding a new task. The user must approve before it is created.",
  parameters: z.object({
    title: z.string(),
    notes: z.string().nullable(),
    priority: z.number().int().min(1).max(3).describe("1 = high, 2 = normal, 3 = low"),
    dueAt: isoDateTime.nullable(),
    estimateMin: z.number().int().nullable().describe("Estimated minutes of effort"),
    rationale: z.string().describe("One sentence explaining why, shown to the user"),
  }),
  async execute({ rationale, ...payload }, runContext?: RunContext<AgentRunContext>) {
    return createProposal(ctx(runContext), "task.create", payload, rationale);
  },
});

export const proposeUpdateTask = tool({
  name: "propose_update_task",
  description:
    "Propose changing an existing task (reprioritize, reschedule, set due date, or mark done). Fields left null are unchanged.",
  parameters: z.object({
    taskId: z.string(),
    title: z.string().nullable(),
    priority: z.number().int().min(1).max(3).nullable(),
    dueAt: isoDateTime.nullable(),
    scheduledAt: isoDateTime.nullable(),
    status: z.enum(["TODO", "IN_PROGRESS", "DONE"]).nullable(),
    rationale: z.string(),
  }),
  async execute({ taskId, rationale, ...fields }, runContext?: RunContext<AgentRunContext>) {
    const context = ctx(runContext);
    const task = await prisma.task.findFirst({ where: { id: taskId, userId: context.userId }, select: { id: true } });
    if (!task) return { ok: false, message: `No task with id ${taskId}. Call list_tasks to get valid ids.` };
    const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null));
    return createProposal(context, "task.update", { taskId, patch }, rationale);
  },
});
