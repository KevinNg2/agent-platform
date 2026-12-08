"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DecisionResult } from "./actions";
import { decideProposal } from "./actions";

type FieldKind = "text" | "longtext" | "number" | "boolean" | "json";

const LONG_TEXT_KEYS = new Set(["body", "description", "notes"]);

function kindOf(key: string, value: unknown): FieldKind {
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "string") return LONG_TEXT_KEYS.has(key) || value.length > 80 ? "longtext" : "text";
  return "json"; // objects, arrays, null
}

const toDraft = (kind: FieldKind, v: unknown) =>
  kind === "json" ? JSON.stringify(v, null, 2) : kind === "boolean" ? String(Boolean(v)) : String(v ?? "");

/**
 * Generic editor driven by the payload itself, so every action type in
 * packages/shared/src/actions.ts gets a form for free. The API re-validates edits with the
 * action's Zod schema and returns field-level issues, which are shown inline.
 */
export function ProposalEditor({ id, payload }: { id: string; payload: Record<string, unknown> }) {
  const router = useRouter();
  const fields = Object.entries(payload).map(([key, value]) => ({ key, kind: kindOf(key, value) }));
  const [draft, setDraft] = useState<Record<string, string>>(
    Object.fromEntries(fields.map((f) => [f.key, toDraft(f.kind, payload[f.key])])),
  );
  const [result, setResult] = useState<DecisionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function buildPayload(): { value?: Record<string, unknown>; error?: string } {
    const out: Record<string, unknown> = {};
    for (const { key, kind } of fields) {
      const raw = draft[key] ?? "";
      if (kind === "number") {
        if (Number.isNaN(Number(raw))) return { error: `${key} must be a number` };
        out[key] = Number(raw);
      } else if (kind === "boolean") out[key] = raw === "true";
      else if (kind === "json") {
        try {
          out[key] = JSON.parse(raw);
        } catch {
          return { error: `${key} is not valid JSON` };
        }
      } else out[key] = raw;
    }
    return { value: out };
  }

  const edited = JSON.stringify(buildPayload().value) !== JSON.stringify(payload);

  function submit(decision: "approve" | "reject") {
    setResult(null);
    let editedPayload: Record<string, unknown> | undefined;
    if (decision === "approve" && edited) {
      const built = buildPayload();
      if (built.error) return setResult({ ok: false, message: built.error });
      editedPayload = built.value;
    }
    startTransition(async () => {
      const res = await decideProposal(id, decision, editedPayload);
      setResult(res);
      if (res.ok) router.push("/inbox");
    });
  }

  const issueFor = (key: string) =>
    result && !result.ok ? result.issues?.find((i) => i.path[0] === key)?.message : undefined;

  return (
    <div>
      {fields.map(({ key, kind }) => (
        <div key={key}>
          <label htmlFor={`f-${key}`}>{key}</label>
          {kind === "longtext" || kind === "json" ? (
            <textarea
              id={`f-${key}`}
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              style={kind === "json" ? { fontFamily: "ui-monospace, monospace", fontSize: 12 } : undefined}
            />
          ) : kind === "boolean" ? (
            <select id={`f-${key}`} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}>
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : (
            <input
              id={`f-${key}`}
              type={kind === "number" ? "number" : "text"}
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
          )}
          {issueFor(key) && <div className="small" style={{ color: "var(--high)" }}>{issueFor(key)}</div>}
        </div>
      ))}

      {result && !result.ok && <div className="error">{result.message}</div>}
      {result?.ok && <div className="ok">Done.</div>}

      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn primary" disabled={pending} onClick={() => submit("approve")}>
          {edited ? "Approve with edits" : "Approve"}
        </button>
        {edited && (
          <button
            className="btn"
            disabled={pending}
            onClick={() => setDraft(Object.fromEntries(fields.map((f) => [f.key, toDraft(f.kind, payload[f.key])])))}
          >
            Undo edits
          </button>
        )}
        <button className="btn danger" disabled={pending} onClick={() => submit("reject")}>
          Reject
        </button>
        {pending && <span className="small muted">Saving…</span>}
      </div>
    </div>
  );
}
