import { tool, type RunContext } from "@openai/agents";
import { z } from "zod";
import { google, isConnected } from "@ap/integrations";
import { ctx, type AgentRunContext } from "../context";
import { findFreeSlots, findScheduleIssues } from "../lib/schedule";
import { createProposal } from "../proposals";

const isoDateTime = z.string().describe("ISO 8601 datetime with offset, e.g. 2026-12-08T09:00:00-05:00");
const MAX_RANGE_DAYS = 14;

function parseRange(from: string, to: string): { start: Date; end: Date } | { error: string } {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return { error: "Invalid range: from/to must be ISO datetimes with from < to" };
  }
  if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * 86_400_000) return { error: `Range too large (max ${MAX_RANGE_DAYS} days)` };
  return { start, end };
}

export const getCalendarEvents = tool({
  name: "get_calendar_events",
  description:
    "Get the user's calendar events in a time range (max 14 days), with attendees, descriptions and meeting links. " +
    "Also returns scheduleIssues: overlapping meetings and long back-to-back stretches, computed exactly.",
  parameters: z.object({ from: isoDateTime, to: isoDateTime }),
  async execute({ from, to }, runContext?: RunContext<AgentRunContext>) {
    const { userId, timezone } = ctx(runContext);
    const range = parseRange(from, to);
    if ("error" in range) return range;
    if (!(await isConnected(userId, "GOOGLE_CALENDAR"))) {
      return { connected: false, events: [], note: "Calendar not connected; plan without calendar data." };
    }
    const events = await google.listEvents(userId, range.start, range.end);
    return { connected: true, events, scheduleIssues: findScheduleIssues(events, timezone) };
  },
});

export const findFreeTime = tool({
  name: "find_free_slots",
  description:
    "Find free gaps in the user's calendar within working hours (8:00 am-7:00 pm local), computed exactly from their events. " +
    "Use this before proposing any calendar event instead of working out gaps yourself.",
  parameters: z.object({
    from: isoDateTime,
    to: isoDateTime,
    minMinutes: z.number().int().min(15).max(480).describe("Shortest useful gap, e.g. 30 for prep, 90 for focus work"),
  }),
  async execute({ from, to, minMinutes }, runContext?: RunContext<AgentRunContext>) {
    const { userId, timezone } = ctx(runContext);
    const range = parseRange(from, to);
    if ("error" in range) return range;
    if (!(await isConnected(userId, "GOOGLE_CALENDAR"))) return { connected: false, slots: [] };
    const events = await google.listEvents(userId, range.start, range.end);
    const slots = findFreeSlots(events, range.start, range.end, { timeZone: timezone, minMinutes, dayStartHour: 8, dayEndHour: 19 });
    return { connected: true, timezone, slots };
  },
});

export const proposeCalendarEvent = tool({
  name: "propose_calendar_event",
  description:
    "Propose adding an event (e.g. a focus or prep block) to the user's calendar. Requires approval. " +
    "Rejected if it overlaps an existing event; pick a slot from find_free_slots.",
  parameters: z.object({
    title: z.string(),
    start: isoDateTime,
    end: isoDateTime,
    description: z.string().nullable(),
    rationale: z.string(),
  }),
  async execute({ rationale, ...payload }, runContext?: RunContext<AgentRunContext>) {
    const context = ctx(runContext);
    if (!(await isConnected(context.userId, "GOOGLE_CALENDAR"))) {
      return { ok: false, message: "Calendar not connected; cannot propose events." };
    }
    const range = parseRange(payload.start, payload.end);
    if ("error" in range) return { ok: false, message: range.error };
    // Guard against the model double-booking the user.
    const overlapping = (await google.listEvents(context.userId, range.start, range.end)).filter(
      (e) => !e.allDay && e.myResponse !== "declined" && Date.parse(e.start) < range.end.getTime() && Date.parse(e.end) > range.start.getTime(),
    );
    if (overlapping.length > 0) {
      return { ok: false, message: `Overlaps ${overlapping.map((e) => `"${e.title}"`).join(", ")}. Choose a free slot.` };
    }
    return createProposal(context, "calendar.create_event", payload, rationale);
  },
});
