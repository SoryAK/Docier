import { describe, expect, it } from "vitest";
import { comingUp, filterSchedule, itemsOn, kindsOn, scheduleKinds, scheduleItems, type ScheduleFeed } from "./home-schedule";
import { pickTarget, yearMonths } from "./schedule-periods";

const empty: ScheduleFeed = { opportunities: [], applications: [], interviews: [], offers: [], plans: [] };

const event = (extra: Partial<NonNullable<ScheduleFeed["events"]>[number]> = {}) => ({
  id: "e1",
  title: "Training",
  first: "2026-12-30",
  last: "2027-01-02",
  start: null,
  end: null,
  note: "",
  role_id: "r1",
  role_title: "Technician",
  organization: "Giants Direct",
  ...extra,
});

const shift = {
  id: "s1",
  role_id: "r1",
  day: "2026-12-31",
  start: "19:00",
  end: "07:00",
  name: "Night",
  note: "",
  series_id: null,
  role_title: "Technician",
  organization: "Giants Direct",
  role_current: true,
  series_size: 1,
};

describe("events on Schedule", () => {
  it("puts an event on each of its days, across a month and a year", () => {
    const items = scheduleItems({ ...empty, events: [event()] });
    expect(items.map((i) => [i.kind, i.id, i.day, i.span?.index, i.span?.count])).toEqual([
      ["event", "e1", "2026-12-30", 0, 4],
      ["event", "e1", "2026-12-31", 1, 4],
      ["event", "e1", "2027-01-01", 2, 4],
      ["event", "e1", "2027-01-02", 3, 4],
    ]);
    expect(items[0]).toMatchObject({ title: "Training", detail: "Event · Giants Direct", time: null, parentId: "r1" });
    expect(items[0]!.span).toMatchObject({ first: "2026-12-30", last: "2027-01-02" });
  });

  it("says Event when it has no job, and gives a one-day timed event its times", () => {
    const [call] = scheduleItems({
      ...empty,
      events: [event({ id: "e2", title: "Benefits call", first: "2026-12-17", last: "2026-12-17", start: "13:00", end: "13:30", role_id: null, role_title: null, organization: null })],
    });
    expect(call).toMatchObject({ kind: "event", detail: "Event", time: "13:00", until: "13:30", parentId: "" });
    expect(call!.span).toMatchObject({ index: 0, count: 1 });
  });

  it("lists a range in Coming up once: on its first day, or today while it runs", () => {
    const items = scheduleItems({ ...empty, events: [event()], shifts: [shift] });
    const ahead = comingUp(items, "2026-12-16");
    expect(ahead.days.map((d) => [d.day, d.items.map((i) => i.kind)])).toEqual([
      ["2026-12-30", ["event"]],
      ["2026-12-31", ["shift"]],
    ]);
    const during = comingUp(items, "2027-01-01");
    expect(during.days.map((d) => [d.day, d.items.map((i) => `${i.kind} ${i.span?.index ?? ""}`)])).toEqual([["2027-01-01", ["event 2"]]]);
    expect(comingUp(items, "2027-01-03").days).toEqual([]);
  });

  it("shows every day of a range on the day it is picked, and events first among the kinds", () => {
    const items = scheduleItems({ ...empty, events: [event()], shifts: [shift] });
    expect(itemsOn(items, "2026-12-31").map((i) => i.kind)).toEqual(["event", "shift"]);
    expect(kindsOn(items, "2026-12-31")).toEqual(["event", "shift"]);
  });

  it("filters events on their own, and offers a choice only for kinds that are there", () => {
    const items = scheduleItems({ ...empty, events: [event()], shifts: [shift] });
    expect(filterSchedule(items, { kinds: ["events"], job: "" }).every((i) => i.kind === "event")).toBe(true);
    expect(filterSchedule(items, { kinds: ["rest"], job: "" })).toEqual([]);
    expect(scheduleKinds(items, true).map((f) => f.value)).toEqual(["shifts", "events"]);
    expect(scheduleKinds(scheduleItems({ ...empty, events: [event()] }), true).map((f) => f.value)).toEqual(["events"]);
    const task = { id: "p1", title: "Plan", status: "active", tasks: [{ id: "t1", plan_id: "p1", title: "Send references", due_on: "2026-12-18", status: "open" }] };
    expect(scheduleKinds(scheduleItems({ ...empty, events: [event()], plans: [task] }), false)).toEqual([
      { value: "events", label: "Events" },
      { value: "rest", label: "Tasks" },
    ]);
  });

  it("shades an event's days in the year", () => {
    const items = scheduleItems({ ...empty, events: [event()], shifts: [shift] });
    const dec = yearMonths(2026, items, "2026-12-16")[11]!;
    const day = (d: number) => dec.cells.find((c) => c?.day === `2026-12-${d}`)!;
    expect([day(29).isEvent, day(30).isEvent, day(31).isEvent, day(31).isShift]).toEqual([false, true, true, true]);
    expect(yearMonths(2027, items, "2026-12-16")[0]!.cells.find((c) => c?.day === "2027-01-02")!.isEvent).toBe(true);
  });
});

describe("going straight to a period", () => {
  it("opens the month, the year, or the week that holds the month's first day", () => {
    expect(pickTarget("month", 2031, 3, "2026-12-16")).toBe("2031-04-01");
    expect(pickTarget("year", 2031, 3, "2026-12-16")).toBe("2031-01-01");
    // Apr 1 2031 is a Tuesday: its week starts on Sunday, Mar 30.
    expect(pickTarget("week", 2031, 3, "2026-12-16")).toBe("2031-03-30");
    // Today's month opens on today's week.
    expect(pickTarget("week", 2026, 11, "2026-12-16")).toBe("2026-12-13");
  });
});
