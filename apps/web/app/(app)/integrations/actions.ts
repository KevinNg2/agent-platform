"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, api } from "@/lib/api";

export async function connectGitHub() {
  const { url } = await api<{ url: string }>("/integrations/github/connect", { method: "POST" });
  redirect(url);
}

export async function disconnectGitHub() {
  await api("/integrations/github", { method: "DELETE" });
  revalidatePath("/", "layout");
  redirect("/integrations?github=disconnected");
}

export async function connectGoogle() {
  let url: string;
  try {
    ({ url } = await api<{ url: string }>("/integrations/google/connect", { method: "POST" }));
  } catch (err) {
    if (err instanceof ApiError) redirect(`/integrations?google=error&reason=${encodeURIComponent(err.code)}`);
    throw err;
  }
  redirect(url);
}

export async function disconnectGoogle() {
  await api("/integrations/google", { method: "DELETE" });
  revalidatePath("/", "layout");
  redirect("/integrations?google=disconnected");
}
