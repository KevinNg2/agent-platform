import { createHash } from "node:crypto";
import { Prisma, prisma } from "@ap/db";
import { actionDefinitions, parseAction, type ActionType } from "@ap/shared";
import type { AgentRunContext } from "./context";

/** Stable JSON (sorted keys) so equivalent payloads hash identically. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function idempotencyKeyFor(userId: string, type: ActionType, payload: unknown): string {
  return createHash("sha256").update(`${userId}|${type}|${canonical(payload)}`).digest("hex");
}

export type ProposeResult =
  | { ok: true; proposalId: string; message: string }
  | { ok: false; message: string };

/**
 * The only way agents cause side effects: persist a PENDING proposal for the user to review.
 * Returns a model-readable result (validation errors are returned, not thrown, so the agent can fix them).
 */
export async function createProposal(
  context: AgentRunContext,
  type: ActionType,
  rawPayload: unknown,
  rationale: string,
): Promise<ProposeResult> {
  let action;
  try {
    action = parseAction(type, rawPayload);
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }

  const def = actionDefinitions[type];
  const idempotencyKey = idempotencyKeyFor(context.userId, type, action.payload);

  try {
    const proposal = await prisma.actionProposal.create({
      data: {
        userId: context.userId,
        runId: context.runId,
        actionType: type,
        payload: action.payload as Prisma.InputJsonValue,
        rationale,
        risk: def.risk,
        idempotencyKey,
        expiresAt: new Date(context.now.getTime() + def.ttlHours * 3600_000),
      },
    });
    context.proposalIds.push(proposal.id);
    return { ok: true, proposalId: proposal.id, message: `Proposed "${def.label}". Awaiting user approval.` };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.actionProposal.findUnique({ where: { idempotencyKey }, select: { status: true } });
      return {
        ok: false,
        message: `An identical proposal already exists (status: ${existing?.status}). Do not propose it again.`,
      };
    }
    throw err;
  }
}
