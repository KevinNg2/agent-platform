import Link from "next/link";
import { times12h } from "@ap/shared";
import { actionDefinitions } from "@ap/shared";
import { api } from "@/lib/api";
import { actionLabel, agentNames, formatDate, timeAgo, timeUntil } from "@/lib/format";
import type { Proposal } from "@/lib/types";
import { ProposalEditor } from "./ProposalEditor";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const [{ proposals }, recent] = await Promise.all([
    api<{ proposals: Proposal[] }>("/proposals"),
    api<{ proposals: Proposal[] }>("/proposals?status=EXECUTED"),
  ]);
  const selected = proposals.find((p) => p.id === id) ?? proposals[0];

  return (
    <>
      <h1>Approval Inbox</h1>
      <p className="sub">Agents never act on their own. Review, edit, then approve or reject.</p>

      {proposals.length === 0 ? (
        <div className="card empty">
          Inbox zero. New suggestions from your agents will show up here.
          <div style={{ marginTop: 12 }}>
            <Link href="/agents" className="btn">
              Run an agent
            </Link>
          </div>
        </div>
      ) : (
        <div className="split">
          <div className="card" style={{ padding: 8 }}>
            {proposals.map((p) => (
              <Link key={p.id} href={`/inbox?id=${p.id}`} className={`pick ${p.id === selected?.id ? "sel" : ""}`} style={{ display: "block", color: "inherit" }}>
                <div className="row between">
                  <b>{actionLabel(p.actionType)}</b>
                  <span className={`badge ${p.risk}`}>{p.risk}</span>
                </div>
                <div className="small muted">
                  {agentNames[p.run.agentConfig.type]} · {timeAgo(p.createdAt)}
                </div>
                <div className="small" style={{ marginTop: 4 }}>
                  {times12h(p.rationale)}
                </div>
              </Link>
            ))}
          </div>

          {selected && (
            <div className="card">
              <div className="row between">
                <h2 style={{ margin: 0 }}>{actionLabel(selected.actionType)}</h2>
                <span className={`badge ${selected.risk}`}>{selected.risk} risk</span>
              </div>
              <p className="muted small">
                Proposed by {agentNames[selected.run.agentConfig.type]} · {timeAgo(selected.createdAt)} · expires in{" "}
                {timeUntil(selected.expiresAt)} ·{" "}
                <Link href={`/runs?id=${selected.runId}`}>view run</Link>
              </p>
              <p className="small muted">{actionDefinitions[selected.actionType]?.description}</p>
              <div className="note" style={{ marginTop: 0 }}>
                <b>Why:</b> {times12h(selected.rationale)}
              </div>
              {/* key resets the editor's draft when switching proposals */}
              <ProposalEditor key={selected.id} id={selected.id} payload={selected.payload} />
            </div>
          )}
        </div>
      )}

      {recent.proposals.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Recently executed</h2>
          <div className="list">
            {recent.proposals.slice(0, 5).map((p) => (
              <div key={p.id} className="item row between">
                <span>
                  <b>{actionLabel(p.actionType)}</b> <span className="muted small">{times12h(p.rationale)}</span>
                </span>
                <span className="row">
                  {p.result?.simulated === true && <span className="badge">Simulated (demo)</span>}
                  {typeof p.result?.url === "string" && (
                    <a href={p.result.url} target="_blank" rel="noreferrer" className="small">
                      Open ↗
                    </a>
                  )}
                  <span className="small muted">{formatDate(p.executedAt)}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
