"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { createTask, deleteTask, setTaskStatus } from "./actions";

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
