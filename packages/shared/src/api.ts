import { z } from "zod";
import { agentTypes, proposalStatuses, taskStatuses } from "./enums";

// Request schemas shared by the API (validation) and clients (forms, typed fetch).

const isoDateTime = z.iso.datetime({ offset: true });

export const createTaskInput = z.object({
  title: z.string().min(1).max(200),
  notes: z.string().max(5000).nullish(),
  priority: z.number().int().min(1).max(3).default(2),
  dueAt: isoDateTime.nullish(),
  estimateMin: z.number().int().positive().max(1440).nullish(),
});
export type CreateTaskInput = z.input<typeof createTaskInput>;

export const updateTaskInput = z.object({
  title: z.string().min(1).max(200).optional(),
  notes: z.string().max(5000).nullish(),
  priority: z.number().int().min(1).max(3).optional(),
  dueAt: isoDateTime.nullish(),
  estimateMin: z.number().int().positive().max(1440).nullish(),
  scheduledAt: isoDateTime.nullish(),
  status: z.enum(taskStatuses).optional(),
});
export type UpdateTaskInput = z.input<typeof updateTaskInput>;

export const listTasksQuery = z.object({
  status: z.enum(taskStatuses).optional(),
});

export const listProposalsQuery = z.object({
  status: z.enum(proposalStatuses).optional(),
});

export const decideProposalInput = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), editedPayload: z.unknown().optional() }),
  z.object({ decision: z.literal("reject"), reason: z.string().max(500).optional() }),
]);
export type DecideProposalInput = z.input<typeof decideProposalInput>;

// 5-field cron. BullMQ does full parsing; this just rejects obvious garbage.
export const cronExpression = z
  .string()
  .regex(/^(\S+\s+){4}\S+$/, "expected a 5-field cron expression");

export const agentTypeParam = z.enum(agentTypes);

export const updateAgentConfigInput = z.object({
  enabled: z.boolean().optional(),
  schedule: cronExpression.nullable().optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export const startRunInput = z.object({
  input: z.string().max(4000).optional(),
});

export const registerDeviceInput = z.object({
  platform: z.enum(["EXPO", "WEB"]),
  token: z.string().min(1).max(4000),
});
