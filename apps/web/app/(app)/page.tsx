import Link from "next/link";
import { times12h } from "@ap/shared";
import { api } from "@/lib/api";
import { actionLabel, agentNames, schedulePresets, timeAgo } from "@/lib/format";
import type { AgentConfig, Me, Proposal, Run, Task } from "@/lib/types";

const WEEK_MS = 7 * 86_400_000;

export default async function DashboardPage() {
  const [me, pending, executed, runs, tasks, agents] = await Promise.all([
    api<Me>("/me"),
    api<{ proposals: Proposal[] }>("/proposals"),
    api<{ proposals: Proposal[] }>("/proposals?status=EXECUTED"),
    api<{ runs: Run[] }>("/runs"),
    api<{ tasks: Task[] }>("/tasks"),
    api<{ agents: AgentConfig[] }>("/agents"),
  ]);

  const now = Date.now();
  const weekRuns = runs.runs.filter((r) => now - new Date(r.createdAt).getTime() < WEEK_MS);
  const failed = weekRuns.filter((r) => r.status === "FAILED").length;
  const executedThisWeek = executed.proposals.filter((p) => p.executedAt && now - new Date(p.executedAt).getTime() < WEEK_MS).length;
  const spend = weekRuns.reduce((s, r) => s + Number(r.costUsd ?? 0), 0);
  const briefings = runs.runs.filter((r) => r.status === "SUCCEEDED" && r.output?.summary).slice(0, 3);
  const focus = tasks.tasks.slice(0, 5);
  const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: me.user.timezone }).format(new Date());
  const greeting = Number(hour) < 12 ? "Good Morning" : Number(hour) < 18 ? "Good Afternoon" : "Good Evening";

  return (
    <>
      <h1>{greeting}</h1>
      <p className="sub">
        {new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: me.user.timezone }).format(new Date())}
      </p>

      <div className="grid g4">
        <Stat label="Awaiting approval" value={pending.proposals.length} hint={pending.proposals.length ? "review in the inbox" : "all clear"} />
        <Stat label="Runs (7 days)" value={weekRuns.length} hint={`${failed} failed`} />
        <Stat label="Actions executed" value={executedThisWeek} hint="this week" />
        <Stat label="AI spend (7 days)" value={`$${spend.toFixed(3)}`} hint="from recorded token usage" />
      </div>

      <div className="grid g32" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="row between">
            <h2>Needs your approval</h2>
            <Link href="/inbox">Open inbox →</Link>
          </div>
          {pending.proposals.length === 0 ? (
            <div className="empty">Nothing waiting. Agents will add suggestions here.</div>
          ) : (
            <div className="list">
              {pending.proposals.slice(0, 5).map((p) => (
                <div key={p.id} className="item row between">
                  <div>
                    <div className="row">
                      <b>{actionLabel(p.actionType)}</b>
                      <span className={`badge ${p.risk}`}>{p.risk}</span>
                    </div>
                    <div className="small muted">
                      {agentNames[p.run.agentConfig.type]} · {times12h(p.rationale)}
                    </div>
                  </div>
                  <Link className="btn" href={`/inbox?id=${p.id}`}>
                    Review
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Latest briefings</h2>
          {briefings.length === 0 ? (
            <div className="empty">No completed runs yet.</div>
          ) : (
            <div className="list">
              {briefings.map((r) => (
                <div key={r.id} className="item">
                  <div className="row between">
                    <b>{agentNames[r.agentConfig.type]}</b>
                    <Link className="small" href={`/runs?id=${r.id}`}>
                      {timeAgo(r.createdAt)}
                    </Link>
                  </div>
                  <div style={{ marginTop: 4 }}>{times12h(r.output?.summary ?? "")}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="row between">
            <h2>Open tasks</h2>
            <Link href="/tasks">All tasks →</Link>
          </div>
          {focus.length === 0 ? (
            <div className="empty">No open tasks.</div>
          ) : (
            <div className="list">
              {focus.map((t) => (
                <div key={t.id} className="item row between">
                  <span>{t.title}</span>
                  <span className={`badge ${t.priority === 1 ? "HIGH" : ""}`}>P{t.priority}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <div className="row between">
            <h2>Agents</h2>
            <Link href="/agents">Manage →</Link>
          </div>
          <div className="list">
            {agents.agents.map((a) => (
              <div key={a.id} className="item row between">
                <span>{agentNames[a.type]}</span>
                <span className="muted small">
                  {!a.available
                    ? "Coming soon"
                    : !a.enabled
                      ? "Off"
                      : (schedulePresets.find((s) => s.cron === a.schedule)?.label ?? a.schedule ?? "Manual only")}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="hint">{hint}</div>
    </div>
  );
}
