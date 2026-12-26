import { describe, expect, it } from "vitest";
import type { ScheduleItem } from "./home-schedule";
import { holdsToday, periodStart, readPeriodYear, stepPeriod, yearMonths } from "./schedule-periods";

describe("readPeriodYear", () => {
  it("reads a four-digit year Schedule can go to, and nothing else", () => {
    expect(readPeriodYear("2031")).toBe(2031);
    expect(readPeriodYear(" 1000 ")).toBe(1000);
    expect(readPeriodYear("9999")).toBe(9999);
    expect(readPeriodYear("0099")).toBeNull();
    expect(readPeriodYear("999")).toBeNull();
    expect(readPeriodYear("")).toBeNull();
  });
});

function item(kind: ScheduleItem["kind"], day: string): ScheduleItem {
  return { kind, id: `${kind}-${day}`, parentId: "r", day, time: null, until: null, title: "x", detail: "", done: false, open: true };
}

describe("Schedule's periods", () => {
  it("starts a week on its Sunday, a month on its first, a year on January 1", () => {
    expect(periodStart("week", "2026-12-16")).toBe("2026-12-13");
    expect(periodStart("month", "2026-12-16")).toBe("2026-12-01");
    expect(periodStart("year", "2026-12-16")).toBe("2026-01-01");
  });

  it("steps across the turn of a year", () => {
    expect(stepPeriod("week", "2026-12-27", 1)).toBe("2027-01-03");
    expect(stepPeriod("week", "2027-01-03", -1)).toBe("2026-12-27");
    expect(stepPeriod("month", "2026-12-01", 1)).toBe("2027-01-01");
    expect(stepPeriod("month", "2027-01-01", -1)).toBe("2026-12-01");
    expect(stepPeriod("year", "2026-01-01", -1)).toBe("2025-01-01");
  });

  it("knows the period that holds today", () => {
    expect(holdsToday("week", "2026-12-13", "2026-12-16")).toBe(true);
    expect(holdsToday("week", "2026-12-20", "2026-12-16")).toBe(false);
    expect(holdsToday("month", "2026-12-01", "2026-12-16")).toBe(true);
    expect(holdsToday("month", "2026-11-01", "2026-12-16")).toBe(false);
    expect(holdsToday("year", "2026-01-01", "2026-12-16")).toBe(true);
    expect(holdsToday("year", "2027-01-01", "2026-12-16")).toBe(false);
  });
});

describe("the year's months", () => {
  it("lays out twelve months with shift days and today marked", () => {
    const months = yearMonths(2026, [item("shift", "2026-12-16"), item("task", "2026-12-17")], "2026-12-16");
    expect(months.map((m) => m.name)).toEqual(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    const december = months[11]!;
    expect(december.first).toBe("2026-12-01");
    expect(december.isNow).toBe(true);
    expect(december.shiftDays).toBe(1);
    // 1 December 2026 is a Tuesday: Sunday and Monday are blank.
    expect(december.cells.slice(0, 3)).toEqual([null, null, { day: "2026-12-01", isShift: false, isEvent: false, isToday: false }]);
    expect(december.cells.filter((c) => c !== null)).toHaveLength(31);
    expect(december.cells.find((c) => c?.day === "2026-12-16")).toEqual({ day: "2026-12-16", isShift: true, isEvent: false, isToday: true });
    expect(december.cells.find((c) => c?.day === "2026-12-17")?.isShift).toBe(false);
    expect(months[0]!.isNow).toBe(false);
    expect(months[0]!.shiftDays).toBe(0);
  });

  it("counts a day with two shifts once", () => {
    const months = yearMonths(2026, [item("shift", "2026-03-02"), { ...item("shift", "2026-03-02"), id: "b" }], "2026-12-16");
    expect(months[2]!.shiftDays).toBe(1);
  });
});
