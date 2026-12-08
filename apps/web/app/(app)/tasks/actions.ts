"use server";

import { revalidatePath } from "next/cache";
import { ApiError, api } from "@/lib/api";

export type TaskFormState = { message?: string } | null;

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

export async function setTaskStatus(id: string, status: "TODO" | "DONE") {
  await api(`/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: { status } });
  revalidatePath("/", "layout");
}

export async function deleteTask(id: string) {
  await api(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
  revalidatePath("/", "layout");
}
