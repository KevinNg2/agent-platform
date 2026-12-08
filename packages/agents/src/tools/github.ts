import { tool, type RunContext } from "@openai/agents";
import { z } from "zod";
import { github, isConnected } from "@ap/integrations";
import { ctx, type AgentRunContext } from "../context";
import { createProposal } from "../proposals";

const repoName = z.string().describe('Full repository name, "owner/name"');
const NOT_CONNECTED = { connected: false, note: "GitHub is not connected. Tell the user to connect it; do not guess." };

/** Repo arguments come from the model, so check them against what the user actually installed the App on. */
async function findInstalledRepo(userId: string, repo: string) {
  const repos = await github.listInstalledRepos(userId);
  return repos.find((r) => r.fullName.toLowerCase() === repo.toLowerCase()) ?? null;
}

export const listRepos = tool({
  name: "list_repos",
  description:
    "List repositories the user has given access to, most recently pushed first. Use activeWithinDays to focus on active work.",
  parameters: z.object({
    activeWithinDays: z.number().int().min(1).max(365).nullable().describe("Only repos pushed within N days; null = all"),
  }),
  async execute({ activeWithinDays }, runContext?: RunContext<AgentRunContext>) {
    const { userId, now } = ctx(runContext);
    if (!(await isConnected(userId, "GITHUB"))) return NOT_CONNECTED;
    const cutoff = activeWithinDays ? new Date(now.getTime() - activeWithinDays * 86_400_000).toISOString() : null;
    const repos = (await github.listInstalledRepos(userId)).filter(
      (r) => !r.archived && (!cutoff || (r.pushedAt ?? "") >= cutoff),
    );
    return { connected: true, count: repos.length, repos: repos.slice(0, 30) };
  },
});

export const getRepoActivity = tool({
  name: "get_repo_activity",
  description: "Get the user's commits (default branch) and pull requests updated in one repo over the last N days.",
  parameters: z.object({ repo: repoName, sinceDays: z.number().int().min(1).max(30) }),
  async execute({ repo, sinceDays }, runContext?: RunContext<AgentRunContext>) {
    const { userId, now } = ctx(runContext);
    if (!(await isConnected(userId, "GITHUB"))) return NOT_CONNECTED;
    const found = await findInstalledRepo(userId, repo);
    if (!found) return { error: `No access to ${repo}. Call list_repos for valid names.` };
    const activity = await github.getRepoActivity(userId, found.fullName, new Date(now.getTime() - sinceDays * 86_400_000));
    return { ...activity, commits: activity.commits.slice(0, 40), commitCount: activity.commits.length };
  },
});

export const getPullRequestQueue = tool({
  name: "get_pull_request_queue",
  description:
    "Get the user's open pull requests (with age and days since last update) and open PRs where their review is requested.",
  parameters: z.object({}),
  async execute(_args, runContext?: RunContext<AgentRunContext>) {
    const { userId } = ctx(runContext);
    if (!(await isConnected(userId, "GITHUB"))) return NOT_CONNECTED;
    return { connected: true, ...(await github.getPullRequestQueue(userId)) };
  },
});

export const listOpenIssues = tool({
  name: "list_open_issues",
  description: "List open issues in a repo. Always check this before proposing an issue, to avoid duplicates.",
  parameters: z.object({ repo: repoName }),
  async execute({ repo }, runContext?: RunContext<AgentRunContext>) {
    const { userId } = ctx(runContext);
    if (!(await isConnected(userId, "GITHUB"))) return NOT_CONNECTED;
    const found = await findInstalledRepo(userId, repo);
    if (!found) return { error: `No access to ${repo}. Call list_repos for valid names.` };
    return { repo: found.fullName, issues: await github.listOpenIssues(userId, found.fullName) };
  },
});

export const proposeGitHubIssue = tool({
  name: "propose_github_issue",
  description:
    "Propose opening an issue (e.g. to track stalled work or a follow-up). Nothing is created until the user approves.",
  parameters: z.object({
    repo: repoName,
    title: z.string().describe("Specific and actionable, under 80 characters"),
    body: z.string().describe("Markdown. Include context and links to the relevant PRs/commits."),
    labels: z.array(z.string()).max(5),
    rationale: z.string().describe("One sentence explaining why, shown to the user"),
  }),
  async execute({ repo, rationale, ...rest }, runContext?: RunContext<AgentRunContext>) {
    const context = ctx(runContext);
    if (!(await isConnected(context.userId, "GITHUB"))) return { ok: false, message: NOT_CONNECTED.note };
    const found = await findInstalledRepo(context.userId, repo);
    if (!found) return { ok: false, message: `No access to ${repo}. Call list_repos for valid names.` };
    if (found.archived) return { ok: false, message: `${found.fullName} is archived; issues can't be opened.` };

    const normalized = rest.title.trim().toLowerCase();
    const open = await github.listOpenIssues(context.userId, found.fullName);
    const dup = open.find((i) => i.title.trim().toLowerCase() === normalized);
    if (dup) return { ok: false, message: `An open issue with this title already exists: #${dup.number}. Do not propose it.` };

    return createProposal(context, "github.create_issue", { repo: found.fullName, ...rest }, rationale);
  },
});
