import { describe, expect, it } from "vitest";
import { InvalidActionError, parseAction } from "./actions";

describe("parseAction", () => {
  it("applies defaults for task.create", () => {
    const action = parseAction("task.create", { title: "Write README" });
    expect(action).toEqual({ type: "task.create", payload: { title: "Write README", priority: 2 } });
  });

  it("rejects unknown action types", () => {
    expect(() => parseAction("email.send", {})).toThrow(InvalidActionError);
  });

  it("rejects calendar events that end before they start", () => {
    expect(() =>
      parseAction("calendar.create_event", {
        title: "Focus",
        start: "2026-12-08T10:00:00Z",
        end: "2026-12-08T09:00:00Z",
      }),
    ).toThrow(/end must be after start/);
  });

  it("rejects empty task patches", () => {
    expect(() => parseAction("task.update", { taskId: "t1", patch: {} })).toThrow(InvalidActionError);
  });

  it("validates github repo format", () => {
    expect(() => parseAction("github.create_issue", { repo: "not a repo", title: "x" })).toThrow(/owner\/name/);
    expect(parseAction("github.create_issue", { repo: "acme/web", title: "x" }).payload).toMatchObject({
      body: "",
      labels: [],
    });
  });
});
