import type { Agent } from "@openai/agents";
import type { Provider } from "@ap/db";
import type { AgentType } from "@ap/shared";
import { buildCalendarAssistantAgent } from "./calendarAssistant";
import type { AgentRunContext } from "./context";
import { buildGitHubTrackerAgent } from "./githubTracker";
import { buildTaskManagerAgent } from "./taskManager";

export * from "./context";
export * from "./proposals";
export { taskManagerOutput, type TaskManagerOutput } from "./taskManager";
export { githubTrackerOutput, type GitHubTrackerOutput } from "./githubTracker";
export { calendarAssistantOutput, type CalendarAssistantOutput } from "./calendarAssistant";
export { toLocalIso, zonedTime } from "./lib/schedule";

interface AgentDefinition {
  available: boolean;
  build: (model: string) => Agent<AgentRunContext, any>;
  /** Prompt used for scheduled runs or manual runs without user input. */
  defaultInput: string;
  /** Notification title when a run finishes without proposals. */
  doneTitle: string;
  /** Integration the agent can't work without; runs fail fast (no LLM spend) if it isn't connected. */
  requires?: Provider;
}

export const agentRegistry: Record<AgentType, AgentDefinition> = {
  TASK_MANAGER: {
    available: true,
    build: buildTaskManagerAgent,
    defaultInput: "Plan my day: review my tasks and calendar and propose the most useful changes.",
    doneTitle: "Your plan is ready",
  },
  CALENDAR_ASSISTANT: {
    available: true,
    build: buildCalendarAssistantAgent,
    defaultInput: "Prepare my meeting briefing for today.",
    doneTitle: "Your meeting briefing is ready",
    requires: "GOOGLE_CALENDAR",
  },
  GITHUB_TRACKER: {
    available: true,
    build: buildGitHubTrackerAgent,
    defaultInput: "Summarize my GitHub progress since the last run.",
    doneTitle: "Your GitHub progress report is ready",
    requires: "GITHUB",
  },
};
