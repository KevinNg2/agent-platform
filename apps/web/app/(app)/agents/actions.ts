"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentTypeParam } from "@ap/shared";
import { ApiError, api } from "@/lib/api";
import type { Run } from "@/lib/types";

export type FormState = { ok?: boolean; message?: string } | null;

function errorState(err: unknown): FormState {
  if (err instanceof ApiError) return { ok: false, message: err.message };
  throw err;
}

export async function updateAgent(_prev: FormState, form: FormData): Promise<FormState> {
  const type = agentTypeParam.parse(form.get("type"));
  const schedule = String(form.get("schedule") ?? "").trim();
  try {
    await api(`/agents/${type}`, {
      method: "PATCH",
      body: { enabled: form.get("enabled") === "on", schedule: schedule === "" ? null : schedule },
    });
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

export async function runAgent(_prev: FormState, form: FormData): Promise<FormState> {
  const type = agentTypeParam.parse(form.get("type"));
  const input = String(form.get("input") ?? "").trim();
  let runId: string;
  try {
    const { run } = await api<{ run: Run }>(`/agents/${type}/runs`, {
      method: "POST",
      body: input ? { input } : {},
    });
    runId = run.id;
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/runs");
  redirect(`/runs?id=${runId}`);
}

export async function updateDigest(_prev: FormState, form: FormData): Promise<FormState> {
  try {
    await api("/me", {
      method: "PATCH",
      body: { digestEnabled: form.get("digestEnabled") === "on", digestHour: Number(form.get("digestHour") ?? 7) },
    });
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

type DigestSendResult =
  | { status: "sent"; emailed: boolean; emailError?: string }
  | { status: "skipped"; reason: string };

export async function sendDigestNow(_prev: FormState): Promise<FormState> {
  try {
    const r = await api<DigestSendResult>("/digest/send", { method: "POST" });
    revalidatePath("/", "layout");
    if (r.status === "skipped") return { ok: false, message: `Not sent (${r.reason}).` };
    if (r.emailError) return { ok: false, message: `Saved in the app, but the email failed: ${r.emailError}` };
    return { ok: true, message: r.emailed ? "Sent. Check your inbox." : "Sent in the app. Email isn't set up (RESEND_API_KEY)." };
  } catch (err) {
    return errorState(err);
  }
}
