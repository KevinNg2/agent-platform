"use server";

import { revalidatePath } from "next/cache";
import { ApiError, api } from "@/lib/api";

export type TaskFormState = { message?: string; saved?: boolean } | null;

export async function createTask(_prev: TaskFormState, form: FormData): Promise<TaskFormState> {
  const title = String(form.get("title") ?? "").trim();
  if (!title) return { message: "Title is required" };
  const due = String(form.get("dueDate") ?? "");
  const tz = String(form.get("tzOffset") ?? "Z");
  try {
    await api("/tasks", {
      method: "POST",
      body: {
        title,
        priority: Number(form.get("priority") ?? 2),
        // Date input gives YYYY-MM-DD; store end of that day in the browser's offset.
        dueAt: due ? `${due}T17:00:00${tz}` : null,
      },
    });
  } catch (err) {
    if (err instanceof ApiError) return { message: err.message };
    throw err;
  }
  revalidatePath("/", "layout");
  return null;
}

export async function updateTask(id: string, _prev: TaskFormState, form: FormData): Promise<TaskFormState> {
  const title = String(form.get("title") ?? "").trim();
  if (!title) return { message: "Title is required" };
  const due = String(form.get("dueDate") ?? "");
  const originalDue = String(form.get("originalDueDate") ?? "");
  const tz = String(form.get("tzOffset") ?? "Z");
  const estimate = String(form.get("estimateMin") ?? "").trim();
  const notes = String(form.get("notes") ?? "").trim();
  if (estimate && !(Number.isInteger(Number(estimate)) && Number(estimate) > 0 && Number(estimate) <= 1440)) {
    return { message: "Estimate must be a whole number of minutes (1-1440)" };
  }
  try {
    await api(`/tasks/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: {
        title,
        priority: Number(form.get("priority") ?? 2),
        notes: notes || null,
        estimateMin: estimate ? Number(estimate) : null,
        // Only touch dueAt when the date changed, so an exact time set by an agent isn't reset to 17:00.
        ...(due !== originalDue ? { dueAt: due ? `${due}T17:00:00${tz}` : null } : {}),
      },
    });
  } catch (err) {
    if (err instanceof ApiError) return { message: err.message };
    throw err;
  }
  revalidatePath("/", "layout");
  return { saved: true };
}

export async function setTaskStatus(id: string, status: "TODO" | "DONE") {
  await api(`/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: { status } });
  revalidatePath("/", "layout");
}

export async function deleteTask(id: string) {
  await api(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
  revalidatePath("/", "layout");
}
