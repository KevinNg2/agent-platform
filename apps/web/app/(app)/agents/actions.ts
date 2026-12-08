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
