import { tool, type RunContext } from "@openai/agents";
import { z } from "zod";
import { google, isConnected } from "@ap/integrations";
import { ctx, type AgentRunContext } from "../context";
import { createProposal } from "../proposals";

const isoDateTime = z.string().describe("ISO 8601 datetime with offset, e.g. 2026-12-08T09:00:00-05:00");

export const getCalendarEvents = tool({
  name: "get_calendar_events",
  description: "Get the user's calendar events in a time range (max 14 days). Use this to find free slots.",
  parameters: z.object({ from: isoDateTime, to: isoDateTime }),
  async execute({ from, to }, runContext?: RunContext<AgentRunContext>) {
    const { userId } = ctx(runContext);
    const start = new Date(from);
    const end = new Date(to);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return { error: "Invalid range: from/to must be ISO datetimes with from < to" };
    }
    if (end.getTime() - start.getTime() > 14 * 86_400_000) return { error: "Range too large (max 14 days)" };
    if (!(await isConnected(userId, "GOOGLE_CALENDAR"))) {
      return { connected: false, events: [], note: "Calendar not connected; plan without calendar data." };
    }
    return { connected: true, events: await google.listEvents(userId, start, end) };
  },
});

export const proposeCalendarEvent = tool({
  name: "propose_calendar_event",
  description: "Propose adding an event (e.g. a focus block for a task) to the user's calendar. Requires approval.",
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
    return createProposal(context, "calendar.create_event", payload, rationale);
  },
});
