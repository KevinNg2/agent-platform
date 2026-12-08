import { randomUUID } from "node:crypto";
import { Prisma, prisma } from "@ap/db";

/**
 * Sample data for the shared demo account. Everything is relative to "now" so the demo always
 * looks fresh: pending proposals haven't expired, runs happened "this morning", etc.
 * Payloads must satisfy the action schemas in packages/shared, because approving one runs the
 * real (demo-sandboxed) executor, which re-validates them.
 */

const TZ_OFFSET = "-05:00"; // America/New_York in winter; matches the demo user's timezone
const H = 3600_000;

/** ISO datetime N days from today at a local wall-clock time, with an explicit offset. */
function localAt(daysFromToday: number, hour: number, minute = 0): string {
  const d = new Date(Date.now() - 5 * H + daysFromToday * 24 * H); // shift so the date is local
  const ymd = d.toISOString().slice(0, 10);
  return `${ymd}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00${TZ_OFFSET}`;
}

const ago = (ms: number) => new Date(Date.now() - ms);
const key = () => `demo-${randomUUID()}`;
const json = (v: unknown) => v as Prisma.InputJsonValue;

export async function seedDemoData(userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Wipe (order respects foreign keys: proposals -> runs).
    await tx.actionProposal.deleteMany({ where: { userId } });
    await tx.agentRun.deleteMany({ where: { userId } });
    await tx.task.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.auditLog.deleteMany({ where: { userId } });
    await tx.integration.deleteMany({ where: { userId } });
    await tx.agentConfig.deleteMany({ where: { userId } });

    await tx.user.update({ where: { id: userId }, data: { timezone: "America/New_York" } });

    // Agents: schedules are display-only; the worker never runs agents for demo users.
    const [taskManager, githubTracker, calendarAssistant] = await Promise.all([
      tx.agentConfig.create({ data: { userId, type: "TASK_MANAGER", schedule: "0 8 * * 1-5", settings: {} } }),
      tx.agentConfig.create({ data: { userId, type: "GITHUB_TRACKER", schedule: "0 17 * * 5", settings: {} } }),
      tx.agentConfig.create({ data: { userId, type: "CALENDAR_ASSISTANT", schedule: "30 7 * * 1-5", settings: {} } }),
    ]);

    await tx.integration.create({
      data: {
        userId,
        provider: "GITHUB",
        status: "ACTIVE",
        externalId: "demo",
        scopes: [],
        metadata: { login: "demo-user", installationId: 1, installationAccount: "demo-user", demo: true },
      },
    });
    await tx.integration.create({
      data: {
        userId,
        provider: "GOOGLE_CALENDAR",
        status: "ACTIVE",
        externalId: "demo",
        scopes: [],
        metadata: { email: "demo-user@example.com", demo: true },
      },
    });

    // Tasks
    const tasks = await Promise.all(
      [
        { title: "Finish portfolio README", priority: 1, dueAt: localAt(1, 17), status: "IN_PROGRESS" as const, estimateMin: 90 },
        { title: "Review Sam's PR on the checkout flow", priority: 2, dueAt: localAt(1, 12), source: "agent:TASK_MANAGER" },
        { title: "Write ADR: proposal/executor split", priority: 2, dueAt: localAt(-3, 17), estimateMin: 60 },
        { title: "Record 2-minute demo video", priority: 3, dueAt: localAt(12, 17), estimateMin: 120 },
        { title: "Set up CI for typecheck and tests", priority: 2, dueAt: localAt(4, 17), estimateMin: 45 },
        { title: "Update resume with agent platform", priority: 3, status: "DONE" as const, completedAt: ago(26 * H) },
      ].map((t) =>
        tx.task.create({
          data: {
            userId,
            title: t.title,
            priority: t.priority,
            dueAt: t.dueAt ? new Date(t.dueAt) : null,
            estimateMin: t.estimateMin ?? null,
            status: t.status ?? "TODO",
            completedAt: t.completedAt ?? null,
            source: t.source ?? "manual",
          },
        }),
      ),
    );
    const overdueAdr = tasks[2]!;

    // Runs
    const ghRun = await tx.agentRun.create({
      data: {
        userId,
        agentConfigId: githubTracker.id,
        trigger: "SCHEDULE",
        status: "SUCCEEDED",
        model: "gpt-5-mini",
        inputTokens: 9120,
        outputTokens: 1340,
        costUsd: 0.00496,
        startedAt: ago(2 * H),
        finishedAt: new Date(ago(2 * H).getTime() + 18_200),
        createdAt: ago(2 * H),
        toolCalls: json([
          { name: "list_repos", arguments: '{"activeWithinDays":7}' },
          { name: "get_repo_activity", arguments: '{"repo":"demo-user/game-store","sinceDays":7}' },
          { name: "get_repo_activity", arguments: '{"repo":"demo-user/portfolio-site","sinceDays":7}' },
          { name: "get_pull_request_queue", arguments: "{}" },
          { name: "list_open_issues", arguments: '{"repo":"demo-user/game-store"}' },
          { name: "propose_github_issue", arguments: '{"repo":"demo-user/game-store","title":"Decide on stalled PR #14 (cart refactor)",...}' },
        ]),
        output: json({
          summary:
            "Solid week: 11 commits across game-store and portfolio-site, and 2 PRs merged. PR #14 in game-store has had no activity for 12 days and is blocking the checkout redesign.",
          highlights: [
            { repo: "demo-user/game-store", text: "Merged #16 (Stripe webhooks) and #17 (order history page); 8 commits." },
            { repo: "demo-user/portfolio-site", text: "Added the projects grid and dark mode; 3 commits." },
          ],
          needsAttention: [
            { kind: "stale_pr", title: "#14 Cart refactor", url: null, reason: "No updates in 12 days; checkout redesign depends on it." },
          ],
        }),
      },
    });

    const tmRun = await tx.agentRun.create({
      data: {
        userId,
        agentConfigId: taskManager.id,
        trigger: "SCHEDULE",
        status: "SUCCEEDED",
        model: "gpt-5-mini",
        inputTokens: 5210,
        outputTokens: 880,
        costUsd: 0.00306,
        startedAt: ago(3 * H),
        finishedAt: new Date(ago(3 * H).getTime() + 9_700),
        createdAt: ago(3 * H),
        toolCalls: json([
          { name: "list_tasks", arguments: '{"status":null,"limit":null}' },
          { name: "get_calendar_events", arguments: `{"from":"${localAt(0, 0)}","to":"${localAt(1, 0)}"}` },
          { name: "propose_calendar_event", arguments: '{"title":"Focus: Finish portfolio README",...}' },
          { name: "propose_update_task", arguments: `{"taskId":"${overdueAdr.id}",...}` },
          { name: "propose_create_task", arguments: '{"title":"Prepare questions for Thursday 1:1",...}' },
        ]),
        output: json({
          summary:
            "Four meetings today with a 2-hour gap after lunch. Finish the portfolio README first; it's due tomorrow. The ADR is 3 days overdue, so I suggested moving it to Thursday.",
          focus: [
            { taskId: tasks[0]!.id, title: "Finish portfolio README", reason: "Due tomorrow, already in progress" },
            { taskId: tasks[1]!.id, title: "Review Sam's PR on the checkout flow", reason: "Unblocks a teammate" },
          ],
        }),
      },
    });

    const calRun = await tx.agentRun.create({
      data: {
        userId,
        agentConfigId: calendarAssistant.id,
        trigger: "MANUAL",
        status: "SUCCEEDED",
        input: { text: "Brief me on tomorrow's meetings" },
        model: "gpt-5-mini",
        inputTokens: 6480,
        outputTokens: 1120,
        costUsd: 0.00386,
        startedAt: ago(1 * H),
        finishedAt: new Date(ago(1 * H).getTime() + 14_300),
        createdAt: ago(1 * H),
        toolCalls: json([
          { name: "get_calendar_events", arguments: `{"from":"${localAt(1, 0)}","to":"${localAt(2, 0)}"}` },
          { name: "list_tasks", arguments: '{"status":null,"limit":null}' },
          { name: "find_free_slots", arguments: `{"from":"${localAt(1, 8)}","to":"${localAt(1, 11)}","minMinutes":30}` },
          { name: "propose_calendar_event", arguments: '{"title":"Prep: Client demo with Acme",...}' },
        ]),
        output: json({
          summary:
            "Four meetings tomorrow, with the Acme client demo at 11:00 as the one that matters most. Standup and design review overlap from 9:30 to 9:45, and the afternoon is clear after 14:00 for the portfolio README.",
          meetings: [
            { eventId: "demo-standup", title: "Team standup", start: "09:15", end: "09:45", with: "Sam, Priya (+4)", briefing: "Daily sync. Mention the README is nearly done and that you're reviewing Sam's checkout PR.", prep: [] },
            { eventId: "demo-design", title: "Design review: checkout flow", start: "09:30", end: "10:15", with: "Priya, Jordan", briefing: "Walkthrough of the new checkout screens. Useful context before you review Sam's PR.", prep: ["Skim the checkout PR so you can connect the design to the code"] },
            { eventId: "demo-acme", title: "Client demo with Acme", start: "11:00", end: "12:00", with: "alex@acme.example (+2)", briefing: "Demo of the order history page to Acme. Goal: confirm the scope for the next milestone.", prep: ["Run through the demo once end to end", "Have the milestone scope doc open"] },
            { eventId: "demo-1on1", title: "1:1 with manager", start: "13:30", end: "14:00", with: "Morgan", briefing: "Weekly 1:1. Good moment to raise the stalled cart refactor PR (#14).", prep: [] },
          ],
          flags: [
            { kind: "conflict", detail: '"Team standup" (09:15-09:45) overlaps "Design review: checkout flow" (09:30-10:15)' },
            { kind: "needs_rsvp", detail: "You haven't responded to the design review invite." },
          ],
        }),
      },
    });

    await tx.agentRun.create({
      data: {
        userId,
        agentConfigId: githubTracker.id,
        trigger: "MANUAL",
        status: "FAILED",
        input: { text: "Review the last 30 days" },
        error: "429 credit_balance_exhausted: You have no credits remaining.",
        startedAt: ago(30 * H),
        finishedAt: new Date(ago(30 * H).getTime() + 6_000),
        createdAt: ago(30 * H),
        toolCalls: json([]),
      },
    });

    // Proposals
    const drafts: Omit<Prisma.ActionProposalCreateManyInput, "idempotencyKey">[] = [
      {
        userId,
        runId: calRun.id,
        actionType: "calendar.create_event",
        risk: "LOW",
        rationale: "The Acme client demo is the most important meeting tomorrow, and you have a free slot right before it.",
        payload: json({
          title: "Prep: Client demo with Acme",
          start: localAt(1, 10, 15),
          end: localAt(1, 10, 45),
          description: "Run through the demo end to end and open the milestone scope doc. Proposed by the Calendar & Meeting Assistant.",
          calendarId: "primary",
        }),
        expiresAt: new Date(Date.now() + 22 * H),
        createdAt: ago(1 * H),
      },
      {
        userId,
        runId: ghRun.id,
        actionType: "github.create_issue",
        risk: "MEDIUM",
        rationale: "PR #14 has had no activity for 12 days and is blocking the checkout redesign.",
        payload: json({
          repo: "demo-user/game-store",
          title: "Decide on stalled PR #14 (cart refactor)",
          body: "PR #14 hasn't been updated in 12 days and the checkout redesign depends on it.\n\n- [ ] Rebase on main\n- [ ] Request a review, or close it and split the work",
          labels: ["follow-up"],
        }),
        expiresAt: new Date(Date.now() + 70 * H),
        createdAt: ago(2 * H),
      },
      {
        userId,
        runId: tmRun.id,
        actionType: "calendar.create_event",
        risk: "LOW",
        rationale: "You have a free 2-hour gap after lunch, and 'Finish portfolio README' is due tomorrow.",
        payload: json({
          title: "Focus: Finish portfolio README",
          start: localAt(1, 13),
          end: localAt(1, 15),
          description: "Focus block proposed by the Daily Task Manager.",
          calendarId: "primary",
        }),
        expiresAt: new Date(Date.now() + 21 * H),
        createdAt: ago(3 * H),
      },
      {
        userId,
        runId: tmRun.id,
        actionType: "task.update",
        risk: "LOW",
        rationale: "This task is 3 days overdue; moving it to Thursday keeps today realistic.",
        payload: json({ taskId: overdueAdr.id, patch: { dueAt: localAt(3, 17), priority: 1 } }),
        expiresAt: new Date(Date.now() + 45 * H),
        createdAt: ago(3 * H),
      },
      {
        userId,
        runId: tmRun.id,
        actionType: "task.create",
        risk: "LOW",
        rationale: "Your Thursday 1:1 has no prep task yet.",
        payload: json({ title: "Prepare questions for Thursday 1:1", priority: 2, dueAt: localAt(3, 9), estimateMin: 20 }),
        expiresAt: new Date(Date.now() + 69 * H),
        createdAt: ago(3 * H),
      },
      {
        userId,
        runId: tmRun.id,
        actionType: "task.create",
        risk: "LOW",
        status: "EXECUTED",
        rationale: "You mentioned reviewing Sam's PR tomorrow.",
        payload: json({ title: "Review Sam's PR on the checkout flow", priority: 2 }),
        result: json({ taskId: tasks[1]!.id }),
        decidedAt: ago(26 * H),
        executedAt: ago(26 * H),
        expiresAt: ago(-46 * H),
        createdAt: ago(27 * H),
      },
    ];
    await tx.actionProposal.createMany({ data: drafts.map((p) => ({ ...p, idempotencyKey: key() })) });

    await tx.notification.create({
      data: {
        userId,
        kind: "proposal.created",
        title: "5 new suggestions to review",
        body: "Your agents ran this morning. Open the inbox to review.",
      },
    });
    await tx.auditLog.create({ data: { userId, actor: "system", action: "demo.seeded" } });
  }, { timeout: 20_000 });
}

/** When the demo data was last (re)seeded, or null if never. */
export async function lastSeededAt(userId: string): Promise<Date | null> {
  const log = await prisma.auditLog.findFirst({
    where: { userId, action: "demo.seeded" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return log?.createdAt ?? null;
}
