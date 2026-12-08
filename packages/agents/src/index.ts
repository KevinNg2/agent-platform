import type { Agent } from "@openai/agents";
import type { AgentType } from "@ap/shared";
import type { AgentRunContext } from "./context";
import { buildGitHubTrackerAgent } from "./githubTracker";
import { buildTaskManagerAgent } from "./taskManager";

export * from "./context";
export * from "./proposals";
export { taskManagerOutput, type TaskManagerOutput } from "./taskManager";
export { githubTrackerOutput, type GitHubTrackerOutput } from "./githubTracker";

export class AgentNotAvailableError extends Error {
  constructor(type: AgentType) {
    super(`Agent ${type} is not implemented yet`);
    this.name = "AgentNotAvailableError";
  }
}

interface AgentDefinition {
  available: boolean;
  build: (model: string) => Agent<AgentRunContext, any>;
  /** Prompt used for scheduled runs or manual runs without user input. */
  defaultInput: string;
  /** Notification title when a run finishes without proposals. */
  doneTitle: string;
}

const notYet = (type: AgentType): AgentDefinition["build"] => () => {
  throw new AgentNotAvailableError(type);
};

export const agentRegistry: Record<AgentType, AgentDefinition> = {
  TASK_MANAGER: {
    available: true,
    build: buildTaskManagerAgent,
    defaultInput: "Plan my day: review my tasks and calendar and propose the most useful changes.",
    doneTitle: "Your plan is ready",
  },
  // Phase 2 - tools: get_calendar_events, meeting prep context, propose_calendar_event
  CALENDAR_ASSISTANT: {
    available: false,
    build: notYet("CALENDAR_ASSISTANT"),
    defaultInput: "Prepare my meeting briefing for today.",
    doneTitle: "Your meeting briefing is ready",
  },
  GITHUB_TRACKER: {
    available: true,
    build: buildGitHubTrackerAgent,
    defaultInput: "Summarize my GitHub progress since the last run.",
    doneTitle: "Your GitHub progress report is ready",
  },
};
