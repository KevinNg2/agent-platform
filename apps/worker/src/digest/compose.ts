import { prisma } from "@ap/db";
import { actionDefinitions, type ActionType, type AgentType } from "@ap/shared";
import { localDayBounds } from "./time";

/** Everything the digest shows. Built from data agents already produced; no LLM calls. */
export interface DigestData {
  timeZone: string;
  /** e.g. "Tuesday, December 8" */
  dateLabel: string;
  meetings: { start: string; end: string; title: string; with: string | null }[];
  calendarFlags: string[];
  /** False when no calendar briefing ran today, so "no meetings" would be misleading. */
  calendarBriefed: boolean;
  overdueTasks: DigestTask[];
  dueTodayTasks: DigestTask[];
  pending: { count: number; items: { label: string; rationale: string; agent: string }[] };
  updates: { agent: string; summary: string }[];
  githubAttention: { title: string; reason: string; url: string | null }[];
}

export interface DigestTask {
  title: string;
  priority: number;
  due: string;
}

export const agentLabels: Record<AgentType, string> = {
  TASK_MANAGER: "Daily Task Manager",
  CALENDAR_ASSISTANT: "Calendar & Meeting Assistant",
  GITHUB_TRACKER: "GitHub Progress Tracker",
};

const MAX_TASKS = 6;
const MAX_PENDING = 5;
const DAY = 86_400_000;

interface CalendarOutput {
  meetings?: { start?: string; end?: string; title?: string; with?: string }[];
  flags?: { detail?: string }[];
}
interface GitHubOutput {
  needsAttention?: { title?: string; reason?: string; url?: string | null }[];
}

export function isDigestEmpty(d: DigestData): boolean {
  return (
    d.meetings.length === 0 &&
    d.calendarFlags.length === 0 &&
    d.overdueTasks.length === 0 &&
    d.dueTodayTasks.length === 0 &&
    d.pending.count === 0 &&
    d.updates.length === 0 &&
    d.githubAttention.length === 0
  );
}

export async function composeDigest(userId: string, now = new Date()): Promise<DigestData> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { timezone: true } });
  const timeZone = user.timezone;
  const today = localDayBounds(now, timeZone);
  const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone });

  const [tasks, pendingCount, pending, recentRuns, lastGitHubRun] = await Promise.all([
    prisma.task.findMany({
      where: { userId, status: { in: ["TODO", "IN_PROGRESS"] }, dueAt: { lt: today.end } },
      orderBy: [{ dueAt: "asc" }, { priority: "asc" }],
      take: 50,
      select: { title: true, priority: true, dueAt: true },
    }),
    prisma.actionProposal.count({ where: { userId, status: "PENDING", expiresAt: { gt: now } } }),
    prisma.actionProposal.findMany({
      where: { userId, status: "PENDING", expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
      take: MAX_PENDING,
      select: { actionType: true, rationale: true, run: { select: { agentConfig: { select: { type: true } } } } },
    }),
    prisma.agentRun.findMany({
      where: { userId, status: "SUCCEEDED", createdAt: { gte: new Date(now.getTime() - DAY) } },
      orderBy: { createdAt: "desc" },
      select: { output: true, createdAt: true, agentConfig: { select: { type: true } } },
    }),
    prisma.agentRun.findFirst({
      where: {
        userId,
        status: "SUCCEEDED",
        agentConfig: { type: "GITHUB_TRACKER" },
        createdAt: { gte: new Date(now.getTime() - 7 * DAY) },
      },
      orderBy: { createdAt: "desc" },
      select: { output: true },
    }),
  ]);

  // Latest successful run per agent in the last 24h.
  const latest = new Map<AgentType, (typeof recentRuns)[number]>();
  for (const r of recentRuns) if (!latest.has(r.agentConfig.type)) latest.set(r.agentConfig.type, r);

  // Today's meetings come from a calendar briefing that ran today (local).
  const calendarRun = latest.get("CALENDAR_ASSISTANT");
  const calendarToday = calendarRun && calendarRun.createdAt >= today.start ? (calendarRun.output as CalendarOutput | null) : null;

  const toTask = (t: (typeof tasks)[number]): DigestTask => ({ title: t.title, priority: t.priority, due: dayFmt.format(t.dueAt!) });
  const github = (lastGitHubRun?.output as GitHubOutput | null)?.needsAttention ?? [];

  return {
    timeZone,
    dateLabel: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone }).format(now),
    meetings: (calendarToday?.meetings ?? [])
      .filter((m) => m.title && m.start && m.end)
      .map((m) => ({ start: m.start!, end: m.end!, title: m.title!, with: m.with ?? null })),
    calendarFlags: (calendarToday?.flags ?? []).map((f) => f.detail ?? "").filter(Boolean).slice(0, 4),
    calendarBriefed: Boolean(calendarToday),
    overdueTasks: tasks.filter((t) => t.dueAt! < today.start).slice(0, MAX_TASKS).map(toTask),
    dueTodayTasks: tasks.filter((t) => t.dueAt! >= today.start).slice(0, MAX_TASKS).map(toTask),
    pending: {
      count: pendingCount,
      items: pending.map((p) => ({
        label: actionDefinitions[p.actionType as ActionType]?.label ?? p.actionType,
        rationale: p.rationale,
        agent: agentLabels[p.run.agentConfig.type],
      })),
    },
    updates: [...latest.entries()]
      // The calendar briefing already fills "Today's meetings"; don't repeat its summary.
      .filter(([type]) => !(type === "CALENDAR_ASSISTANT" && calendarToday))
      .map(([type, r]) => ({ agent: agentLabels[type], summary: (r.output as { summary?: string } | null)?.summary ?? "" }))
      .filter((u) => u.summary),
    githubAttention: github
      .filter((g) => g.title)
      .slice(0, 3)
      .map((g) => ({ title: g.title!, reason: g.reason ?? "", url: g.url ?? null })),
  };
}
