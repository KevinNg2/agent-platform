import type { ActionPayload } from "@ap/shared";
import { IntegrationAuthError, getAccessToken } from "./tokens";

const BASE = "https://www.googleapis.com/calendar/v3";

export class ProviderApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ProviderApiError";
  }
  /** 4xx (other than 429) won't succeed on retry. */
  get retryable() {
    return this.status === 429 || this.status >= 500;
  }
}

async function gcal<T>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken(userId, "GOOGLE_CALENDAR");
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...init.headers },
  });
  if (res.status === 401) throw new IntegrationAuthError("GOOGLE_CALENDAR", "Google rejected the access token");
  if (!res.ok) throw new ProviderApiError(`Google Calendar ${res.status}: ${await res.text()}`, res.status);
  return (await res.json()) as T;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  htmlLink?: string;
}

interface GEvent {
  id: string;
  summary?: string;
  htmlLink?: string;
  status?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}

function toEvent(e: GEvent): CalendarEvent {
  return {
    id: e.id,
    title: e.summary ?? "(no title)",
    start: e.start.dateTime ?? e.start.date ?? "",
    end: e.end.dateTime ?? e.end.date ?? "",
    allDay: !e.start.dateTime,
    htmlLink: e.htmlLink,
  };
}

export async function listEvents(userId: string, timeMin: Date, timeMax: Date, calendarId = "primary") {
  const params = new URLSearchParams({
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });
  const data = await gcal<{ items: GEvent[] }>(userId, `/calendars/${encodeURIComponent(calendarId)}/events?${params}`);
  return data.items.filter((e) => e.status !== "cancelled").map(toEvent);
}

export async function createEvent(
  userId: string,
  payload: ActionPayload<"calendar.create_event">,
  idempotencyKey: string,
) {
  // Google event ids must be base32hex (a-v, 0-9), 5-1024 chars. Deriving it from the
  // proposal's idempotency key makes retries return 409 instead of creating duplicates.
  const eventId = idempotencyKey.toLowerCase().replace(/[^a-v0-9]/g, "").slice(0, 64);
  try {
    const created = await gcal<GEvent>(userId, `/calendars/${encodeURIComponent(payload.calendarId)}/events`, {
      method: "POST",
      body: JSON.stringify({
        id: eventId,
        summary: payload.title,
        description: payload.description ?? undefined,
        start: { dateTime: payload.start },
        end: { dateTime: payload.end },
      }),
    });
    return toEvent(created);
  } catch (err) {
    if (err instanceof ProviderApiError && err.status === 409) {
      // Already created by a previous attempt.
      return toEvent(await gcal<GEvent>(userId, `/calendars/${encodeURIComponent(payload.calendarId)}/events/${eventId}`));
    }
    throw err;
  }
}
