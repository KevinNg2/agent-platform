import { prisma } from "@ap/db";
import { github, google } from "@ap/integrations";
import type { ActionPayload, ActionType, AnyAction } from "@ap/shared";

/** Executors perform approved actions. Deterministic code only - no LLM calls here. */

export class NotFoundError extends Error {
  name = "NotFoundError";
}

interface ExecArgs<T extends ActionType> {
  userId: string;
  proposalId: string;
  idempotencyKey: string;
  payload: ActionPayload<T>;
}

type Executor<T extends ActionType> = (args: ExecArgs<T>) => Promise<Record<string, unknown>>;

const toDate = (v: string | null | undefined) => (v ? new Date(v) : v === null ? null : undefined);

export const executors: { [T in ActionType]: Executor<T> } = {
  "task.create": async ({ userId, idempotencyKey, payload }) => {
    // Idempotent: a retry after a crash finds the task created by the earlier attempt.
    const ref = `proposal:${idempotencyKey}`;
    const existing = await prisma.task.findFirst({ where: { userId, externalRef: ref }, select: { id: true } });
    if (existing) return { taskId: existing.id };
    const task = await prisma.task.create({
      data: {
        userId,
        title: payload.title,
        notes: payload.notes ?? null,
        priority: payload.priority,
        dueAt: toDate(payload.dueAt) ?? null,
        estimateMin: payload.estimateMin ?? null,
        source: "agent",
        externalRef: ref,
      },
    });
    return { taskId: task.id };
  },

  "task.update": async ({ userId, payload: { taskId, patch } }) => {
    // Naturally idempotent: applying the same patch twice yields the same state.
    const updated = await prisma.task.updateMany({
      where: { id: taskId, userId },
      data: {
        title: patch.title,
        priority: patch.priority,
        dueAt: toDate(patch.dueAt),
        scheduledAt: toDate(patch.scheduledAt),
        status: patch.status,
        ...(patch.status ? { completedAt: patch.status === "DONE" ? new Date() : null } : {}),
      },
    });
    if (updated.count === 0) throw new NotFoundError(`Task ${taskId} no longer exists`);
    return { taskId };
  },

  "calendar.create_event": async ({ userId, idempotencyKey, payload }) => {
    const event = await google.createEvent(userId, payload, idempotencyKey);
    return { eventId: event.id, url: event.htmlLink };
  },

  "github.create_issue": async ({ userId, idempotencyKey, payload }) => {
    // Idempotent: the issue body carries a hidden marker that a retry looks for first.
    return github.createIssue(userId, payload, idempotencyKey);
  },
};

/**
 * Demo sandbox: returns a fake result for actions that would touch external services, or null
 * for local-only actions (tasks), which run normally against the demo user's own rows.
 */
export function simulateForDemo(action: AnyAction): Record<string, unknown> | null {
  switch (action.type) {
    case "github.create_issue":
      return { simulated: true, repo: action.payload.repo, labels: action.payload.labels, url: null };
    case "calendar.create_event":
      return { simulated: true, eventId: `demo-${Date.now()}`, url: null };
    default:
      return null;
  }
}

export function dispatch(action: AnyAction, ctx: Omit<ExecArgs<ActionType>, "payload">) {
  const executor = executors[action.type] as Executor<typeof action.type>;
  return executor({ ...ctx, payload: action.payload as never });
}
