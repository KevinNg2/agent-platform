import { Queue, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";

/** Queue names + job payloads shared by the API (producer) and worker (consumer). */

export const QUEUES = {
  agentRuns: "agent-runs",
  actionExec: "action-exec",
  notifications: "notifications",
} as const;

export type AgentRunJob =
  | { kind: "run"; runId: string }
  /** Fired by a job scheduler; the worker creates the AgentRun row. */
  | { kind: "scheduled"; agentConfigId: string };

export interface ActionExecJob {
  proposalId: string;
}

export interface NotificationJob {
  userId: string;
  kind: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

let connection: Redis | undefined;

/** Shared ioredis connection. BullMQ requires maxRetriesPerRequest: null for workers. */
export function getRedis(): Redis {
  if (!connection) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL is not set");
    connection = new Redis(url, { maxRetriesPerRequest: null });
  }
  return connection;
}

const queues = new Map<string, Queue>();

function queue<T>(name: string): Queue<T> {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: getRedis() });
    queues.set(name, q);
  }
  return q as Queue<T>;
}

export const agentRunQueue = () => queue<AgentRunJob>(QUEUES.agentRuns);
export const actionExecQueue = () => queue<ActionExecJob>(QUEUES.actionExec);
export const notificationQueue = () => queue<NotificationJob>(QUEUES.notifications);

const keepHistory: JobsOptions = {
  removeOnComplete: { age: 7 * 24 * 3600, count: 1000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

export function enqueueAgentRun(runId: string) {
  // LLM runs are not retried automatically: a retry costs money and may duplicate proposals.
  return agentRunQueue().add("run", { kind: "run", runId }, { ...keepHistory, jobId: `run-${runId}`, attempts: 1 });
}

export function enqueueActionExec(proposalId: string) {
  return actionExecQueue().add(
    "exec",
    { proposalId },
    {
      ...keepHistory,
      jobId: `exec-${proposalId}`, // dedupes double-approvals
      attempts: 3,
      backoff: { type: "exponential", delay: 5_000 },
    },
  );
}

export function enqueueNotification(job: NotificationJob) {
  return notificationQueue().add("notify", job, { ...keepHistory, attempts: 3, backoff: { type: "exponential", delay: 2_000 } });
}

const schedulerId = (agentConfigId: string) => `agent-schedule-${agentConfigId}`;

/** Create/update/remove the repeatable job for an agent config. Idempotent. */
export async function syncAgentSchedule(config: {
  id: string;
  enabled: boolean;
  schedule: string | null;
  timezone: string;
}) {
  const q = agentRunQueue();
  if (!config.enabled || !config.schedule) {
    await q.removeJobScheduler(schedulerId(config.id));
    return;
  }
  await q.upsertJobScheduler(
    schedulerId(config.id),
    { pattern: config.schedule, tz: config.timezone },
    { name: "scheduled", data: { kind: "scheduled", agentConfigId: config.id }, opts: { ...keepHistory, attempts: 1 } },
  );
}

export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close()));
  await connection?.quit();
}
