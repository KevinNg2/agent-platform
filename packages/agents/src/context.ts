import type { RunContext } from "@openai/agents";
import type { AgentType } from "@ap/shared";

/** Per-run context passed to every tool via the Agents SDK RunContext. Never sent to the model. */
export interface AgentRunContext {
  userId: string;
  runId: string;
  agentType: AgentType;
  timezone: string;
  now: Date;
  /** Proposals created during this run (for notifications + run summary). */
  proposalIds: string[];
}

export function ctx(runContext: RunContext<AgentRunContext> | undefined): AgentRunContext {
  if (!runContext) throw new Error("Tool invoked without run context");
  return runContext.context;
}
