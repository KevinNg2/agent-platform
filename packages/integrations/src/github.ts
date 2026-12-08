import { prisma } from "@ap/db";
import type { ActionPayload } from "@ap/shared";
import { ProviderApiError } from "./google";
import { IntegrationAuthError, getAccessToken } from "./tokens";

const BASE = "https://api.github.com";

async function ghFetch(userId: string, path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken(userId, "GITHUB");
  const res = await fetch(path.startsWith("http") ? path : `${BASE}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
      ...init.headers,
    },
  });
  if (res.status === 401) throw new IntegrationAuthError("GITHUB", "GitHub rejected the access token");
  if (!res.ok) throw new ProviderApiError(`GitHub ${res.status}: ${await res.text()}`, res.status);
  return res;
}

async function gh<T>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
  return (await (await ghFetch(userId, path, init)).json()) as T;
}

/** Follows `Link: rel="next"` up to maxPages. `pick` extracts the array from wrapped responses. */
async function ghPaged<T>(
  userId: string,
  path: string,
  maxPages: number,
  pick: (body: any) => T[] = (b) => b,
): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  for (let page = 0; next && page < maxPages; page++) {
    const res = await ghFetch(userId, next);
    out.push(...pick(await res.json()));
    next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get("link") ?? "")?.[1] ?? null;
  }
  return out;
}

/** GitHub login + installation id saved by connectGitHub(). */
export async function getGitHubIdentity(userId: string): Promise<{ login: string; installationId: number | null }> {
  const integration = await prisma.integration.findUnique({
    where: { userId_provider: { userId, provider: "GITHUB" } },
    select: { metadata: true },
  });
  const meta = (integration?.metadata ?? {}) as { login?: string; installationId?: number | null };
  if (!meta.login) throw new IntegrationAuthError("GITHUB", "GitHub is not connected");
  return { login: meta.login, installationId: meta.installationId ?? null };
}

const firstLine = (s: string) => s.split("\n", 1)[0]!.slice(0, 160);
const daysSince = (iso: string, now = Date.now()) => Math.floor((now - new Date(iso).getTime()) / 86_400_000);

// ---------- Repositories ----------

export interface RepoSummary {
  fullName: string;
  private: boolean;
  description: string | null;
  defaultBranch: string;
  pushedAt: string | null;
  openIssuesCount: number;
  archived: boolean;
}

/** Repos the user installed the App on, most recently pushed first. */
export async function listInstalledRepos(userId: string): Promise<RepoSummary[]> {
  const { installationId } = await getGitHubIdentity(userId);
  if (!installationId) return [];
  type R = {
    full_name: string;
    private: boolean;
    description: string | null;
    default_branch: string;
    pushed_at: string | null;
    open_issues_count: number;
    archived: boolean;
  };
  const repos = await ghPaged<R>(userId, `/user/installations/${installationId}/repositories?per_page=100`, 5, (b) => b.repositories);
  return repos
    .map((r) => ({
      fullName: r.full_name,
      private: r.private,
      description: r.description,
      defaultBranch: r.default_branch,
      pushedAt: r.pushed_at,
      openIssuesCount: r.open_issues_count,
      archived: r.archived,
    }))
    .sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
}

// ---------- Activity ----------

export interface RepoActivity {
  repo: string;
  commits: { sha: string; message: string; date: string; url: string }[];
  pullRequests: {
    number: number;
    title: string;
    state: "open" | "closed" | "merged";
    draft: boolean;
    author: string;
    updatedAt: string;
    url: string;
  }[];
}

/** Commits by the user on the default branch, plus PRs updated, since `since`. */
export async function getRepoActivity(userId: string, repo: string, since: Date): Promise<RepoActivity> {
  const { login } = await getGitHubIdentity(userId);
  const sinceIso = since.toISOString();

  type C = { sha: string; html_url: string; commit: { message: string; author: { date: string } | null } };
  type P = {
    number: number;
    title: string;
    state: "open" | "closed";
    merged_at: string | null;
    draft: boolean;
    user: { login: string } | null;
    updated_at: string;
    html_url: string;
  };

  const [commits, pulls] = await Promise.all([
    ghPaged<C>(userId, `/repos/${repo}/commits?author=${encodeURIComponent(login)}&since=${sinceIso}&per_page=100`, 2).catch(
      (err) => {
        // 409 = empty repository
        if (err instanceof ProviderApiError && err.status === 409) return [];
        throw err;
      },
    ),
    // Sorted by updated desc, so the first page usually covers the window.
    gh<P[]>(userId, `/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=50`),
  ]);

  return {
    repo,
    commits: commits.map((c) => ({
      sha: c.sha.slice(0, 7),
      message: firstLine(c.commit.message),
      date: c.commit.author?.date ?? "",
      url: c.html_url,
    })),
    pullRequests: pulls
      .filter((p) => p.updated_at >= sinceIso)
      .map((p) => ({
        number: p.number,
        title: p.title,
        state: p.merged_at ? "merged" : p.state,
        draft: p.draft,
        author: p.user?.login ?? "unknown",
        updatedAt: p.updated_at,
        url: p.html_url,
      })),
  };
}

// ---------- PR queue (cross-repo, via search) ----------

interface SearchIssue {
  number: number;
  title: string;
  html_url: string;
  repository_url: string;
  created_at: string;
  updated_at: string;
  draft?: boolean;
  user: { login: string } | null;
}

const repoFromUrl = (u: string) => u.replace("https://api.github.com/repos/", "");

async function searchPulls(userId: string, q: string) {
  const res = await gh<{ items: SearchIssue[] }>(
    userId,
    `/search/issues?q=${encodeURIComponent(`${q} is:pr is:open archived:false`)}&sort=updated&order=asc&per_page=50`,
  );
  const now = Date.now();
  return res.items.map((i) => ({
    repo: repoFromUrl(i.repository_url),
    number: i.number,
    title: i.title,
    author: i.user?.login ?? "unknown",
    draft: i.draft ?? false,
    ageDays: daysSince(i.created_at, now),
    daysSinceUpdate: daysSince(i.updated_at, now),
    url: i.html_url,
  }));
}

/** Open PRs the user authored, and open PRs waiting on the user's review. */
export async function getPullRequestQueue(userId: string) {
  const { login } = await getGitHubIdentity(userId);
  const [authored, reviewRequested] = await Promise.all([
    searchPulls(userId, `author:${login}`),
    searchPulls(userId, `review-requested:${login}`),
  ]);
  return { authored, reviewRequested };
}

// ---------- Issues ----------

export async function listOpenIssues(userId: string, repo: string) {
  type I = { number: number; title: string; html_url: string; created_at: string; labels: { name: string }[]; pull_request?: unknown };
  const issues = await gh<I[]>(userId, `/repos/${repo}/issues?state=open&sort=updated&per_page=50`);
  return issues
    .filter((i) => !i.pull_request) // this endpoint also returns PRs
    .map((i) => ({ number: i.number, title: i.title, labels: i.labels.map((l) => l.name), createdAt: i.created_at, url: i.html_url }));
}

/** Hidden marker so a retried execution can find the issue an earlier attempt created. */
const marker = (key: string) => `<!-- agent-platform:${key} -->`;

export async function createIssue(userId: string, payload: ActionPayload<"github.create_issue">, idempotencyKey: string) {
  const { login } = await getGitHubIdentity(userId);
  type I = { number: number; html_url: string; body: string | null };

  // GitHub has no idempotency keys: check the user's recent issues for our marker first.
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const recent = await gh<I[]>(
    userId,
    `/repos/${payload.repo}/issues?creator=${encodeURIComponent(login)}&state=all&since=${since}&per_page=50`,
  );
  const existing = recent.find((i) => i.body?.includes(marker(idempotencyKey)));
  if (existing) {
    // A previous attempt may have crashed before labeling; adding labels is idempotent.
    const labeled = await applyIssueLabels(userId, payload.repo, existing.number, payload.labels);
    return { number: existing.number, url: existing.html_url, ...labeled };
  }

  const issue = await gh<I>(userId, `/repos/${payload.repo}/issues`, {
    method: "POST",
    body: JSON.stringify({
      title: payload.title,
      body: `${payload.body}\n\n${marker(idempotencyKey)}`.trim(),
    }),
  });
  const labeled = await applyIssueLabels(userId, payload.repo, issue.number, payload.labels);
  return { number: issue.number, url: issue.html_url, ...labeled };
}

/**
 * Labels passed to "create issue" are silently dropped unless the caller has push access, which
 * this App deliberately lacks (Contents: read-only). The labels endpoint needs Issues: write.
 * Best effort: a labeling failure must not fail an issue that was already created, but the
 * reason is returned so it lands in the proposal's result instead of disappearing.
 */
export async function applyIssueLabels(
  userId: string,
  repo: string,
  issueNumber: number,
  labels: string[],
): Promise<{ labels: string[]; labelError?: string }> {
  if (labels.length === 0) return { labels: [] };
  try {
    const applied = await gh<{ name: string }[]>(userId, `/repos/${repo}/issues/${issueNumber}/labels`, {
      method: "POST",
      body: JSON.stringify({ labels }),
    });
    return { labels: applied.map((l) => l.name) };
  } catch (err) {
    const hint =
      err instanceof ProviderApiError && err.status === 403
        ? "GitHub App lacks Issues: Read and write permission"
        : err instanceof Error
          ? err.message.slice(0, 200)
          : String(err);
    return { labels: [], labelError: `Labels not applied: ${hint}` };
  }
}
