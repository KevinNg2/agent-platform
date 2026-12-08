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

export interface CalendarAttendee {
  name: string | null;
  email: string;
  response: "accepted" | "declined" | "tentative" | "needsAction";
  organizer: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  htmlLink?: string;
  /** Trimmed; agendas and notes live here. */
  description: string | null;
  location: string | null;
  meetingLink: string | null;
  /** Other attendees (excluding the user), capped at 15. */
  attendees: CalendarAttendee[];
  attendeeCount: number;
  /** The user's own RSVP; null when they're the only attendee or it's their own event. */
  myResponse: CalendarAttendee["response"] | null;
  recurring: boolean;
}

interface GAttendee {
  email?: string;
  displayName?: string;
  responseStatus?: CalendarAttendee["response"];
  organizer?: boolean;
  self?: boolean;
  resource?: boolean;
}

interface GEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  status?: string;
  recurringEventId?: string;
  attendees?: GAttendee[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}

const MAX_DESCRIPTION = 600;
const MAX_ATTENDEES = 15;

function toEvent(e: GEvent): CalendarEvent {
  const people = (e.attendees ?? []).filter((a) => !a.resource && a.email);
  const others = people.filter((a) => !a.self);
  const me = people.find((a) => a.self);
  const description = e.description?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || null;
  return {
    id: e.id,
    title: e.summary ?? "(no title)",
    start: e.start.dateTime ?? e.start.date ?? "",
    end: e.end.dateTime ?? e.end.date ?? "",
    allDay: !e.start.dateTime,
    htmlLink: e.htmlLink,
    description: description && description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION)}…` : description,
    location: e.location ?? null,
    meetingLink: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null,
    attendees: others.slice(0, MAX_ATTENDEES).map((a) => ({
      name: a.displayName ?? null,
      email: a.email!,
      response: a.responseStatus ?? "needsAction",
      organizer: a.organizer ?? false,
    })),
    attendeeCount: others.length,
    myResponse: others.length > 0 ? (me?.responseStatus ?? null) : null,
    recurring: Boolean(e.recurringEventId),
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
