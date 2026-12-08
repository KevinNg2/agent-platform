"use client";

import { useEffect } from "react";
import { syncTimezone } from "@/app/(app)/timezone-actions";

/**
 * Keeps the account's timezone in sync with the browser's. Accounts start on UTC, which would make
 * schedules fire at the wrong local time and "today" mean the UTC day for the calendar briefing.
 */
export function TimezoneSync({ current }: { current: string }) {
  useEffect(() => {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browser && browser !== current) void syncTimezone(browser).catch(() => undefined);
  }, [current]);
  return null;
}
