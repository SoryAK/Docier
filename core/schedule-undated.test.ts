import { describe, expect, it } from "vitest";
import { scheduleItems, undatedItems, type ScheduleFeed } from "./home-schedule";

const feed: ScheduleFeed = {
  opportunities: [{ id: "o1", title: "Charge Nurse, nights", organization: "Mercy Hospital" }],
  applications: [
    { id: "a1", opportunity_id: "o1", stage: "offer" },
    { id: "a2", opportunity_id: "o1", stage: "accepted" },
  ],
  interviews: [],
  offers: [
    { id: "f1", application_id: "a1", summary: "Charge Nurse, nights", decision_due_at: null },
    { id: "f2", application_id: "a1", summary: "Dated", decision_due_at: "2026-12-17" },
    { id: "f3", application_id: "a2", summary: "Already decided", decision_due_at: null },
  ],
  plans: [
    {
      id: "p1",
      title: "Job search plan",
      status: "active",
      tasks: [
        { id: "t1", plan_id: "p1", title: "Ask about the night differential", due_on: null, status: "todo" },
        { id: "t2", plan_id: "p1", title: "Dated", due_on: "2026-12-18", status: "todo" },
        { id: "t3", plan_id: "p1", title: "Finished", due_on: null, status: "done" },
      ],
    },
    { id: "p2", title: "Old plan", status: "completed", tasks: [{ id: "t4", plan_id: "p2", title: "From a finished plan", due_on: null, status: "todo" }] },
  ],
};

describe("Tasks and offers with no date", () => {
  it("lists open offers and every task with no date, done ones marked, so they can still be opened, changed and removed", () => {
    const items = undatedItems(feed);
    expect(items.map((item) => [item.kind, item.id, item.title, item.day, item.done])).toEqual([
      ["offer", "f1", "Offer decision · Mercy Hospital", "", false],
      ["task", "t1", "Ask about the night differential", "", false],
      ["task", "t3", "Finished", "", true],
    ]);
    expect(items.find((item) => item.kind === "task")?.detail).toBe("Task · Job search plan");
  });

  it("leaves them off the calendar, which lists only dated ones", () => {
    expect(scheduleItems(feed).map((item) => item.id).sort()).toEqual(["f2", "t2"]);
  });
});
