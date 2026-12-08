import { api } from "@/lib/api";
import type { Me, Task } from "@/lib/types";
import { DeleteTaskButton, NewTaskForm, TaskCheckbox } from "./TaskControls";

export default async function TasksPage() {
  const [open, done, me] = await Promise.all([
    api<{ tasks: Task[] }>("/tasks"),
    api<{ tasks: Task[] }>("/tasks?status=DONE"),
    api<Me>("/me"),
  ]);
  const now = Date.now();
  const due = (t: Task) =>
    t.dueAt
      ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: me.user.timezone }).format(new Date(t.dueAt))
      : "-";

  return (
    <>
      <h1>Tasks</h1>
      <p className="sub">Your task list. The Daily Task Manager proposes changes to it; you approve them in the inbox.</p>
      <div className="card">
        <NewTaskForm />
        {open.tasks.length === 0 ? (
          <div className="empty">No open tasks.</div>
        ) : (
          <TaskTable tasks={open.tasks} due={due} overdue={(t) => !!t.dueAt && new Date(t.dueAt).getTime() < now} />
        )}
      </div>
      {done.tasks.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Done</h2>
          <TaskTable tasks={done.tasks.slice(0, 20)} due={due} overdue={() => false} />
        </div>
      )}
    </>
  );
}

function TaskTable({ tasks, due, overdue }: { tasks: Task[]; due: (t: Task) => string; overdue: (t: Task) => boolean }) {
  return (
    <table>
      <thead>
        <tr>
          <th style={{ width: 32 }} />
          <th>Title</th>
          <th>Priority</th>
          <th>Due</th>
          <th>Source</th>
          <th style={{ width: 48 }} />
        </tr>
      </thead>
      <tbody>
        {tasks.map((t) => (
          <tr key={t.id}>
            <td>
              <TaskCheckbox id={t.id} done={t.status === "DONE"} />
            </td>
            <td style={t.status === "DONE" ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{t.title}</td>
            <td>
              <span className={`badge ${t.priority === 1 ? "HIGH" : ""}`}>P{t.priority}</span>
            </td>
            <td style={overdue(t) ? { color: "var(--high)" } : { color: "var(--muted)" }}>
              {due(t)}
              {overdue(t) ? " · overdue" : ""}
            </td>
            <td className="small muted">{t.source ?? "manual"}</td>
            <td>
              <DeleteTaskButton id={t.id} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
