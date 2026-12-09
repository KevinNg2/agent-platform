/**
 * 12-hour clock formatting, shared by the worker (digest emails), agents (schedule warnings) and
 * the web app (agent text shown in the UI).
 */

/** "15:00" -> "3:00 pm", "08:30" -> "8:30 am". Leaves anything else unchanged. */
export function to12h(time: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return time;
  const h = Number(m[1]);
  if (h > 23) return time;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}

/**
 * Rewrites 24-hour times inside free text (agent summaries, schedule warnings) as 12-hour times.
 * Skips the time part of ISO timestamps ("T17:00:00+00:00"), IP addresses, ports and other
 * digit:digit runs. Ranges like "15:00-16:00" convert both ends.
 */
export function times12h(text: string): string {
  // Not preceded by a digit, colon, "T" (ISO time) or "." (IP address), and not a UTC offset
  // after a full HH:MM:SS ("…T17:00:00-08:00"). Not followed by another digit or ":<digit>" (seconds),
  // but a plain colon after a time is fine ("from 15:00-16:00: demo").
  return text.replace(/(?<![\d:T.])(?<!:\d\d:\d\d[+-])([01]?\d|2[0-3]):([0-5]\d)(?!\d|:\d)/g, (_, h: string, m: string) =>
    to12h(`${h}:${m}`),
  );
}
