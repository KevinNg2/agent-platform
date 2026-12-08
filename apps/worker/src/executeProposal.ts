import { UnrecoverableError, type Job } from "bullmq";
import { Prisma, prisma } from "@ap/db";
import { IntegrationAuthError, ProviderApiError } from "@ap/integrations";
import { enqueueNotification, type ActionExecJob } from "@ap/jobs";
import { InvalidActionError, actionDefinitions, isActionType, parseAction } from "@ap/shared";
import { NotFoundError, dispatch, simulateForDemo } from "./executors";
import { logger } from "./logger";

function isRetryable(err: unknown): boolean {
  if (err instanceof InvalidActionError || err instanceof IntegrationAuthError || err instanceof NotFoundError) {
    return false;
  }
  if (err instanceof ProviderApiError) return err.retryable;
  return true; // network errors, DB hiccups, etc.
}

export async function processActionExecJob(job: Job<ActionExecJob>) {
  const { proposalId } = job.data;
  const log = logger.child({ proposalId, jobId: job.id, attempt: job.attemptsMade + 1 });

  // Atomic claim APPROVED -> EXECUTING. Anything else (already executed, rejected) is a no-op.
  const claimed = await prisma.actionProposal.updateMany({
    where: { id: proposalId, status: "APPROVED" },
    data: { status: "EXECUTING" },
  });
  if (claimed.count === 0) {
    log.warn("proposal not in APPROVED state; skipping");
    return;
  }

  const proposal = await prisma.actionProposal.findUniqueOrThrow({
    where: { id: proposalId },
    include: { user: { select: { isDemo: true } } },
  });

  try {
    // Re-validate at execution time: schemas may have changed since the proposal was made.
    const action = parseAction(proposal.actionType, proposal.editedPayload ?? proposal.payload);
    const ctx = { userId: proposal.userId, proposalId, idempotencyKey: proposal.idempotencyKey };
    // Demo account: external side effects (GitHub, Google) are simulated; local task changes are real.
    const result = (proposal.user.isDemo && simulateForDemo(action)) || (await dispatch(action, ctx));

    await prisma.$transaction([
      prisma.actionProposal.update({
        where: { id: proposalId },
        data: { status: "EXECUTED", executedAt: new Date(), result: result as Prisma.InputJsonValue, error: null },
      }),
      prisma.auditLog.create({
        data: {
          userId: proposal.userId,
          actor: "system",
          action: "proposal.executed",
          targetType: "ActionProposal",
          targetId: proposalId,
          metadata: { actionType: proposal.actionType, result } as Prisma.InputJsonValue,
        },
      }),
    ]);
    log.info({ actionType: proposal.actionType }, "action executed");
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const attemptsLeft = job.attemptsMade + 1 < (job.opts.attempts ?? 1);

    if (isRetryable(err) && attemptsLeft) {
      // Release the claim so the retry can re-claim it.
      await prisma.actionProposal.update({ where: { id: proposalId }, data: { status: "APPROVED", error: message } });
      log.warn({ err }, "action failed; will retry");
      throw err;
    }

    await prisma.$transaction([
      prisma.actionProposal.update({ where: { id: proposalId }, data: { status: "FAILED", error: message } }),
      prisma.auditLog.create({
        data: {
          userId: proposal.userId,
          actor: "system",
          action: "proposal.failed",
          targetType: "ActionProposal",
          targetId: proposalId,
          metadata: { actionType: proposal.actionType, error: message },
        },
      }),
    ]);
    const label = isActionType(proposal.actionType) ? actionDefinitions[proposal.actionType].label : proposal.actionType;
    await enqueueNotification({
      userId: proposal.userId,
      kind: "proposal.failed",
      title: `Couldn't complete: ${label}`,
      body:
        err instanceof IntegrationAuthError
          ? "Please reconnect the integration and try again."
          : message.slice(0, 180),
      data: { proposalId },
    });
    log.error({ err }, "action failed permanently");
    throw new UnrecoverableError(message);
  }
}
