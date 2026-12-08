import { Agent } from "@openai/agents";
import { z } from "zod";
import { prisma } from "@ap/db";
import type { AgentRunContext } from "./context";
import { getPullRequestQueue, getRepoActivity, listOpenIssues, listRepos, proposeGitHubIssue } from "./tools/github";

export const githubTrackerOutput = z.object({
  summary: z.string().describe("2-4 sentence progress report written directly to the user"),
  highlights: z
    .array(z.object({ repo: z.string(), text: z.string().describe("What got done, concretely") }))
    .max(8)
    .describe("Notable progress, most significant first"),
  needsAttention: z
    .array(
      z.object({
        kind: z.enum(["stale_pr", "review_requested", "stalled_repo", "other"]),
        title: z.string(),
        url: z.string().nullable(),
        reason: z.string(),
      }),
    )
    .max(8)
    .describe("Things the user should act on, most urgent first"),
});
export type GitHubTrackerOutput = z.infer<typeof githubTrackerOutput>;

const DEFAULT_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 14;

/** Report window: since the last successful tracker run, clamped to 1..14 days. */
async function reportWindowDays(context: AgentRunContext): Promise<number> {
  const last = await prisma.agentRun.findFirst({
    where: {
      userId: context.userId,
      status: "SUCCEEDED",
      id: { not: context.runId },
      agentConfig: { type: "GITHUB_TRACKER" },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!last) return DEFAULT_WINDOW_DAYS;
  const days = Math.ceil((context.now.getTime() - last.createdAt.getTime()) / 86_400_000);
  return Math.min(Math.max(days, 1), MAX_WINDOW_DAYS);
}

export function buildGitHubTrackerAgent(model: string) {
  return new Agent<AgentRunContext, typeof githubTrackerOutput>({
    name: "GitHub Progress Tracker",
    model,
    outputType: githubTrackerOutput,
    tools: [listRepos, getRepoActivity, getPullRequestQueue, listOpenIssues, proposeGitHubIssue],
    instructions: async (runContext) => {
      const { now, timezone } = runContext.context;
      const days = await reportWindowDays(runContext.context);
      return `You are the user's GitHub progress tracker.
Current time: ${now.toISOString()} (user timezone: ${timezone}).
Report window: the last ${days} day(s).

How you work:
1. Call list_repos with activeWithinDays=${days} to find active repos. If none, say so briefly.
2. Call get_repo_activity for each active repo (at most 6, most recent first) with sinceDays=${days}.
3. Call get_pull_request_queue. A PR is stale if it hasn't been updated in 7+ days.
4. Report concretely: what shipped (merged PRs, meaningful commits), what's in progress,
   and what needs attention (stale PRs, reviews waiting on the user, active repos that went quiet).
   Group related commits into one highlight rather than listing every commit.

Proposals:
- You CANNOT change anything directly. propose_github_issue creates a suggestion the user approves.
- Propose at most 2 issues per run, only for clearly valuable follow-ups (e.g. a stalled PR that
  needs a decision, or work a commit message explicitly marks as TODO/WIP/follow-up).
- Always call list_open_issues for the repo first and skip anything already tracked.
- Never propose issues for repos you did not look at this run, and never for routine progress.
- If a tool says a proposal already exists, move on.

Be specific and brief. Include PR/issue URLs in needsAttention. Never invent activity; if the
tools return nothing, say there was no activity in the window.`;
    },
  });
}
