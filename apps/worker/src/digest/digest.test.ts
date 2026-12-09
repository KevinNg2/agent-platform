import { describe, expect, it } from "vitest";
import { isDigestEmpty, type DigestData } from "./compose";
import { digestSubject, renderDigest } from "./render";
import { isDigestDue, localDayBounds } from "./time";

const LA = "America/Los_Angeles";
// 2026-12-08 is PST (UTC-8).
const at = (localHour: number, minute = 0, day = 8) => new Date(Date.UTC(2026, 11, day, localHour + 8, minute));

describe("isDigestDue", () => {
  const base = { timeZone: LA, digestHour: 7, lastDigestAt: null };

  it("is due from the digest hour until the 3-hour window closes", () => {
    expect(isDigestDue({ ...base, now: at(6, 59) })).toBe(false);
    expect(isDigestDue({ ...base, now: at(7, 0) })).toBe(true);
    expect(isDigestDue({ ...base, now: at(9, 59) })).toBe(true);
    expect(isDigestDue({ ...base, now: at(10, 0) })).toBe(false);
  });

  it("sends once per local day", () => {
    expect(isDigestDue({ ...base, now: at(8), lastDigestAt: at(7, 5) })).toBe(false);
    expect(isDigestDue({ ...base, now: at(7, 0, 9), lastDigestAt: at(7, 5) })).toBe(true);
  });

  it("uses the user's local day, not UTC", () => {
    // 23:00 PST on Dec 7 is already Dec 8 in UTC; a send then doesn't count as Dec 8's digest.
    expect(isDigestDue({ ...base, now: at(7), lastDigestAt: at(23, 0, 7) })).toBe(true);
  });
});

describe("localDayBounds", () => {
  it("returns local midnight to midnight", () => {
    const { start, end } = localDayBounds(at(15), LA);
    expect(start.toISOString()).toBe("2026-12-08T08:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-09T08:00:00.000Z");
  });
});

const empty: DigestData = {
  timeZone: LA,
  dateLabel: "Tuesday, December 8",
  meetings: [],
  calendarFlags: [],
  calendarBriefed: false,
  overdueTasks: [],
  dueTodayTasks: [],
  pending: { count: 0, items: [] },
  updates: [],
  githubAttention: [],
};

const full: DigestData = {
  ...empty,
  calendarBriefed: true,
  meetings: [{ start: "15:00", end: "16:00", title: "Demo <script>alert(1)</script>", with: "just you" }],
  calendarFlags: ['"Standup" overlaps "Design review"'],
  overdueTasks: [{ title: "Write ADR", priority: 1, due: "Dec 5" }],
  dueTodayTasks: [{ title: "Finish README", priority: 2, due: "Dec 8" }],
  pending: { count: 3, items: [{ label: "Create task", rationale: "Follow up on the demo", agent: "Daily Task Manager" }] },
  updates: [{ agent: "GitHub Progress Tracker", summary: "Merged 2 PRs" }],
  githubAttention: [{ title: "#14 Cart refactor", reason: "Stale for 12 days", url: "https://github.com/o/r/pull/14" }],
};

describe("renderDigest", () => {
  it("summarizes counts in the subject", () => {
    expect(digestSubject(full)).toBe("Your morning digest: 1 meeting, 2 tasks due, 3 to approve");
    expect(digestSubject(empty)).toBe("Your morning digest");
  });

  it("escapes agent and user content in the HTML", () => {
    const { html } = renderDigest(full, "https://app.example");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Demo &#60;script&#62;");
  });

  it("links back to the app and includes every section in the text version", () => {
    const { html, text } = renderDigest(full, "https://app.example/");
    expect(html).toContain('href="https://app.example/inbox"');
    for (const s of ["3:00 pm-4:00 pm Demo", "Write ADR (P1, overdue since Dec 5)", "Finish README (P2, due today)", "Create task (Daily Task Manager)", "#14 Cart refactor", "GitHub Progress Tracker: Merged 2 PRs"]) {
      expect(text).toContain(s);
    }
  });

  it("notes when no calendar briefing ran today", () => {
    expect(renderDigest({ ...full, calendarBriefed: false }, "https://app.example").html).toContain("No calendar briefing ran today");
    expect(renderDigest(full, "https://app.example").html).not.toContain("No calendar briefing ran today");
  });
});

describe("isDigestEmpty", () => {
  it("is empty only when there's nothing to report", () => {
    expect(isDigestEmpty(empty)).toBe(true);
    expect(isDigestEmpty({ ...empty, pending: { count: 1, items: [] } })).toBe(false);
  });
});

describe("12-hour times in the digest", () => {
  it("is used for meetings, warnings and agent summaries in the email", () => {
    const { html, text } = renderDigest(
      { ...full, calendarFlags: ['"a" (09:00-09:30) overlaps "b" (09:15-10:00)'], updates: [{ agent: "Task Manager", summary: "Block 20:30-21:00 for email" }] },
      "https://app.example",
    );
    expect(html).toContain("3:00 pm–4:00 pm");
    expect(text).toContain("Heads up: \"a\" (9:00 am-9:30 am) overlaps \"b\" (9:15 am-10:00 am)");
    expect(text).toContain("Block 8:30 pm-9:00 pm for email");
    expect(html).not.toMatch(/\b(15|20):\d\d\b/);
  });
});
