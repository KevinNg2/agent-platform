import { Router } from "express";
import { Prisma, prisma } from "@ap/db";
import { enqueueActionExec } from "@ap/jobs";
import { decideProposalInput, listProposalsQuery, parseAction } from "@ap/shared";
import { currentUser } from "../lib/auth";
import { HttpError, notFound } from "../lib/errors";

export const proposalsRouter = Router();

const withAgent = { run: { select: { agentConfig: { select: { type: true } } } } } as const;

proposalsRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const { status } = listProposalsQuery.parse(req.query);
  const proposals = await prisma.actionProposal.findMany({
    where: { userId: user.id, status: status ?? "PENDING" },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: withAgent,
  });
  res.json({ proposals });
});

proposalsRouter.get("/:id", async (req, res) => {
  const user = currentUser(req);
  const proposal = await prisma.actionProposal.findFirst({
    where: { id: req.params.id, userId: user.id },
    include: withAgent,
  });
  if (!proposal) throw notFound("Proposal");
  res.json({ proposal });
});

/**
 * Approve (optionally with an edited payload) or reject a pending proposal.
 * The PENDING -> APPROVED/REJECTED transition is a conditional update, so double-taps and
 * concurrent decisions from web + mobile can't both win.
 */
proposalsRouter.post("/:id/decision", async (req, res) => {
  const user = currentUser(req);
  const input = decideProposalInput.parse(req.body);
  const id = req.params.id;

  const proposal = await prisma.actionProposal.findFirst({ where: { id, userId: user.id } });
  if (!proposal) throw notFound("Proposal");

  let editedPayload: Prisma.InputJsonValue | undefined;
  if (input.decision === "approve" && input.editedPayload !== undefined) {
    // Throws InvalidActionError -> 400 with field-level issues for the UI.
    editedPayload = parseAction(proposal.actionType, input.editedPayload).payload as Prisma.InputJsonValue;
  }

  const now = new Date();
  const { count } = await prisma.actionProposal.updateMany({
    where: { id, userId: user.id, status: "PENDING", expiresAt: { gt: now } },
    data:
      input.decision === "approve"
        ? { status: "APPROVED", decidedAt: now, editedPayload }
        : { status: "REJECTED", decidedAt: now },
  });

  if (count === 0) {
    if (proposal.status === "PENDING" && proposal.expiresAt <= now) {
      await prisma.actionProposal.update({ where: { id }, data: { status: "EXPIRED" } });
      throw new HttpError(409, "This proposal has expired", "expired");
    }
    throw new HttpError(409, `Proposal already ${proposal.status.toLowerCase()}`, "already_decided");
  }

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      actor: "user",
      action: `proposal.${input.decision === "approve" ? "approved" : "rejected"}`,
      targetType: "ActionProposal",
      targetId: id,
      metadata: {
        edited: editedPayload !== undefined,
        ...(input.decision === "reject" && input.reason ? { reason: input.reason } : {}),
      },
    },
  });

  // If this enqueue fails, the worker's sweep re-enqueues APPROVED proposals.
  if (input.decision === "approve") await enqueueActionExec(id);

  res.json({ proposal: await prisma.actionProposal.findUnique({ where: { id }, include: withAgent }) });
});
