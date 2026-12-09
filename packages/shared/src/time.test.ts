import { describe, expect, it } from "vitest";
import { times12h, to12h } from "./time";

describe("12-hour times", () => {
  it("converts HH:MM", () => {
    expect(to12h("00:15")).toBe("12:15 am");
    expect(to12h("08:30")).toBe("8:30 am");
    expect(to12h("12:00")).toBe("12:00 pm");
    expect(to12h("20:30")).toBe("8:30 pm");
    expect(to12h("not a time")).toBe("not a time");
  });

  it("rewrites times in free text but not timestamps or ports", () => {
    expect(times12h('"demo" (15:00-16:00) overlaps "demo 2" (15:30-16:30)')).toBe('"demo" (3:00 pm-4:00 pm) overlaps "demo 2" (3:30 pm-4:30 pm)');
    expect(times12h("block 17:00–17:30 UTC")).toBe("block 5:00 pm–5:30 pm UTC");
    expect(times12h("scheduledAt 2026-12-08T17:00:00+00:00")).toBe("scheduledAt 2026-12-08T17:00:00+00:00");
    expect(times12h("start 2026-12-08T09:30:00-08:00")).toBe("start 2026-12-08T09:30:00-08:00");
    expect(times12h("see http://localhost:3000 or 127.0.0.1:4000")).toBe("see http://localhost:3000 or 127.0.0.1:4000");
  });

  it("converts a time followed by punctuation, including a colon", () => {
    // The real summary that slipped through: "…all from 15:00–16:00: “demo”, …"
    expect(times12h("all from 15:00–16:00: “demo”, “demo 2”")).toBe("all from 3:00 pm–4:00 pm: “demo”, “demo 2”");
    expect(times12h("ends at 16:00.")).toBe("ends at 4:00 pm.");
    expect(times12h("(09:30), then 13:15; done")).toBe("(9:30 am), then 1:15 pm; done");
  });

  it("still leaves seconds-bearing times alone", () => {
    expect(times12h("logged at 17:00:05")).toBe("logged at 17:00:05");
  });
});
