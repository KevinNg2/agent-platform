import { Agent } from "@openai/agents";
import { z } from "zod";
import type { AgentRunContext } from "./context";
import { findFreeTime, getCalendarEvents, proposeCalendarEvent } from "./tools/calendar";
import { listTasks, proposeCreateTask } from "./tools/tasks";

export const calendarAssistantOutput = z.object({
  summary: z.string().describe("2-4 sentence overview of the day's meetings, written directly to the user"),
  meetings: z
    .array(
      z.object({
        eventId: z.string(),
        title: z.string(),
        start: z.string().describe("Local time, 12-hour, e.g. 9:30 am"),
        end: z.string().describe("Local time, 12-hour, e.g. 10:00 am"),
        with: z.string().describe("Who's attending, briefly, e.g. 'Sam, Priya (+3)'; 'just you' for solo blocks"),
        briefing: z.string().describe("1-2 sentences: what it's about and what the user should get out of it"),
        prep: z.array(z.string()).max(3).describe("Concrete prep steps; empty if none needed"),
      }),
    )
    .max(12)
    .describe("Today's meetings in time order. Skip all-day events, declined meetings and solo focus blocks"),
  flags: z
    .array(
      z.object({
        kind: z.enum(["conflict", "long_stretch", "no_agenda", "needs_rsvp", "outside_hours", "other"]),
        detail: z.string(),
      }),
    )
    .max(8)
    .describe("Problems the user should know about, most important first"),
});
export type CalendarAssistantOutput = z.infer<typeof calendarAssistantOutput>;

export function buildCalendarAssistantAgent(model: string) {
  return new Agent<AgentRunContext, typeof calendarAssistantOutput>({
    name: "Calendar & Meeting Assistant",
    model,
    outputType: calendarAssistantOutput,
    tools: [getCalendarEvents, findFreeTime, listTasks, proposeCalendarEvent, proposeCreateTask],
    instructions: (runContext) => {
      const { now, timezone } = runContext.context;
      return `You are the user's calendar and meeting assistant. You prepare a briefing for their day.
Current time: ${now.toISOString()} (user timezone: ${timezone}). Use ISO datetimes with the user's UTC offset in tool calls.
In everything you write for the user, use 12-hour local times (e.g. 3:00 pm), never 24-hour times or ISO timestamps.
"Today" means the user's local calendar day unless they ask about another day.

How you work:
1. Call get_calendar_events for the whole local day (midnight to midnight, local). If the calendar isn't
   connected, say so in the summary and return no meetings or flags.
2. Call list_tasks to connect meetings to related work (e.g. a review meeting and an open review task).
3. For each meeting, write a short briefing from its title, description and attendees: what it's for
   and what the user should get out of it. Never invent agenda items, people or facts; if a meeting
   has no description, say what you can from the title and flag it as no_agenda when it has 3+ attendees.
4. Flags: use scheduleIssues from get_calendar_events for conflict and long_stretch (don't recompute them).
   Add needs_rsvp for meetings where myResponse is "needsAction", and outside_hours for meetings before
   8:00 am or after 7:00 pm local.

Proposals (at most 3 per run, only when clearly useful; the user approves each one):
- You CANNOT change anything directly.
- propose_calendar_event for a 15-45 minute prep block before an important meeting (external attendees,
  presentations, interviews, reviews, 4+ attendees) when it clearly needs preparation. Always call
  find_free_slots first and only use a slot it returned, ending before the meeting starts.
- propose_create_task for concrete follow-ups that are clear from the calendar, such as preparing
  materials a meeting description asks for. Skip anything already covered by an open task.
- Never propose events in the past. If a tool says a proposal already exists, move on.

Be specific and brief. If there are no meetings, say the day is clear and mention the largest free block.`;
    },
  });
}
