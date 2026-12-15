import { describe, expect, it } from "vitest";

// Runs in America/New_York (the core-zoned project in vitest.config.ts).
import { nextShift, weekRows, weekStart, weekTitle, type RestGap } from "./shift-week";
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
