"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { createTask, deleteTask, setTaskStatus, updateTask } from "./actions";

function browserOffset(): string {
  const m = -new Date().getTimezoneOffset();
  const sign = m >= 0 ? "+" : "-";
  const abs = Math.abs(m);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

export function NewTaskForm() {
  const [state, action, pending] = useActionState(createTask, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [tz, setTz] = useState("Z");
  useEffect(() => setTz(browserOffset()), []);
  useEffect(() => {
    if (!pending && state === null) formRef.current?.reset();
  }, [pending, state]);

  return (
    <form ref={formRef} action={action} style={{ marginBottom: 12 }}>
      <input type="hidden" name="tzOffset" value={tz} />
      <div className="row">
        <input name="title" placeholder="Add a task…" required maxLength={200} />
        <select name="priority" defaultValue="2" style={{ width: 130 }}>
          <option value="1">P1 · High</option>
          <option value="2">P2 · Normal</option>
          <option value="3">P3 · Low</option>
        </select>
        <input type="date" name="dueDate" style={{ width: 160 }} />
        <button className="btn primary" disabled={pending}>
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      {state?.message && <div className="error">{state.message}</div>}
    </form>
  );
}

export function TaskCheckbox({ id, done }: { id: string; done: boolean }) {
  const [pending, start] = useTransition();
  return (
    <input
      type="checkbox"
      style={{ width: "auto" }}
      checked={done}
      disabled={pending}
      onChange={() => start(() => setTaskStatus(id, done ? "TODO" : "DONE"))}
      aria-label={done ? "Mark as not done" : "Mark as done"}
    />
  );
}

export function DeleteTaskButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button className="btn danger" disabled={pending} onClick={() => start(() => deleteTask(id))} aria-label="Delete task">
      ✕
    </button>
  );
}

export interface TaskRowData {
  id: string;
  title: string;
  notes: string | null;
  priority: number;
  estimateMin: number | null;
  done: boolean;
  source: string;
  /** Formatted for display in the user's timezone, e.g. "Dec 9". */
  dueLabel: string;
  /** YYYY-MM-DD in the user's timezone, for the date input; "" when there's no due date. */
  dueDate: string;
  overdue: boolean;
}

/** One task row. "Edit" swaps the row for an inline form; Escape or Cancel discards changes. */
export function TaskRow({ task }: { task: TaskRowData }) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(updateTask.bind(null, task.id), null);
  const [tz, setTz] = useState("Z");
  useEffect(() => setTz(browserOffset()), []);
  // Close the editor once a save succeeds.
  useEffect(() => {
    if (state?.saved) setEditing(false);
  }, [state]);

  if (editing) {
    return (
      <tr>
        <td colSpan={6}>
          <form action={action} onKeyDown={(e) => e.key === "Escape" && setEditing(false)}>
            <input type="hidden" name="tzOffset" value={tz} />
            <input type="hidden" name="originalDueDate" value={task.dueDate} />
            <div className="row">
              <input name="title" defaultValue={task.title} required maxLength={200} aria-label="Title" autoFocus />
              <select name="priority" defaultValue={String(task.priority)} style={{ width: 130 }} aria-label="Priority">
                <option value="1">P1 · High</option>
                <option value="2">P2 · Normal</option>
                <option value="3">P3 · Low</option>
              </select>
              <input type="date" name="dueDate" defaultValue={task.dueDate} style={{ width: 160 }} aria-label="Due date" />
              <input
                type="number"
                name="estimateMin"
                defaultValue={task.estimateMin ?? ""}
                min={1}
                max={1440}
                placeholder="Est. min"
                style={{ width: 110 }}
                aria-label="Estimate in minutes"
              />
            </div>
            <textarea name="notes" defaultValue={task.notes ?? ""} rows={2} maxLength={5000} placeholder="Notes (optional)" style={{ marginTop: 8 }} aria-label="Notes" />
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn primary" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
              <button type="button" className="btn" onClick={() => setEditing(false)} disabled={pending}>
                Cancel
              </button>
              {state?.message && <span className="error">{state.message}</span>}
            </div>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>
        <TaskCheckbox id={task.id} done={task.done} />
      </td>
      <td style={task.done ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>
        {task.title}
        {task.notes && <div className="small muted">{task.notes}</div>}
      </td>
      <td>
        <span className={`badge ${task.priority === 1 ? "HIGH" : ""}`}>P{task.priority}</span>
      </td>
      <td style={task.overdue ? { color: "var(--high)" } : { color: "var(--muted)" }}>
        {task.dueLabel}
        {task.overdue ? " · overdue" : ""}
      </td>
      <td className="small muted">{task.source}</td>
      <td>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" onClick={() => setEditing(true)} aria-label="Edit task">
            Edit
          </button>
          <DeleteTaskButton id={task.id} />
        </div>
      </td>
    </tr>
  );
}
