"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";

export async function connectGitHub() {
  const { url } = await api<{ url: string }>("/integrations/github/connect", { method: "POST" });
  redirect(url);
}

export async function disconnectGitHub() {
  await api("/integrations/github", { method: "DELETE" });
  revalidatePath("/", "layout");
  redirect("/integrations?github=disconnected");
}
