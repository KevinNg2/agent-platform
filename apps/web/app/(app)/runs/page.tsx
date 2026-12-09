import Link from "next/link";
import { times12h } from "@ap/shared";
import { api } from "@/lib/api";
import { actionLabel, agentNames, duration, formatDate, timeAgo, usd } from "@/lib/format";
import type { Run } from "@/lib/types";

export default async function RunsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const { runs } = await api<{ runs: Run[] }>("/runs");
  const selectedId = id ?? runs[0]?.id;
  const detail = selectedId ? (await api<{ run: Run }>(`/runs/${encodeURIComponent(selectedId)}`)).run : null;

  return (
    <>
      <h1>Run History</h1>
      <p className="sub">Each run records its tool calls, tokens, cost and the proposals it created.</p>

      {runs.length === 0 ? (
        <div className="card empty">
          No runs yet. <Link href="/agents">Start one from the Agents page.</Link>
        </div>
      ) : (
        <div className="card" style={{ padding: "0 8px" }}>
          <table>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Trigger</th>
                <th>Status</th>
                <th>When</th>
                <th>Duration</th>
                <th>Tokens</th>
                <th>Cost</th>
                <th>Proposals</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className={r.id === selectedId ? "sel" : ""}>
                  <td>
                    <Link href={`/runs?id=${r.id}`}>{agentNames[r.agentConfig.type]}</Link>
                  </td>
                  <td>
                    <span className="badge">{r.trigger}</span>
                  </td>
                  <td>
                    <span className={`badge ${r.status}`}>{r.status}</span>
                  </td>
                  <td title={formatDate(r.createdAt)}>{timeAgo(r.createdAt)}</td>
                  <td>{duration(r.startedAt, r.finishedAt)}</td>
                  <td>{((r.inputTokens ?? 0) + (r.outputTokens ?? 0)).toLocaleString()}</td>
                  <td>{usd(r.costUsd)}</td>
                  <td>{r._count?.proposals ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && <RunDetail run={detail} />}
    </>
  );
}

function RunDetail({ run }: { run: Run }) {
  const calls = run.toolCalls ?? [];
  const tin = run.inputTokens ?? 0;
  const tout = run.outputTokens ?? 0;
  const { summary, ...rest } = run.output ?? {};

  return (
    <div className="grid g32" style={{ marginTop: 16 }}>
      <div className="card">
        <h2>
          Trace · {agentNames[run.agentConfig.type]} <span className="muted small">{formatDate(run.createdAt)}</span>
        </h2>
        {run.input?.text && (
          <p className="small">
            <b>Instruction:</b> {run.input.text}
          </p>
        )}
        {run.error && <div className="error">{run.error}</div>}
        {calls.length === 0 ? (
          <p className="muted">No tool calls.</p>
        ) : (
          <div className="timeline">
            {calls.map((c, i) => (
              <div key={i} className={`step ${c.name.startsWith("propose") ? "propose" : ""}`}>
                <b>{c.name}</b>
                <div className="small muted" style={{ wordBreak: "break-all" }}>
                  {c.arguments}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Output</h2>
        {summary ? <p>{times12h(String(summary))}</p> : <p className="muted">No output.</p>}
        {Object.keys(rest).length > 0 && (
          <details>
            <summary className="small muted">Structured output</summary>
            <pre>{times12h(JSON.stringify(rest, null, 2))}</pre>
          </details>
        )}
        <label>Tokens (input / output)</label>
        <div className="bar">
          <div style={{ width: `${tin + tout ? (tin / (tin + tout)) * 100 : 0}%` }} />
        </div>
        <div className="small muted">
          {tin.toLocaleString()} in · {tout.toLocaleString()} out · {usd(run.costUsd)} · {run.model ?? "no model"}
        </div>
        {run.proposals && run.proposals.length > 0 && (
          <>
            <label>Proposals</label>
            <div className="list">
              {run.proposals.map((p) => (
                <div key={p.id} className="item row between">
                  <Link href={`/inbox?id=${p.id}`}>{actionLabel(p.actionType)}</Link>
                  <span className={`badge ${p.status}`}>{p.status}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
