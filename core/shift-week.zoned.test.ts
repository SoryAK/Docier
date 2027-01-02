import { describe, expect, it } from "vitest";

// Runs in America/New_York (the core-zoned project in vitest.config.ts).
import {
  nextShift,
  roleNextShift,
  restAmount,
  restGapFor,
  restGaps,
  restLabel,
  weekRows,
  weekStart,
  weekTitle,
  type RestGap,
} from "./shift-week";
import type { ScheduleItem } from "./home-schedule";

function shift(
  id: string,
  day: string,
  time: string,
  until: string,
  title = "Night",
  detail = "Penn Medicine",
): ScheduleItem {
  return { kind: "shift", id, parentId: "r1", day, time, until, title, detail, done: false, open: false };
}

describe("nextShift", () => {
  it("says the next shift with tomorrow and hours", () => {
    const got = nextShift([shift("a", "2026-12-15", "19:00", "07:00")], new Date(2026, 11, 14, 15, 0));
    expect(got?.text).toBe("Next: Night, tomorrow 19:00–07:00 · Penn Medicine · in 28 h");
    expect(got?.now).toBe(false);
    expect(got?.item.id).toBe("a");
  });

  it("writes its times in the chosen format", () => {
    const coming = nextShift([shift("a", "2026-12-15", "19:00", "07:00")], new Date(2026, 11, 14, 15, 0), "12h");
    expect(coming?.text).toBe("Next: Night, tomorrow 7 PM–7 AM · Penn Medicine · in 28 h");
    const running = nextShift([shift("a", "2026-12-14", "07:00", "15:30")], new Date(2026, 11, 14, 9, 0), "12h");
    expect(running?.text).toBe("Now: Night until 3:30 PM · Penn Medicine");
  });

  it("uses today, a weekday name, then a short date", () => {
    const now = new Date(2026, 11, 14, 6, 0);
    const text = (day: string, time: string) => nextShift([shift("a", day, time, "18:00")], now)?.text;
    expect(text("2026-12-14", "06:30")).toBe("Next: Night, today 06:30–18:00 · Penn Medicine · in 30 m");
    expect(text("2026-12-14", "07:00")).toBe("Next: Night, today 07:00–18:00 · Penn Medicine · in 1 h");
    expect(text("2026-12-17", "06:00")).toContain("Night, Thursday 06:00–18:00");
    expect(text("2026-12-21", "06:00")).toBe("Next: Night, Mon 21 Dec 06:00–18:00 · Penn Medicine · in 7 d");
  });

  it("counts days after 48 hours", () => {
    const got = nextShift([shift("a", "2026-12-17", "17:00", "23:00")], new Date(2026, 11, 14, 15, 0));
    expect(got?.text).toContain("in 3 d");
  });

  it("says Now during a shift, overnight too", () => {
    const got = nextShift([shift("a", "2026-12-13", "19:00", "07:00")], new Date(2026, 11, 14, 3, 0));
    expect(got?.text).toBe("Now: Night until 07:00 · Penn Medicine");
    expect(got?.now).toBe(true);
  });

  it("leaves out shifts past 7 days and tasks, and returns null with nothing", () => {
    const now = new Date(2026, 11, 14, 6, 0);
    expect(nextShift([shift("a", "2026-12-21", "06:01", "18:00")], now)).toBeNull();
    const task: ScheduleItem = {
      kind: "task", id: "t", parentId: "p", day: "2026-12-15", time: null, until: null,
      title: "Task", detail: "", done: false, open: true,
    };
    expect(nextShift([task], now)).toBeNull();
    expect(nextShift([], now)).toBeNull();
  });

  it("picks the earliest start when two run at once", () => {
    const now = new Date(2026, 11, 14, 15, 0);
    const got = nextShift(
      [shift("late", "2026-12-15", "20:00", "06:00"), shift("early", "2026-12-15", "19:00", "07:00")],
      now,
    );
    expect(got?.item.id).toBe("early");
    const running = nextShift(
      [shift("b", "2026-12-14", "14:00", "23:00"), shift("a", "2026-12-14", "09:00", "17:00")],
      now,
    );
    expect(running?.item.id).toBe("a");
  });

  it("counts across the DST change in wall-clock time", () => {
    const got = nextShift([shift("a", "2026-11-01", "19:00", "07:00")], new Date(2026, 9, 31, 20, 0));
    expect(got?.text).toContain("in 23 h");
  });
});

describe("weekRows", () => {
  const start = "2026-12-13";
  const none = new Map<string, RestGap>();
  const rowOf = (rows: ReturnType<typeof weekRows>, day: string) => rows.find((r) => r.day === day)!;

  it("lays out a week from Sunday", () => {
    expect(weekStart("2026-12-17")).toBe("2026-12-13");
    expect(weekStart("2026-12-13")).toBe("2026-12-13");
    expect(weekTitle("2026-12-13")).toBe("13 – 19 Dec");
    expect(weekTitle("2026-12-27")).toBe("27 Dec – 2 Jan");
    const rows = weekRows([], start, "2026-12-14", none);
    expect(rows.map((r) => r.day)).toEqual([
      "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19",
    ]);
  });

  it("places a day shift", () => {
    const rows = weekRows([shift("a", "2026-12-15", "07:00", "19:00")], start, "2026-12-14", none);
    expect(rowOf(rows, "2026-12-15").bars).toMatchObject([{ from: 420, to: 1140, continued: false }]);
  });

  it("splits an overnight shift", () => {
    const rows = weekRows([shift("a", "2026-12-15", "19:00", "07:00")], start, "2026-12-14", none);
    expect(rowOf(rows, "2026-12-15").bars).toMatchObject([{ from: 1140, to: 1440, continued: false }]);
    expect(rowOf(rows, "2026-12-16").bars).toMatchObject([{ from: 0, to: 420, continued: true }]);
  });

  it("carries a shift from the Saturday before onto Sunday", () => {
    const rows = weekRows([shift("a", "2026-12-12", "19:00", "07:00")], start, "2026-12-14", none);
    expect(rowOf(rows, "2026-12-13").bars).toMatchObject([{ from: 0, to: 420, continued: true }]);
  });

  it("ends at midnight without a continuation", () => {
    const rows = weekRows([shift("a", "2026-12-15", "16:00", "00:00")], start, "2026-12-14", none);
    expect(rowOf(rows, "2026-12-15").bars).toMatchObject([{ from: 960, to: 1440 }]);
    expect(rowOf(rows, "2026-12-16").bars).toEqual([]);
  });

  it("gives overlapping bars their own lanes, so none covers another", () => {
    const rows = weekRows(
      [shift("a", "2026-12-15", "07:00", "19:00"), shift("b", "2026-12-15", "07:00", "19:00"), shift("c", "2026-12-15", "20:00", "23:00"), shift("d", "2026-12-14", "19:00", "08:00")],
      start,
      "2026-12-14",
      none,
    );
    const tue = rowOf(rows, "2026-12-15");
    // The night carried over from Monday ends at 08:00, so it shares lane 0 with nothing after it starts.
    expect(tue.bars.map((bar) => [bar.item.id, bar.lane])).toEqual([
      ["d", 0],
      ["a", 1],
      ["b", 2],
      ["c", 0],
    ]);
    expect(tue.lanes).toBe(3);
    expect(rowOf(rows, "2026-12-16").lanes).toBe(1);
  });

  it("marks clashing bars and puts other items as dots", () => {
    const task: ScheduleItem = {
      kind: "task", id: "t", parentId: "p", day: "2026-12-16", time: null, until: null,
      title: "Task", detail: "", done: false, open: true,
    };
    const rows = weekRows(
      [shift("a", "2026-12-15", "07:00", "19:00"), shift("b", "2026-12-15", "18:00", "23:00"), task],
      start,
      "2026-12-14",
      none,
    );
    expect(rowOf(rows, "2026-12-15").bars.map((b) => b.clash)).toEqual([true, true]);
    expect(rowOf(rows, "2026-12-16").dots.map((d) => d.id)).toEqual(["t"]);
    expect(rowOf(rows, "2026-12-16").bars).toEqual([]);
    expect(rows.filter((r) => r.isToday).map((r) => r.day)).toEqual(["2026-12-14"]);
  });

  it("carries a rest gap onto the later shift's first bar only", () => {
    const before = shift("a", "2026-12-14", "19:00", "07:00");
    const later = shift("b", "2026-12-15", "19:00", "07:00");
    const gap: RestGap = { after: before, minutes: 720 };
    const rows = weekRows([before, later], start, "2026-12-14", new Map([["b", gap]]));
    expect(rowOf(rows, "2026-12-15").bars.find((b) => b.item.id === "b")?.rest).toBe(gap);
    expect(rowOf(rows, "2026-12-16").bars[0]).toMatchObject({ continued: true, rest: null });
  });

  it("orders bars within a row by start", () => {
    const rows = weekRows(
      [shift("late", "2026-12-15", "20:00", "23:00"), shift("early", "2026-12-15", "06:00", "08:00")],
      start,
      "2026-12-14",
      none,
    );
    expect(rowOf(rows, "2026-12-15").bars.map((b) => b.item.id)).toEqual(["early", "late"]);
  });
});

describe("rest gaps", () => {
  it("notes a short rest on the later shift", () => {
    const night = shift("n", "2026-12-15", "19:00", "07:00");
    const day = shift("d", "2026-12-16", "15:00", "23:00", "Day");
    const gaps = restGaps([night, day], 10);
    expect([...gaps.keys()]).toEqual(["d"]);
    expect(gaps.get("d")).toMatchObject({ minutes: 480, after: { id: "n" } });
    expect(restLabel(gaps.get("d")!)).toBe("8 h rest after Night");
  });

  it("rounds down to the half hour", () => {
    const night = shift("n", "2026-12-15", "19:00", "07:00");
    const day = shift("d", "2026-12-16", "14:50", "23:00", "Day");
    const gap = restGaps([night, day], 10).get("d")!;
    expect(gap.minutes).toBe(470);
    expect(restLabel(gap)).toBe("7 h 30 m rest after Night");
    expect(restAmount(29)).toBeNull();
    expect(restAmount(480)).toBe("8 h");
  });

  it("says nothing at or over the minimum, or with minimum 0", () => {
    const night = shift("n", "2026-12-15", "19:00", "07:00");
    const exact = shift("d", "2026-12-16", "17:00", "23:00", "Day");
    expect(restGaps([night, exact], 10).size).toBe(0);
    const short = shift("e", "2026-12-16", "12:00", "23:00", "Day");
    expect(restGaps([night, short], 0).size).toBe(0);
    expect(restGaps([night, short], 10).size).toBe(1);
  });

  it("treats overlap as a clash, not rest", () => {
    const a = shift("a", "2026-12-15", "07:00", "19:00", "Day");
    const b = shift("b", "2026-12-15", "18:00", "23:00", "Late");
    expect(restGaps([a, b], 10).size).toBe(0);
  });

  it("measures from the latest end so far", () => {
    const long = shift("long", "2026-12-15", "07:00", "23:00", "Long");
    const short = shift("short", "2026-12-15", "09:00", "11:00", "Short");
    const next = shift("next", "2026-12-16", "05:00", "13:00", "Early");
    const gaps = restGaps([next, short, long], 10);
    expect([...gaps.keys()]).toEqual(["next"]);
    expect(gaps.get("next")).toMatchObject({ minutes: 360, after: { id: "long" } });
  });

  it("shifts that meet read No rest", () => {
    const day = shift("d", "2026-12-15", "07:00", "19:00", "Day");
    const night = shift("n", "2026-12-15", "19:00", "07:00");
    const gap = restGaps([day, night], 10).get("n")!;
    expect(gap.minutes).toBe(0);
    expect(restLabel(gap)).toBe("No rest after Day");
  });

  it("measures across the DST change in wall-clock time", () => {
    const night = shift("n", "2026-10-31", "19:00", "07:00");
    const day = shift("d", "2026-11-01", "15:00", "23:00", "Day");
    expect(restGaps([night, day], 10).get("d")?.minutes).toBe(480);
  });
});

describe("restGapFor", () => {
  const night = shift("n", "2026-12-15", "19:00", "07:00");

  it("finds the rest before a new shift", () => {
    const got = restGapFor([night], { days: ["2026-12-16"], start: "15:00", end: "23:00" }, 10);
    expect(got).toEqual([{ with: night, minutes: 480, side: "after" }]);
  });

  it("finds the rest a new shift leaves before a stored one", () => {
    const day = shift("d", "2026-12-16", "15:00", "23:00", "Day");
    const got = restGapFor([day], { days: ["2026-12-15"], start: "19:00", end: "07:00" }, 10);
    expect(got).toEqual([{ with: day, minutes: 480, side: "before" }]);
  });

  it("leaves out the shift being changed", () => {
    const got = restGapFor([night], { days: ["2026-12-15"], start: "19:00", end: "07:00" }, 10, "n");
    expect(got).toEqual([]);
  });

  it("says nothing with minimum 0", () => {
    expect(restGapFor([night], { days: ["2026-12-16"], start: "15:00", end: "23:00" }, 0)).toEqual([]);
  });
});

describe("rest under an hour", () => {
  it("reads in minutes", () => {
    const night = shift("n", "2026-12-15", "19:00", "07:00");
    expect(restAmount(30)).toBe("30 m");
    expect(restLabel({ after: night, minutes: 45 })).toBe("30 m rest after Night");
  });
});

describe("roleNextShift", () => {
  const row = (id: string, role_id: string, day: string, start: string, end: string, name = "Night") => ({
    id,
    role_id,
    day,
    start,
    end,
    name,
    note: "",
    series_id: null,
    role_title: "Technician",
    organization: "Sharp Packaging",
    role_current: true,
    series_size: 1,
  });

  it("gives a job's next shift without repeating the job", () => {
    const got = roleNextShift([row("a", "r1", "2026-12-15", "19:00", "07:00")], "r1", new Date(2026, 11, 14, 15, 0));
    expect(got).toEqual({ id: "a", label: "Next shift", text: "Night, tomorrow 19:00–07:00 · in 28 h" });
  });

  it("writes a job's shift in the chosen format", () => {
    const got = roleNextShift([row("a", "r1", "2026-12-15", "19:00", "07:00")], "r1", new Date(2026, 11, 14, 15, 0), "12h");
    expect(got?.text).toBe("Night, tomorrow 7 PM–7 AM · in 28 h");
  });

  it("says when the job's shift is running now", () => {
    const got = roleNextShift([row("a", "r1", "2026-12-14", "07:00", "15:00", "Day")], "r1", new Date(2026, 11, 14, 9, 0));
    expect(got).toEqual({ id: "a", label: "On shift", text: "Day until 15:00" });
  });

  it("leaves out other jobs' shifts and has nothing when none is near", () => {
    const shifts = [row("a", "r2", "2026-12-15", "19:00", "07:00"), row("b", "r1", "2027-01-30", "19:00", "07:00")];
    expect(roleNextShift(shifts, "r1", new Date(2026, 11, 14, 15, 0))).toBeNull();
  });
});
