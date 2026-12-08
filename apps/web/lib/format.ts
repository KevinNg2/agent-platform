import { actionDefinitions, type ActionType, type AgentType } from "@ap/shared";

export const agentNames: Record<AgentType, string> = {
  TASK_MANAGER: "Daily Task Manager",
  GITHUB_TRACKER: "GitHub Progress Tracker",
  CALENDAR_ASSISTANT: "Calendar & Meeting Assistant",
};

export const actionLabel = (t: ActionType) => actionDefinitions[t]?.label ?? t;

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function timeUntil(iso: string, now = Date.now()): string {
  const m = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (m <= 0) return "expired";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

export function formatDate(iso: string | null, timeZone?: string): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(iso));
}

export function duration(start: string | null, end: string | null): string {
  if (!start || !end) return "-";
  return `${((new Date(end).getTime() - new Date(start).getTime()) / 1000).toFixed(1)}s`;
}

export const usd = (v: string | number | null) => `$${Number(v ?? 0).toFixed(4)}`;

/** Human labels for the cron presets offered in the UI; anything else is shown raw. */
export const schedulePresets: { label: string; cron: string | null }[] = [
  { label: "Off (manual only)", cron: null },
  { label: "Weekdays 8:00am", cron: "0 8 * * 1-5" },
  { label: "Every day 8:00am", cron: "0 8 * * *" },
  { label: "Fridays 5:00pm", cron: "0 17 * * 5" },
  { label: "Mondays 9:00am", cron: "0 9 * * 1" },
];
