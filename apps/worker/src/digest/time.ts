import { toLocalIso, zonedTime } from "@ap/agents";

/** YYYY-MM-DD of `date` in `timeZone`. */
export const localDate = (date: Date, timeZone: string) => toLocalIso(date, timeZone).slice(0, 10);

/** Hour (0-23) of `date` in `timeZone`. */
export const localHour = (date: Date, timeZone: string) => Number(toLocalIso(date, timeZone).slice(11, 13));

/** [start, end) instants of the local calendar day containing `date`. */
export function localDayBounds(date: Date, timeZone: string): { start: Date; end: Date } {
  const [y, mo, d] = localDate(date, timeZone).split("-").map(Number) as [number, number, number];
  return { start: zonedTime(y, mo, d, 0, 0, timeZone), end: zonedTime(y, mo, d + 1, 0, 0, timeZone) };
}

/** How long after digestHour a sleeping server may still send that day's digest. */
export const SEND_WINDOW_HOURS = 3;

/**
 * Due when the local time is within [digestHour, digestHour + 3h) and nothing was sent yet today
 * (local). The window lets a host that was asleep at digestHour still send once it wakes, without
 * sending a "morning" digest late at night.
 */
export function isDigestDue(args: { now: Date; timeZone: string; digestHour: number; lastDigestAt: Date | null }): boolean {
  const hour = localHour(args.now, args.timeZone);
  if (hour < args.digestHour || hour >= args.digestHour + SEND_WINDOW_HOURS) return false;
  return !args.lastDigestAt || localDate(args.lastDigestAt, args.timeZone) !== localDate(args.now, args.timeZone);
}
