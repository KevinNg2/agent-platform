import { to12h } from "@ap/shared";

/**
 * Deterministic schedule math for calendar tools: time-zone-aware free slots and conflict
 * detection. Done in code rather than by the model, which is unreliable at datetime arithmetic.
 */

export interface TimedEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  /** "declined" events don't block time. */
  myResponse?: string | null;
}

interface Interval {
  start: number;
  end: number;
}

const MIN = 60_000;

function parts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year!, mo: +p.month!, d: +p.day!, h: +p.hour!, mi: +p.minute!, s: +p.second! };
}

/** Offset of `timeZone` from UTC at `date`, in ms (e.g. -5h for New York in winter). */
export function tzOffsetMs(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant when the wall clock in `timeZone` reads y-mo-d h:mi (DST-safe). */
export function zonedTime(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - tzOffsetMs(new Date(guess), timeZone);
  // Re-check at the result: the offset can differ across a DST change.
  return new Date(guess - tzOffsetMs(new Date(first), timeZone));
}

/** ISO 8601 in the user's local time with offset, e.g. 2026-12-08T13:00:00-05:00. */
export function toLocalIso(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  const off = Math.round(tzOffsetMs(date, timeZone) / MIN);
  const sign = off < 0 ? "-" : "+";
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

/** Busy intervals from timed, non-declined events, merged and sorted. */
function busyIntervals(events: TimedEvent[]): Interval[] {
  const raw = events
    .filter((e) => !e.allDay && e.myResponse !== "declined")
    .map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) }))
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const i of raw) {
    const last = merged.at(-1);
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else merged.push({ ...i });
  }
  return merged;
}

export interface FreeSlot {
  start: string;
  end: string;
  minutes: number;
}

export interface FreeSlotOptions {
  timeZone: string;
  minMinutes: number;
  /** Working hours, local time. */
  dayStartHour: number;
  dayEndHour: number;
}

/** Free gaps of at least `minMinutes` within working hours on each local day in [from, to). */
export function findFreeSlots(events: TimedEvent[], from: Date, to: Date, opts: FreeSlotOptions): FreeSlot[] {
  const busy = busyIntervals(events);
  const slots: FreeSlot[] = [];

  // Walk local calendar days covering [from, to).
  const first = parts(from, opts.timeZone);
  for (let i = 0; i < 15; i++) {
    const dayStart = zonedTime(first.y, first.mo, first.d + i, opts.dayStartHour, 0, opts.timeZone).getTime();
    const dayEnd = zonedTime(first.y, first.mo, first.d + i, opts.dayEndHour, 0, opts.timeZone).getTime();
    if (dayStart >= to.getTime()) break;

    let cursor = Math.max(dayStart, from.getTime());
    const limit = Math.min(dayEnd, to.getTime());
    for (const b of busy) {
      if (b.end <= cursor) continue;
      if (b.start >= limit) break;
      if (b.start > cursor) pushSlot(cursor, b.start);
      cursor = Math.max(cursor, b.end);
    }
    if (cursor < limit) pushSlot(cursor, limit);
  }
  return slots;

  function pushSlot(start: number, end: number) {
    const minutes = Math.floor((end - start) / MIN);
    if (minutes >= opts.minMinutes) {
      slots.push({ start: toLocalIso(new Date(start), opts.timeZone), end: toLocalIso(new Date(end), opts.timeZone), minutes });
    }
  }
}

export interface ScheduleIssue {
  kind: "conflict" | "long_stretch";
  eventIds: string[];
  detail: string;
}

/**
 * Overlapping events, and runs of meetings with no break of at least `breakMinutes`
 * that last `stretchMinutes` or longer.
 */
export function findScheduleIssues(
  events: TimedEvent[],
  timeZone: string,
  { breakMinutes = 10, stretchMinutes = 180 } = {},
): ScheduleIssue[] {
  const timed = events
    .filter((e) => !e.allDay && e.myResponse !== "declined")
    .map((e) => ({ ...e, s: Date.parse(e.start), e: Date.parse(e.end) }))
    .filter((e) => Number.isFinite(e.s) && Number.isFinite(e.e) && e.e > e.s)
    .sort((a, b) => a.s - b.s);
  // 12-hour local time ("3:00 pm"); the model copies these into the user-facing briefing.
  const time = (ms: number) => to12h(toLocalIso(new Date(ms), timeZone).slice(11, 16));
  const issues: ScheduleIssue[] = [];

  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && timed[j]!.s < timed[i]!.e; j++) {
      const a = timed[i]!;
      const b = timed[j]!;
      issues.push({
        kind: "conflict",
        eventIds: [a.id, b.id],
        detail: `"${a.title}" (${time(a.s)}-${time(a.e)}) overlaps "${b.title}" (${time(b.s)}-${time(b.e)})`,
      });
    }
  }

  let run: typeof timed = [];
  let runEnd = 0;
  const flush = () => {
    if (run.length >= 2 && runEnd - run[0]!.s >= stretchMinutes * MIN) {
      issues.push({
        kind: "long_stretch",
        eventIds: run.map((e) => e.id),
        detail: `${run.length} meetings back to back from ${time(run[0]!.s)} to ${time(runEnd)} with no break of ${breakMinutes}+ minutes`,
      });
    }
  };
  for (const e of timed) {
    if (run.length && e.s - runEnd < breakMinutes * MIN) {
      run.push(e);
      runEnd = Math.max(runEnd, e.e);
    } else {
      flush();
      run = [e];
      runEnd = e.e;
    }
  }
  flush();
  return issues;
}
