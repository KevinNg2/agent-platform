import { Agent } from "@openai/agents";
import { z } from "zod";
import type { AgentRunContext } from "./context";
import { getCalendarEvents, proposeCalendarEvent } from "./tools/calendar";
import { listTasks, proposeCreateTask, proposeUpdateTask } from "./tools/tasks";

export const taskManagerOutput = z.object({
  summary: z.string().describe("2-4 sentence overview of the user's day, written directly to them"),
  focus: z
    .array(z.object({ taskId: z.string().nullable(), title: z.string(), reason: z.string() }))
    .max(5)
    .describe("Top tasks to focus on today, in order"),
});
export type TaskManagerOutput = z.infer<typeof taskManagerOutput>;

export function buildTaskManagerAgent(model: string) {
  return new Agent<AgentRunContext, typeof taskManagerOutput>({
    name: "Daily Task Manager",
    model,
    outputType: taskManagerOutput,
    tools: [listTasks, getCalendarEvents, proposeCreateTask, proposeUpdateTask, proposeCalendarEvent],
    instructions: (runContext) => {
      const { now, timezone } = runContext.context;
      return `You are the user's daily task manager.
Current time: ${now.toISOString()} (user timezone: ${timezone}). Use ISO datetimes with the user's UTC offset in tool calls.
In everything you write for the user, use 12-hour local times (e.g. 3:00 pm), never 24-hour times or ISO timestamps.

How you work:
- Always start by calling list_tasks. Call get_calendar_events for today before suggesting times.
- You CANNOT change anything directly. Every change is a proposal the user approves or rejects,
  so propose only high-value changes (at most 5 per run) with a clear one-sentence rationale.
- Good proposals: reprioritize overdue/urgent tasks, reschedule overdue tasks, block focus time
  in genuine calendar gaps for high-priority tasks, capture tasks the user explicitly mentions.
- Never propose focus blocks that overlap existing events, or outside 8:00 am-7:00 pm local time.
- If a tool says a proposal already exists, move on - do not retry it.
- If the user's request is unclear, do your best with what you have; do not ask questions.

Finish with a short summary and the top focus items for today.`;
    },
  });
}
