import { z } from "zod";

/**
 * The action registry: every side effect an agent can *propose*.
 *
 * Agents never perform writes directly. They create an ActionProposal whose payload
 * must match one of these schemas. After the user approves (optionally editing the
 * payload), the worker's executor re-validates and performs it.
 *
 * This module is browser-safe so web/mobile can render forms + validate edits.
 */

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export interface ActionDefinition<S extends z.ZodType = z.ZodType> {
  label: string;
  description: string;
  risk: RiskLevel;
  /** Proposals expire if not decided within this window. */
  ttlHours: number;
  schema: S;
}

const isoDateTime = z.iso.datetime({ offset: true });
const priority = z.number().int().min(1).max(3);

const taskCreate = z.object({
  title: z.string().min(1).max(200),
  notes: z.string().max(5000).nullish(),
  priority: priority.default(2),
  dueAt: isoDateTime.nullish(),
  estimateMin: z.number().int().positive().max(24 * 60).nullish(),
});

const taskUpdate = z.object({
  taskId: z.string().min(1),
  patch: z
    .object({
      title: z.string().min(1).max(200),
      priority,
      dueAt: isoDateTime.nullable(),
      scheduledAt: isoDateTime.nullable(),
      status: z.enum(["TODO", "IN_PROGRESS", "DONE", "ARCHIVED"]),
    })
    .partial()
    .refine((p) => Object.keys(p).length > 0, "patch must change at least one field"),
});

const calendarCreateEvent = z
  .object({
    title: z.string().min(1).max(200),
    start: isoDateTime,
    end: isoDateTime,
    description: z.string().max(5000).nullish(),
    calendarId: z.string().default("primary"),
  })
  .refine((e) => new Date(e.end) > new Date(e.start), {
    message: "end must be after start",
    path: ["end"],
  });

const githubCreateIssue = z.object({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "expected owner/name"),
  title: z.string().min(1).max(256),
  body: z.string().max(20000).default(""),
  labels: z.array(z.string()).max(10).default([]),
});

export const actionDefinitions = {
  "task.create": {
    label: "Create task",
    description: "Add a new task to your task list.",
    risk: "LOW",
    ttlHours: 72,
    schema: taskCreate,
  },
  "task.update": {
    label: "Update task",
    description: "Change a task's priority, due date, schedule, or status.",
    risk: "LOW",
    ttlHours: 48,
    schema: taskUpdate,
  },
  "calendar.create_event": {
    label: "Create calendar event",
    description: "Add an event (e.g. a focus block) to your Google Calendar.",
    risk: "LOW",
    ttlHours: 24,
    schema: calendarCreateEvent,
  },
  "github.create_issue": {
    label: "Create GitHub issue",
    description: "Open an issue in one of your repositories.",
    risk: "MEDIUM",
    ttlHours: 72,
    schema: githubCreateIssue,
  },
} as const satisfies Record<string, ActionDefinition>;

export type ActionType = keyof typeof actionDefinitions;
export type ActionPayload<T extends ActionType> = z.output<(typeof actionDefinitions)[T]["schema"]>;
export type AnyAction = { [T in ActionType]: { type: T; payload: ActionPayload<T> } }[ActionType];

export const actionTypes = Object.keys(actionDefinitions) as ActionType[];

export function isActionType(value: string): value is ActionType {
  return Object.hasOwn(actionDefinitions, value);
}

export class InvalidActionError extends Error {
  constructor(
    message: string,
    readonly issues?: z.core.$ZodIssue[],
  ) {
    super(message);
    this.name = "InvalidActionError";
  }
}

/** Validate + normalize a payload for a given action type. Throws InvalidActionError. */
export function parseAction(type: string, payload: unknown): AnyAction {
  if (!isActionType(type)) throw new InvalidActionError(`Unknown action type: ${type}`);
  const result = actionDefinitions[type].schema.safeParse(payload);
  if (!result.success) {
    throw new InvalidActionError(
      `Invalid payload for ${type}: ${z.prettifyError(result.error)}`,
      result.error.issues,
    );
  }
  return { type, payload: result.data } as AnyAction;
}
