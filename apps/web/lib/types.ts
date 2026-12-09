import type { ActionType, AgentType, ProposalStatus, TaskStatus } from "@ap/shared";

// JSON shapes returned by the API (Prisma models serialized: dates are ISO strings, Decimals are strings).

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";
export type RunStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";

export interface Proposal {
  id: string;
  runId: string;
  actionType: ActionType;
  payload: Record<string, unknown>;
  editedPayload: Record<string, unknown> | null;
  rationale: string;
  risk: RiskLevel;
  status: ProposalStatus;
  expiresAt: string;
  decidedAt: string | null;
  executedAt: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  createdAt: string;
  run: { agentConfig: { type: AgentType } };
}

export interface ToolCall {
  name: string;
  arguments: string | null;
}

export interface Run {
  id: string;
  trigger: "SCHEDULE" | "WEBHOOK" | "MANUAL" | "CHAT";
  status: RunStatus;
  input: { text?: string } | null;
  output: { summary?: string; [k: string]: unknown } | null;
  toolCalls: ToolCall[] | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  agentConfig: { type: AgentType };
  _count?: { proposals: number };
  proposals?: Proposal[];
}

export interface AgentConfig {
  id: string;
  type: AgentType;
  enabled: boolean;
  schedule: string | null;
  settings: { model?: string } | null;
  available: boolean;
}

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  status: TaskStatus;
  priority: number;
  dueAt: string | null;
  estimateMin: number | null;
  scheduledAt: string | null;
  source: string | null;
  createdAt: string;
}

export interface Me {
  user: { id: string; email: string; timezone: string; isDemo: boolean; digestEnabled: boolean; digestHour: number };
  integrations: {
    provider: "GITHUB" | "GOOGLE_CALENDAR";
    status: "ACTIVE" | "NEEDS_REAUTH" | "REVOKED";
    metadata: {
      login?: string;
      installationAccount?: string | null;
      installationId?: number | null;
      email?: string | null;
    } | null;
    updatedAt: string;
  }[];
}
