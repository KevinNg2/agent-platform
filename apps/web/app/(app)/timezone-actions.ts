"use server";

import { api } from "@/lib/api";

/** Saves the browser's IANA timezone so schedules and "today" match the user's local day. */
export async function syncTimezone(timezone: string) {
  await api("/me", { method: "PATCH", body: { timezone } });
}
