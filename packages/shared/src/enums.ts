// Browser-safe mirrors of Prisma enums (clients shouldn't depend on @prisma/client).
export const agentTypes = ["GITHUB_TRACKER", "CALENDAR_ASSISTANT", "TASK_MANAGER"] as const;
export type AgentType = (typeof agentTypes)[number];

export const taskStatuses = ["TODO", "IN_PROGRESS", "DONE", "ARCHIVED"] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const proposalStatuses = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "EXECUTING",
  "EXECUTED",
  "FAILED",
  "EXPIRED",
] as const;
export type ProposalStatus = (typeof proposalStatuses)[number];
