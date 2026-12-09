import { describe, expect, it } from "vitest";
import { findFreeSlots, findScheduleIssues, toLocalIso, zonedTime, type TimedEvent } from "./schedule";

const NY = "America/New_York";
const ev = (id: string, start: string, end: string, extra: Partial<TimedEvent> = {}): TimedEvent => ({
  id,
  title: id,
  start,
  end,
  allDay: false,
  ...extra,
});
const opts = { timeZone: NY, minMinutes: 30, dayStartHour: 8, dayEndHour: 19 };

describe("zonedTime / toLocalIso", () => {
  it("handles standard time and daylight time", () => {
    expect(zonedTime(2026, 12, 8, 9, 0, NY).toISOString()).toBe("2026-12-08T14:00:00.000Z");
    expect(zonedTime(2026, 7, 8, 9, 0, NY).toISOString()).toBe("2026-07-08T13:00:00.000Z");
    expect(toLocalIso(new Date("2026-12-08T14:00:00Z"), NY)).toBe("2026-12-08T09:00:00-05:00");
  });

  it("is correct on the day DST ends", () => {
    // 2026-11-01: clocks fall back at 02:00 EDT -> 01:00 EST.
    expect(zonedTime(2026, 11, 1, 9, 0, NY).toISOString()).toBe("2026-11-01T14:00:00.000Z");
  });

  it("rolls day overflow into the next month", () => {
    expect(toLocalIso(zonedTime(2026, 12, 32, 8, 0, NY), NY)).toBe("2027-01-01T08:00:00-05:00");
  });
});

describe("findFreeSlots", () => {
  const day = (h: number, m = 0) => toLocalIso(zonedTime(2026, 12, 8, h, m, NY), NY);
  const from = zonedTime(2026, 12, 8, 0, 0, NY);
  const to = zonedTime(2026, 12, 9, 0, 0, NY);

  it("returns gaps inside working hours, merging overlapping events", () => {
    const events = [ev("a", day(9), day(10)), ev("b", day(9, 30), day(11)), ev("c", day(13), day(14))];
    expect(findFreeSlots(events, from, to, opts)).toEqual([
      { start: day(8), end: day(9), minutes: 60 },
      { start: day(11), end: day(13), minutes: 120 },
      { start: day(14), end: day(19), minutes: 300 },
    ]);
  });

  it("ignores declined and all-day events, and drops short gaps", () => {
    const events = [
      ev("declined", day(8), day(19), { myResponse: "declined" }),
      ev("allday", "2026-12-08", "2026-12-09", { allDay: true }),
      ev("a", day(8, 20), day(18, 50)),
    ];
    expect(findFreeSlots(events, from, to, opts)).toEqual([]);
  });

  it("starts from `from` when it's mid-day", () => {
    const slots = findFreeSlots([], zonedTime(2026, 12, 8, 17, 15, NY), to, opts);
    expect(slots).toEqual([{ start: day(17, 15), end: day(19), minutes: 105 }]);
  });

  it("covers multiple days", () => {
    const slots = findFreeSlots([], from, zonedTime(2026, 12, 10, 0, 0, NY), opts);
    expect(slots.map((s) => s.start)).toEqual(["2026-12-08T08:00:00-05:00", "2026-12-09T08:00:00-05:00"]);
  });
});

describe("findScheduleIssues", () => {
  const day = (h: number, m = 0) => toLocalIso(zonedTime(2026, 12, 8, h, m, NY), NY);

  it("flags overlapping events", () => {
    const issues = findScheduleIssues([ev("standup", day(9), day(9, 30)), ev("1:1", day(9, 15), day(10))], NY);
    expect(issues).toEqual([
      { kind: "conflict", eventIds: ["standup", "1:1"], detail: '"standup" (9:00 am-9:30 am) overlaps "1:1" (9:15 am-10:00 am)' },
    ]);
  });

  it("flags 3+ hours of back-to-back meetings, but not when there's a real break", () => {
    const chain = [ev("a", day(9), day(10)), ev("b", day(10, 5), day(11)), ev("c", day(11), day(12))];
    expect(findScheduleIssues(chain, NY)).toEqual([
      { kind: "long_stretch", eventIds: ["a", "b", "c"], detail: "3 meetings back to back from 9:00 am to 12:00 pm with no break of 10+ minutes" },
    ]);
    const withBreak = [ev("a", day(9), day(10)), ev("b", day(10, 30), day(11)), ev("c", day(11), day(12))];
    expect(findScheduleIssues(withBreak, NY)).toEqual([]);
  });

  it("ignores declined meetings", () => {
    const issues = findScheduleIssues([ev("a", day(9), day(10)), ev("b", day(9), day(10), { myResponse: "declined" })], NY);
    expect(issues).toEqual([]);
  });
});
