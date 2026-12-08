"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";

export async function resetDemo() {
  await api("/demo/reset", { method: "POST" });
  revalidatePath("/", "layout");
  redirect("/");
}
