import { describe, expect, it } from "vitest";

// Runs in a zone that is never UTC, so a zoned time must be converted to show.
// The core-zoned project in vitest.config.ts starts this file in America/New_York.
import {
  comingUp,
  interviewKindLabel,
  itemsOn,
  localDay,
  kindsOn,
  readScheduleDate,
  scheduleItems,
  weekHours,
  filterSchedule,
  shiftClashes,
  clashesFor,
  hasLaterInSeries,
  scheduleJobIds,
  scheduleKinds,
  endsOpenRepeat,
  type ScheduleItem,
  hoursLabel,
  type ScheduleFeed,
} from "./home-schedule";

function feed(over: Partial<ScheduleFeed> = {}): ScheduleFeed {
  return {
    opportunities: [
      { id: "o1", title: "Clinical Nurse Manager", organization: "Jefferson Health" },
      { id: "o2", title: "Charge Nurse, nights", organization: "Mercy Hospital" },
    ],
    applications: [
      { id: "a1", opportunity_id: "o1", stage: "interviewing" },
      { id: "a2", opportunity_id: "o2", stage: "offer" },
    ],
    interviews: [],
    offers: [],
    plans: [],
    ...over,
  };
}

function task(id: string, due_on: string | null, status = "todo", title = id) {
  return { id, plan_id: "p1", title, due_on, status };
}

function plan(tasks: ReturnType<typeof task>[], status = "active") {
  return { id: "p1", title: "Job search plan", status, tasks };
}

function interview(id: string, scheduled_at: string, kind = "interview") {
  return { id, application_id: "a1", kind, scheduled_at, notes: "" };
}

describe("readScheduleDate", () => {
  it("reads plain dates and times", () => {
    expect(readScheduleDate("2026-12-15")).toEqual({ day: "2026-12-15", time: null });
    expect(readScheduleDate("2026-12-15T10:00")).toEqual({ day: "2026-12-15", time: "10:00" });
    expect(readScheduleDate("2026-12-15 10:00:30")?.time).toBe("10:00");
  });

  it("converts a zoned time to the local day", () => {
    expect(new Date(2026, 11, 15, 12).getTimezoneOffset()).toBe(300);
    expect(readScheduleDate("2026-12-16T03:30:00Z")).toEqual({ day: "2026-12-15", time: "22:30" });
    expect(readScheduleDate("2026-12-15T23:30:00+0200")).toEqual({ day: "2026-12-15", time: "16:30" });
    expect(readScheduleDate("2026-12-15T20:00:00-08:00")).toEqual({ day: "2026-12-15", time: "23:00" });
    expect(readScheduleDate("2026-12-15T09:00:00+05:30")).toEqual({ day: "2026-12-14", time: "22:30" });
  });

  it("skips impossible dates", () => {
    for (const v of ["2026-02-30", "2026-13-01", "2026-12-15T25:00", "next Tuesday", "", null]) {
      expect(readScheduleDate(v)).toBeNull();
    }
  });
});

describe("scheduleItems", () => {
  it("makes items from interviews, offers and tasks", () => {
    const items = scheduleItems(
      feed({
        interviews: [interview("i1", "2026-12-15T10:00", "panel"), { ...interview("i2", "2026-12-16T10:00"), kind: "interview" }],
        offers: [{ id: "f1", application_id: "a2", summary: "Charge Nurse, nights", decision_due_at: "2026-12-17" }],
        plans: [plan([task("t1", "2026-12-18", "todo", "Send thank-you notes")])],
      }),
    );
    const byId = (id: string) => items.find((i) => i.id === id)!;
    expect(byId("i1").title).toBe("Interview · Jefferson Health");
    expect(byId("i1").detail).toBe("Clinical Nurse Manager · Panel");
    expect(byId("i2").detail).toBe("Clinical Nurse Manager");
    const blank = scheduleItems(feed({ interviews: [interview("i3", "2026-12-16T11:00", " ")] }));
    expect(blank[0]!.detail).toBe("Clinical Nurse Manager");
    expect(interviewKindLabel("")).toBe("Interview");
    expect(interviewKindLabel("  ")).toBe("Interview");
    expect(byId("f1").title).toBe("Offer decision · Mercy Hospital");
    expect(byId("f1").detail).toBe("Charge Nurse, nights");
    expect(byId("f1").open).toBe(true);
    expect(byId("t1").title).toBe("Send thank-you notes");
    expect(byId("t1").detail).toBe("Task · Job search plan");
    expect(byId("t1").parentId).toBe("p1");
  });

  it("leaves out undated items and completed plans", () => {
    const items = scheduleItems(
      feed({
        offers: [{ id: "f1", application_id: "a2", summary: "x", decision_due_at: null }],
        plans: [
          plan([task("t1", null)]),
          { id: "p2", title: "Old", status: "completed", tasks: [task("t2", "2026-12-20")] },
        ],
      }),
    );
    expect(items).toEqual([]);
  });

  it("orders a day untimed first, then by time", () => {
    const items = scheduleItems(
      feed({
        interviews: [interview("i14", "2026-12-15T14:00"), interview("i09", "2026-12-15T09:00")],
        plans: [plan([task("t1", "2026-12-15")])],
      }),
    );
    expect(items.map((i) => i.id)).toEqual(["t1", "i09", "i14"]);
  });

  it("does not throw when the application is missing", () => {
    const items = scheduleItems(feed({ interviews: [{ ...interview("i1", "2026-12-15T10:00"), application_id: "zz" }] }));
    expect(items).toHaveLength(1);
  });
});

describe("comingUp", () => {
  it("puts late tasks and open offers in overdue", () => {
    const items = scheduleItems(
      feed({
        interviews: [interview("i1", "2026-12-11T10:00")],
        applications: [
          { id: "a1", opportunity_id: "o1", stage: "interviewing" },
          { id: "a2", opportunity_id: "o2", stage: "offer" },
          { id: "a3", opportunity_id: "o2", stage: "declined" },
        ],
        offers: [
          { id: "f1", application_id: "a2", summary: "", decision_due_at: "2026-12-09" },
          { id: "f2", application_id: "a3", summary: "", decision_due_at: "2026-12-08" },
        ],
        plans: [plan([task("t1", "2026-12-10"), task("t2", "2026-12-12", "done")])],
      }),
    );
    const up = comingUp(items, "2026-12-14");
    expect(up.overdue.map((i) => i.id)).toEqual(["f1", "t1"]);
    expect(up.days).toEqual([]);
  });

  it("groups what's coming by day", () => {
    const items = scheduleItems(
      feed({
        plans: [
          plan([
            task("t1", "2026-12-14"),
            task("t2", "2026-12-15"),
            task("t3", "2026-12-15"),
            task("t4", "2026-12-16", "done"),
          ]),
        ],
      }),
    );
    const up = comingUp(items, "2026-12-14");
    expect(up.days.map((d) => [d.day, d.items.map((i) => i.id)])).toEqual([
      ["2026-12-14", ["t1"]],
      ["2026-12-15", ["t2", "t3"]],
    ]);
  });
});

describe("kindsOn", () => {
  it("names the kinds on a day, in the card's order", () => {
    const items = scheduleItems(
      feed({
        interviews: [interview("i1", "2026-12-20T10:00")],
        plans: [plan([task("t1", "2026-12-20")])],
      }),
    );
    expect(kindsOn(items, "2026-12-20")).toEqual(["interview", "task"]);
    expect(kindsOn(items, "2026-12-21")).toEqual([]);
    expect(itemsOn(items, "2026-12-20")).toHaveLength(2);
  });
});

describe("interviewKindLabel", () => {
  it("labels presets and keeps other text", () => {
    expect(interviewKindLabel("phone-screen")).toBe("Phone screen");
    expect(interviewKindLabel("Coffee chat")).toBe("Coffee chat");
  });
});

function shift(id: string, day: string, over: Record<string, unknown> = {}) {
  return {
    id,
    role_id: "r1",
    day,
    start: "19:00",
    end: "07:00",
    name: "Night",
    note: "",
    series_id: null,
    role_title: "Nurse",
    organization: "Penn Medicine",
    role_current: true,
    series_size: 1,
    ...over,
  };
}

describe("shifts on the schedule", () => {
  it("turns current roles' shifts into items", () => {
    const items = scheduleItems(
      feed({ shifts: [shift("s1", "2026-12-15"), shift("s2", "2026-12-15", { role_id: "r2", role_current: false })] }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "shift",
      id: "s1",
      parentId: "r1",
      title: "Night",
      detail: "Penn Medicine",
      time: "19:00",
      until: "07:00",
      done: false,
      open: false,
    });
  });

  it("names an unnamed shift and falls back to the role title", () => {
    const [item] = scheduleItems(feed({ shifts: [shift("s1", "2026-12-15", { name: "", organization: "" })] }));
    expect(item!.title).toBe("Shift");
    expect(item!.detail).toBe("Nurse");
  });

  it("skips a shift whose day does not read", () => {
    expect(scheduleItems(feed({ shifts: [shift("s1", "2026-02-30")] }))).toEqual([]);
  });

  it("puts an overnight shift only on its start day", () => {
    const items = scheduleItems(feed({ shifts: [shift("s1", "2026-12-31")] }));
    expect(itemsOn(items, "2026-12-31")).toHaveLength(1);
    expect(itemsOn(items, "2027-01-01")).toEqual([]);
  });

  it("never counts a shift as overdue", () => {
    const items = scheduleItems(feed({ shifts: [shift("s1", "2026-12-10"), shift("s2", "2026-12-14")] }));
    const { overdue, days } = comingUp(items, "2026-12-14");
    expect(overdue).toEqual([]);
    expect(days.flatMap((d) => d.items.map((i) => i.id))).toEqual(["s2"]);
    expect(days[0]!.day).toBe("2026-12-14");
  });

  it("orders a day: untimed first, then by time", () => {
    const items = scheduleItems(
      feed({
        interviews: [interview("i1", "2026-12-15T10:00")],
        plans: [plan([task("t1", "2026-12-15")])],
        shifts: [shift("s1", "2026-12-15", { start: "07:00", end: "19:00" })],
      }),
    );
    expect(itemsOn(items, "2026-12-15").map((i) => i.id)).toEqual(["t1", "s1", "i1"]);
  });

  it("marks shift days on the grid first", () => {
    const items = scheduleItems(feed({ plans: [plan([task("t1", "2026-12-20")])], shifts: [shift("s1", "2026-12-20")] }));
    expect(kindsOn(items, "2026-12-20")).toEqual(["shift", "task"]);
  });
});

describe("weekHours", () => {
  // Monday, December 14, 2026: the week runs Sunday the 13th to Saturday the 19th.
  const TODAY = "2026-12-14";

  it("adds up the week's shifts, overnight ones in full", () => {
    const shifts = [
      shift("s1", "2026-12-13", { start: "07:00", end: "19:00" }),
      shift("s2", "2026-12-15", { start: "19:00", end: "07:00" }),
      shift("s3", "2026-12-19", { start: "09:00", end: "13:30" }),
    ];
    expect(weekHours(feed({ shifts }), TODAY)).toBe((12 + 12 + 4.5) * 60);
  });

  it("leaves out other weeks and roles you're no longer in", () => {
    const shifts = [
      shift("s1", "2026-12-12", { start: "07:00", end: "19:00" }),
      shift("s2", "2026-12-20", { start: "07:00", end: "19:00" }),
      shift("s3", "2026-12-16", { start: "07:00", end: "19:00", role_current: false }),
    ];
    expect(weekHours(feed({ shifts }), TODAY)).toBe(0);
  });

  it("counts a shift by the day it starts", () => {
    // Saturday night into Sunday counts in the week it starts.
    const shifts = [shift("s1", "2026-12-19", { start: "19:00", end: "07:00" })];
    expect(weekHours(feed({ shifts }), TODAY)).toBe(12 * 60);
    expect(weekHours(feed({ shifts }), "2026-12-20")).toBe(0);
  });

  it("has nothing to add without shifts", () => {
    expect(weekHours(feed(), TODAY)).toBe(0);
  });
});

describe("hoursLabel", () => {
  it("says whole hours, and minutes when there are some", () => {
    expect(hoursLabel(36 * 60)).toBe("36 h");
    expect(hoursLabel(37 * 60 + 30)).toBe("37 h 30 m");
    expect(hoursLabel(45)).toBe("0 h 45 m");
  });
});

describe("filterSchedule", () => {
  const make = (kind: ScheduleItem["kind"], id: string, parentId = "p"): ScheduleItem => ({
    kind,
    id,
    parentId,
    day: "2026-12-15",
    time: null,
    until: null,
    title: id,
    detail: "",
    done: false,
    open: true,
  });
  const items = [make("shift", "s", "job-a"), make("event", "e", "job-b"), make("task", "t", "job-a"), make("interview", "i"), make("offer", "o")];
  const ids = (show: Parameters<typeof filterSchedule>[1]) => filterSchedule(items, show).map((i) => i.id);

  it("keeps everything when no kind is ticked and no job picked", () => {
    expect(ids({ kinds: [], job: "" })).toEqual(["s", "e", "t", "i", "o"]);
  });

  it("keeps the ticked kinds, one or several", () => {
    expect(ids({ kinds: ["shifts"], job: "" })).toEqual(["s"]);
    expect(ids({ kinds: ["rest"], job: "" })).toEqual(["t", "i", "o"]);
    expect(ids({ kinds: ["shifts", "events"], job: "" })).toEqual(["s", "e"]);
  });

  it("keeps a job's shifts and events, and nothing that isn't a job's", () => {
    expect(ids({ kinds: [], job: "job-a" })).toEqual(["s"]);
    expect(ids({ kinds: ["events"], job: "job-a" })).toEqual([]);
  });

  it("lists the kinds that are there, and the jobs that have something", () => {
    expect(scheduleKinds(items, false)).toEqual([
      { value: "shifts", label: "Shifts" },
      { value: "events", label: "Events" },
      { value: "rest", label: "Tasks" },
    ]);
    expect(scheduleKinds(items, true)[2]).toEqual({ value: "rest", label: "Job search" });
    expect(scheduleKinds([make("shift", "s")], false)).toEqual([{ value: "shifts", label: "Shifts" }]);
    expect(scheduleKinds([], false)).toEqual([]);
    expect(scheduleJobIds(items)).toEqual(["job-a", "job-b"]);
  });
});

describe("shiftClashes", () => {
  const at = (id: string, day: string, start: string, end: string, over: Partial<ScheduleItem> = {}): ScheduleItem => ({
    kind: "shift",
    id,
    parentId: "r1",
    day,
    time: start,
    until: end,
    title: id,
    detail: "Penn Medicine",
    done: false,
    open: false,
    ...over,
  });

  it("finds shifts that overlap on the same day, with the overlap's times", () => {
    const day = at("Day", "2026-12-15", "07:00", "19:00");
    const evening = at("Evening", "2026-12-15", "15:00", "23:00", { detail: "Jefferson" });
    const clashes = shiftClashes([day, evening]);
    expect(clashes.get("Day")).toEqual([{ with: evening, from: "15:00", to: "19:00" }]);
    expect(clashes.get("Evening")).toEqual([{ with: day, from: "15:00", to: "19:00" }]);
  });

  it("finds an overnight shift running into the next morning's", () => {
    const night = at("Night", "2026-12-15", "19:00", "07:00");
    const early = at("Early", "2026-12-16", "06:00", "14:00");
    const clashes = shiftClashes([night, early]);
    expect(clashes.get("Night")).toEqual([{ with: early, from: "06:00", to: "07:00" }]);
    expect(clashes.get("Early")).toEqual([{ with: night, from: "06:00", to: "07:00" }]);
  });

  it("lets one shift end as the next begins, and ignores what isn't a shift", () => {
    const night = at("Night", "2026-12-15", "19:00", "07:00");
    const day = at("Day", "2026-12-16", "07:00", "19:00");
    const task = { ...at("Task", "2026-12-16", "08:00", "09:00"), kind: "task" as const };
    expect(shiftClashes([night, day, task]).size).toBe(0);
  });

  it("crosses a month and a year end", () => {
    const night = at("Night", "2026-12-31", "22:00", "06:00");
    const early = at("Early", "2027-01-01", "05:00", "13:00");
    expect(shiftClashes([night, early]).get("Night")).toEqual([{ with: early, from: "05:00", to: "06:00" }]);
  });
});

describe("clashesFor", () => {
  const at = (id: string, day: string, start: string, end: string): ScheduleItem => ({
    kind: "shift",
    id,
    parentId: "r1",
    day,
    time: start,
    until: end,
    title: id,
    detail: "Penn Medicine",
    done: false,
    open: false,
  });
  const night = at("Night", "2026-12-15", "19:00", "07:00");
  const evening = at("Evening", "2026-12-23", "15:00", "23:00");

  it("finds what a shift being added would overlap, on each day it repeats", () => {
    const found = clashesFor([night, evening], { days: ["2026-12-16", "2026-12-23"], start: "06:00", end: "16:00" });
    expect(found).toEqual([
      { with: night, from: "06:00", to: "07:00" },
      { with: evening, from: "15:00", to: "16:00" },
    ]);
  });

  it("leaves out the shift being changed", () => {
    expect(clashesFor([night], { days: ["2026-12-15"], start: "18:00", end: "06:00" }, "Night")).toEqual([]);
    expect(clashesFor([night], { days: ["2026-12-15"], start: "18:00", end: "06:00" })).toHaveLength(1);
  });

  it("finds nothing for times that only meet", () => {
    expect(clashesFor([night], { days: ["2026-12-16"], start: "07:00", end: "19:00" })).toEqual([]);
  });
});

describe("hasLaterInSeries", () => {
  const shifts = [
    shift("a", "2026-12-15", { series_id: "s1", series_size: 3 }),
    shift("b", "2026-12-22", { series_id: "s1", series_size: 3 }),
    shift("c", "2026-12-29", { series_id: "s1", series_size: 3 }),
    shift("d", "2026-12-30", { series_id: "s2", series_size: 1 }),
    shift("e", "2026-12-31"),
  ];

  it("says whether a shift of a repeat has any after it", () => {
    expect(hasLaterInSeries(shifts, "a")).toBe(true);
    expect(hasLaterInSeries(shifts, "b")).toBe(true);
    expect(hasLaterInSeries(shifts, "c")).toBe(false);
  });

  it("says yes for the last week so far of a repeat that never ends, while other weeks are left", () => {
    const open = [
      shift("f", "2027-12-14", { series_id: "s3", series_size: 2, repeat_open: true }),
      shift("g", "2027-12-21", { series_id: "s3", series_size: 2, repeat_open: true }),
    ];
    expect(hasLaterInSeries(open, "g")).toBe(true);
    expect(hasLaterInSeries(open, "f")).toBe(true);
  });

  it("says no for the only shift left of a repeat that never ends, since removing it ends the repeat", () => {
    expect(hasLaterInSeries([shift("f", "2027-12-21", { series_id: "s3", series_size: 1, repeat_open: true })], "f")).toBe(false);
  });

  it("says no for a shift on its own, or one it doesn't know", () => {
    expect(hasLaterInSeries(shifts, "d")).toBe(false);
    expect(hasLaterInSeries(shifts, "e")).toBe(false);
    expect(hasLaterInSeries(shifts, "zzz")).toBe(false);
  });
});

describe("endsOpenRepeat", () => {
  it("says yes for the only shift left of a repeat that never ends", () => {
    expect(endsOpenRepeat([shift("f", "2027-12-21", { series_id: "s3", series_size: 1, repeat_open: true })], "f")).toBe(true);
  });

  it("says no while the repeat has other shifts, even ones outside the list", () => {
    expect(endsOpenRepeat([shift("f", "2027-12-21", { series_id: "s3", series_size: 2, repeat_open: true })], "f")).toBe(false);
  });

  it("says no for a repeat with an end date, a shift on its own, or one it doesn't know", () => {
    expect(endsOpenRepeat([shift("d", "2026-12-30", { series_id: "s2", series_size: 1 })], "d")).toBe(false);
    expect(endsOpenRepeat([shift("e", "2026-12-31")], "e")).toBe(false);
    expect(endsOpenRepeat([], "zzz")).toBe(false);
  });
});
