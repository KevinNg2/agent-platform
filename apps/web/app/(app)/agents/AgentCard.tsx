"use client";

import { useActionState } from "react";
import { agentNames, schedulePresets } from "@/lib/format";
import type { AgentConfig } from "@/lib/types";
import { runAgent, updateAgent } from "./actions";

const requires: Record<AgentConfig["type"], string[]> = {
  TASK_MANAGER: [],
  GITHUB_TRACKER: ["GitHub"],
  CALENDAR_ASSISTANT: ["Google Calendar"],
};

/** Example instructions for a manual run, matching what each agent does. */
const instructionExamples: Record<AgentConfig["type"], string> = {
  TASK_MANAGER: "e.g. Prioritize the overdue tasks",
  GITHUB_TRACKER: "e.g. Focus on my GameStore repo",
  CALENDAR_ASSISTANT: "e.g. Brief me on tomorrow's meetings",
};

export function AgentCard({ agent, missing, demo }: { agent: AgentConfig; missing: string[]; demo: boolean }) {
  const [saveState, save, saving] = useActionState(updateAgent, null);
  const [runState, run, running] = useActionState(runAgent, null);
  const disabled = !agent.available;
  const isPreset = schedulePresets.some((p) => p.cron === agent.schedule);

  return (
    <div className="card">
      <h2 style={{ margin: 0 }}>{agentNames[agent.type]}</h2>
      <p className="muted small">{disabled ? "Coming soon" : agent.enabled ? "On" : "Off"}</p>

      <form action={save}>
        <input type="hidden" name="type" value={agent.type} />
        <label className="row" style={{ color: "var(--ink)" }}>
          <input type="checkbox" name="enabled" defaultChecked={agent.enabled} disabled={disabled} style={{ width: "auto" }} />
          Enabled
        </label>
        <label htmlFor={`s-${agent.type}`}>Schedule</label>
        <select id={`s-${agent.type}`} name="schedule" defaultValue={agent.schedule ?? ""} disabled={disabled}>
          {schedulePresets.map((p) => (
            <option key={p.label} value={p.cron ?? ""}>
              {p.label}
            </option>
          ))}
          {!isPreset && agent.schedule && <option value={agent.schedule}>Custom: {agent.schedule}</option>}
        </select>
        <div className="small muted">Times are in your profile timezone.</div>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn" disabled={disabled || saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          {saveState?.message && <span className={`small ${saveState.ok ? "muted" : ""}`} style={saveState.ok ? undefined : { color: "var(--high)" }}>{saveState.message}</span>}
        </div>
      </form>

      <label>Requires</label>
      <div>
        {requires[agent.type].length === 0 ? (
          <span className="muted small">Nothing</span>
        ) : (
          requires[agent.type].map((r) => (
            <span key={r} className={`badge ${missing.includes(r) ? "FAILED" : "ACTIVE"}`} style={{ marginRight: 4 }}>
              {r} {missing.includes(r) ? "· not connected" : "✓"}
            </span>
          ))
        )}
      </div>

      <form action={run} style={{ marginTop: 8 }}>
        <input type="hidden" name="type" value={agent.type} />
        <label htmlFor={`i-${agent.type}`}>Instruction for a manual run (optional)</label>
        <input id={`i-${agent.type}`} name="input" placeholder={instructionExamples[agent.type]} disabled={disabled} maxLength={4000} />
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={disabled || running || !agent.enabled || demo}>
            {running ? "Starting…" : "Run now"}
          </button>
          {demo && !disabled && <span className="small muted">Runs are off in the demo. See Run history for examples.</span>}
        </div>
        {runState?.message && <div className="error">{runState.message}</div>}
      </form>
    </div>
  );
}
