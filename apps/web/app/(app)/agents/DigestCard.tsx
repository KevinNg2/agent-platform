"use client";

import { useActionState } from "react";
import { sendDigestNow, updateDigest } from "./actions";

const hours = Array.from({ length: 12 }, (_, i) => i + 5); // 5am-4pm
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "am" : "pm"}`;

/** Morning digest settings: one daily summary of everything the agents found, by email and in-app. */
export function DigestCard({ enabled, hour, timezone, demo }: { enabled: boolean; hour: number; timezone: string; demo: boolean }) {
  const [saveState, save, saving] = useActionState(updateDigest, null);
  const [sendState, send, sending] = useActionState(sendDigestNow, null);

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2 style={{ margin: 0 }}>Morning digest</h2>
      <p className="small muted" style={{ marginTop: 4 }}>
        One summary each morning: today&apos;s meetings, tasks due, proposals waiting for you, and what your agents found.
        Built from your agents&apos; latest results, so it costs nothing extra. Skipped on days with nothing to report.
      </p>
      <form action={save} className="row" style={{ flexWrap: "wrap" }}>
        <label className="row" style={{ gap: 6, margin: 0 }}>
          <input type="checkbox" name="digestEnabled" defaultChecked={enabled} style={{ width: "auto" }} disabled={demo} />
          Send daily at
        </label>
        <select name="digestHour" defaultValue={String(hour)} style={{ width: 120 }} disabled={demo} aria-label="Digest time">
          {hours.map((h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </select>
        <span className="small muted">({timezone})</span>
        <button className="btn primary" disabled={saving || demo}>
          {saving ? "Saving…" : "Save"}
        </button>
        <a className="btn" href="/digest/preview" target="_blank" rel="noreferrer">
          Preview ↗
        </a>
        <button className="btn" formAction={send} disabled={sending || demo}>
          {sending ? "Sending…" : "Send now"}
        </button>
      </form>
      {demo && <div className="small muted" style={{ marginTop: 8 }}>Preview works in the demo; sending is turned off.</div>}
      {[saveState, sendState].map(
        (s, i) => s?.message && <div key={i} className={s.ok ? "ok" : "error"}>{s.message}</div>,
      )}
    </div>
  );
}
