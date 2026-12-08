"use server";

import { revalidatePath } from "next/cache";
import { ApiError, api } from "@/lib/api";

export type DecisionResult = { ok: true } | { ok: false; message: string; issues?: { path: (string | number)[]; message: string }[] };

export async function decideProposal(
  id: string,
  decision: "approve" | "reject",
  editedPayload?: unknown,
): Promise<DecisionResult> {
  try {
    await api(`/proposals/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: decision === "approve" ? { decision, ...(editedPayload !== undefined ? { editedPayload } : {}) } : { decision },
    });
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, message: err.message, issues: err.issues };
    throw err;
  }
  revalidatePath("/", "layout"); // nav badge + dashboard + inbox
  return { ok: true };
}
