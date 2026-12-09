import { times12h, to12h } from "@ap/shared";
import type { DigestData, DigestTask } from "./compose";

/**
 * Email rendering. Inline styles and simple markup only: email clients (Gmail in particular)
 * strip <style> blocks and ignore most modern CSS. Every value from the DB or an agent is escaped.
 */

export interface RenderedDigest {
  subject: string;
  /** Short line for the in-app notification / push body. */
  preview: string;
  html: string;
  text: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function digestSubject(d: DigestData): string {
  const parts = [
    d.meetings.length ? plural(d.meetings.length, "meeting") : null,
    d.overdueTasks.length + d.dueTodayTasks.length ? plural(d.overdueTasks.length + d.dueTodayTasks.length, "task") + " due" : null,
    d.pending.count ? `${d.pending.count} to approve` : null,
  ].filter(Boolean);
  return parts.length ? `Your morning digest: ${parts.join(", ")}` : "Your morning digest";
}

export function renderDigest(d: DigestData, appUrl: string): RenderedDigest {
  const base = appUrl.replace(/\/$/, "");
  const subject = digestSubject(d);
  const html: string[] = [];
  const text: string[] = [`Your morning digest · ${d.dateLabel}`, ""];

  const section = (title: string, link?: { href: string; label: string }) => {
    html.push(
      `<h2 style="font-size:15px;margin:24px 0 8px;color:#111">${esc(title)}${
        link ? ` <a href="${esc(base + link.href)}" style="font-size:13px;font-weight:normal;color:#4f46e5">${esc(link.label)} &rarr;</a>` : ""
      }</h2>`,
    );
    text.push(title.toUpperCase());
  };
  const list = (items: string[], textItems: string[]) => {
    html.push(`<ul style="margin:0;padding-left:20px">${items.map((i) => `<li style="margin:4px 0">${i}</li>`).join("")}</ul>`);
    text.push(...textItems.map((t) => `- ${t}`), "");
  };
  const muted = (s: string) => `<span style="color:#6b7280">${esc(s)}</span>`;

  if (d.meetings.length || d.calendarFlags.length) {
    section("Today's meetings", { href: "/runs", label: "Full briefing" });
    list(
      d.meetings.map((m) => `<b>${esc(to12h(m.start))}–${esc(to12h(m.end))}</b> ${esc(m.title)}${m.with ? ` ${muted(`· ${m.with}`)}` : ""}`),
      d.meetings.map((m) => `${to12h(m.start)}-${to12h(m.end)} ${m.title}${m.with ? ` (${m.with})` : ""}`),
    );
    if (d.calendarFlags.length) {
      list(
        d.calendarFlags.map((f) => `<span style="color:#b45309">⚠ ${esc(times12h(f))}</span>`),
        d.calendarFlags.map((f) => `Heads up: ${times12h(f)}`),
      );
    }
  }

  const tasks = [...d.overdueTasks.map((t) => ({ t, overdue: true })), ...d.dueTodayTasks.map((t) => ({ t, overdue: false }))];
  if (tasks.length) {
    section("Tasks due", { href: "/tasks", label: "Open tasks" });
    const line = (t: DigestTask, overdue: boolean) =>
      `${esc(t.title)} ${muted(`· P${t.priority}`)}${overdue ? ` <span style="color:#dc2626">· overdue since ${esc(t.due)}</span>` : ""}`;
    list(
      tasks.map(({ t, overdue }) => line(t, overdue)),
      tasks.map(({ t, overdue }) => `${t.title} (P${t.priority}${overdue ? `, overdue since ${t.due}` : ", due today"})`),
    );
  }

  if (d.pending.count) {
    section(`Waiting for your approval (${d.pending.count})`, { href: "/inbox", label: "Review" });
    list(
      d.pending.items.map((p) => `<b>${esc(p.label)}</b> ${muted(`· ${p.agent}`)}<br>${esc(p.rationale)}`),
      d.pending.items.map((p) => `${p.label} (${p.agent}): ${p.rationale}`),
    );
  }

  if (d.githubAttention.length) {
    section("GitHub: needs attention");
    list(
      d.githubAttention.map((g) => `${g.url ? `<a href="${esc(g.url)}" style="color:#4f46e5">${esc(g.title)}</a>` : esc(g.title)} ${muted(`· ${g.reason}`)}`),
      d.githubAttention.map((g) => `${g.title}: ${g.reason}${g.url ? ` ${g.url}` : ""}`),
    );
  }

  if (d.updates.length) {
    section("From your agents", { href: "/runs", label: "Run history" });
    list(
      d.updates.map((u) => `<b>${esc(u.agent)}:</b> ${esc(times12h(u.summary))}`),
      d.updates.map((u) => `${u.agent}: ${times12h(u.summary)}`),
    );
  }

  if (!d.calendarBriefed) {
    html.push(`<p style="color:#6b7280;font-size:13px;margin-top:20px">No calendar briefing ran today. Schedule the Calendar &amp; Meeting Assistant before your digest time to include your meetings.</p>`);
  }

  html.push(
    `<p style="color:#9ca3af;font-size:12px;margin-top:28px;border-top:1px solid #e5e7eb;padding-top:12px">Sent by Agent Platform. Change the time or turn it off on the <a href="${esc(base)}/agents" style="color:#9ca3af">Agents page</a>.</p>`,
  );
  text.push(`Manage the digest: ${base}/agents`);

  const preview = [
    d.meetings.length ? plural(d.meetings.length, "meeting") + " today" : null,
    d.overdueTasks.length ? `${d.overdueTasks.length} overdue` : null,
    d.pending.count ? `${d.pending.count} waiting for approval` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    subject,
    preview: preview || "Your agents' latest updates are ready.",
    html: `<!doctype html><html><body style="margin:0;background:#f9fafb"><div style="max-width:560px;margin:0 auto;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#111;background:#fff"><h1 style="font-size:20px;margin:0">Good morning</h1><div style="color:#6b7280">${esc(d.dateLabel)}</div>${html.join("")}</div></body></html>`,
    text: text.join("\n"),
  };
}
