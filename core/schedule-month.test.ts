import { describe, expect, it } from "vitest";
import { scheduleItems, type ScheduleFeed } from "./home-schedule";
import { monthLanes, spanText } from "./schedule-month";

const empty: ScheduleFeed = { opportunities: [], applications: [], interviews: [], offers: [], plans: [] };
const ev = (id: string, title: string, first: string, last: string) => ({
  id,
  title,
  first,
  last,
  start: null,
  end: null,
  note: "",
  role_id: null,
  role_title: null,
  organization: null,
});
const week = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];
const task = (id: string, due: string) => ({ id, plan_id: "p", title: `Task ${id}`, due_on: due, status: "open" });

describe("monthLanes", () => {
  it("lays a range across its days, longest first, and one-day items after", () => {
    const items = scheduleItems({
      ...empty,
      events: [ev("visit", "Family visit", "2026-12-26", "2026-12-28"), ev("training", "Training", "2026-12-21", "2027-01-01")],
      plans: [{ id: "p", title: "Plan", status: "active", tasks: [task("a", "2026-12-22")] }],
    });
    const { bars, hidden } = monthLanes(items, week);
    expect(bars.map((b) => [b.item.title, b.from, b.to, b.lane, b.before, b.after])).toEqual([
      ["Training", 1, 6, 0, false, true],
      ["Family visit", 6, 6, 1, false, true],
      ["Task a", 2, 2, 1, false, false],
    ]);
    expect(hidden).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("marks a range that began in an earlier week", () => {
    const items = scheduleItems({ ...empty, events: [ev("t", "Training", "2026-12-14", "2026-12-22")] });
    expect(monthLanes(items, week).bars.map((b) => [b.from, b.to, b.before, b.after])).toEqual([[0, 2, true, false]]);
  });

  it("counts what does not fit in the lanes, by day", () => {
    const items = scheduleItems({
      ...empty,
      plans: [{ id: "p", title: "Plan", status: "active", tasks: ["a", "b", "c", "d", "e"].map((id) => task(id, "2026-12-23")) }],
    });
    const { bars, hidden } = monthLanes(items, week, 3);
    expect(bars).toHaveLength(3);
    expect(hidden).toEqual([0, 0, 0, 2, 0, 0, 0]);
  });
});

describe("spanText", () => {
  it("says which day of a range this is", () => {
    const items = scheduleItems({ ...empty, events: [ev("t", "Training", "2026-12-21", "2027-01-01")] });
    expect(spanText(items[1]!)).toBe("day 2 of 12");
    expect(spanText(items[0]!, "range")).toBe("Mon, Dec 21 – Fri, Jan 1");
    const [one] = scheduleItems({ ...empty, events: [ev("o", "Visit", "2026-12-21", "2026-12-21")] });
    expect(spanText(one!)).toBe("");
    expect(spanText(one!, "range")).toBe("Mon, Dec 21");
  });
});
