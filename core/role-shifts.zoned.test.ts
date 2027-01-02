import { describe, expect, it } from "vitest";

// A zone with daylight saving, so the repeat test crosses a real clock change.
// The core-zoned project in vitest.config.ts starts this file in America/New_York.
import { isOvernight, prepareRepeat, prepareShift, shiftTimes, weeklyDays } from "./role-shifts";

describe("shifts", () => {
  it("reads a shift", () => {
    expect(prepareShift({ day: "2026-12-15", start: "19:00", end: "07:00", name: "  Night  shift ", note: " Ward 4 " }))
      .toEqual({ ok: true, value: { day: "2026-12-15", start: "19:00", end: "07:00", name: "Night shift", note: "Ward 4" } });
  });
  it("refuses a day that isn't on the calendar", () => {
    for (const day of ["", "2026-02-30", "2026-13-01", "15/12/2026", "0026-12-15", null])
      expect(prepareShift({ day, start: "07:00", end: "19:00" })).toEqual({ ok: false, error: "shift-day-invalid" });
  });
  it("refuses bad or equal times", () => {
    for (const [start, end] of [["7:00", "19:00"], ["24:00", "07:00"], ["07:00", "07:00"], ["", "19:00"]])
      expect(prepareShift({ day: "2026-12-15", start, end })).toEqual({ ok: false, error: "shift-time-invalid" });
  });
  it("repeats weekly through the until day", () => {
    expect(weeklyDays("2026-12-15", "2026-12-29")).toEqual(["2026-12-15", "2026-12-22", "2026-12-29"]);
    expect(weeklyDays("2026-12-15", "2026-12-28")).toEqual(["2026-12-15", "2026-12-22"]);
  });
  it("keeps the weekday across a daylight-saving change and a year end", () => {
    expect(new Date(2026, 9, 25).getTimezoneOffset()).toBe(240);
    expect(new Date(2026, 10, 8).getTimezoneOffset()).toBe(300);
    expect(weeklyDays("2026-10-25", "2026-11-08")).toEqual(["2026-10-25", "2026-11-01", "2026-11-08"]);
    expect(weeklyDays("2026-12-29", "2027-01-12")).toEqual(["2026-12-29", "2027-01-05", "2027-01-12"]);
  });
  it("repeats up to a year", () => {
    expect(prepareRepeat("2026-12-15", "")).toEqual({ ok: true, days: ["2026-12-15"] });
    expect(prepareRepeat("2026-12-15", "2027-12-14")).toMatchObject({ ok: true });
    expect(prepareRepeat("2026-12-15", "2027-12-15")).toEqual({ ok: false, error: "shift-repeat-invalid" });
    expect(prepareRepeat("2026-12-15", "2026-12-14")).toEqual({ ok: false, error: "shift-repeat-invalid" });
    expect(prepareRepeat("2026-12-15", "2026-02-30")).toEqual({ ok: false, error: "shift-repeat-invalid" });
    expect(prepareRepeat("0026-12-15", "0027-01-05")).toEqual({ ok: false, error: "shift-repeat-invalid" });
    expect(prepareRepeat("2026-12-15", "0027-01-05")).toEqual({ ok: false, error: "shift-repeat-invalid" });
  });
  it("writes times and knows an overnight shift", () => {
    expect(shiftTimes("19:00", "07:00")).toBe("19:00–07:00");
    expect(shiftTimes("19:00", "07:00", "12h")).toBe("7 PM–7 AM");
    expect(isOvernight("19:00", "07:00")).toBe(true);
    expect(isOvernight("07:00", "19:00")).toBe(false);
  });
});
