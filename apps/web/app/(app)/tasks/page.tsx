import { api } from "@/lib/api";
import type { Me, Task } from "@/lib/types";
import { NewTaskForm, TaskRow, type TaskRowData } from "./TaskControls";

export default async function TasksPage() {
  const [open, done, me] = await Promise.all([
    api<{ tasks: Task[] }>("/tasks"),
    api<{ tasks: Task[] }>("/tasks?status=DONE"),
    api<Me>("/me"),
  ]);
  const now = Date.now();
  const timeZone = me.user.timezone;
  const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone });
  // en-CA formats as YYYY-MM-DD, which is what <input type="date"> expects.
  const isoDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  const toRow = (t: Task, canBeOverdue: boolean): TaskRowData => ({
    id: t.id,
    title: t.title,
    notes: t.notes,
    priority: t.priority,
    estimateMin: t.estimateMin,
    done: t.status === "DONE",
    source: t.source ?? "manual",
    dueLabel: t.dueAt ? label.format(new Date(t.dueAt)) : "-",
    dueDate: t.dueAt ? isoDay.format(new Date(t.dueAt)) : "",
    overdue: canBeOverdue && !!t.dueAt && new Date(t.dueAt).getTime() < now,
  });

  return (
    <>
      <h1>Tasks</h1>
      <p className="sub">Your task list. The Daily Task Manager proposes changes to it; you approve them in the inbox.</p>
      <div className="card">
        <NewTaskForm />
        {open.tasks.length === 0 ? (
          <div className="empty">No open tasks.</div>
        ) : (
          <TaskTable rows={open.tasks.map((t) => toRow(t, true))} />
        )}
      </div>
      {done.tasks.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Done</h2>
          <TaskTable rows={done.tasks.slice(0, 20).map((t) => toRow(t, false))} />
        </div>
      )}
    </>
  );
}

function TaskTable({ rows }: { rows: TaskRowData[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th style={{ width: 32 }} />
          <th>Title</th>
          <th>Priority</th>
          <th>Due</th>
          <th>Source</th>
          <th style={{ width: 110 }} />
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <TaskRow key={t.id} task={t} />
        ))}
      </tbody>
    </table>
  );
}
