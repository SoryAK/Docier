import { describe, expect, it } from "vitest";
import { jobPaidIn, jobPaydaysFrom, jobPeriod, type PayJob } from "./pay-jobs";
import type { PaySchedule } from "./pay-schedule";
import { EMPTY_PAY } from "./role-pay";

function job(over: Partial<PayJob> = {}): PayJob {
  return { id: "nurse", title: "Registered Nurse", organization: "Penn Medicine", current: true, startDate: "2023-01-09", endDate: "", pay: { ...EMPTY_PAY }, payHistory: [], ...over };
}

describe("Which jobs a payday pays", () => {
  it("treats month-only and day dates alike, and stops after a past job's end", () => {
    const march = { start: "2019-02-24", end: "2019-03-09", payday: "2019-03-14" };
    const before = { start: "2019-02-10", end: "2019-02-23", payday: "2019-02-28" };
    expect(jobPaidIn(job({ startDate: "2019-03" }), march)).toBe(true);
    expect(jobPaidIn(job({ startDate: "2019-03-01" }), march)).toBe(true);
    expect(jobPaidIn(job({ startDate: "2019-03" }), before)).toBe(false);
    const past = job({ current: false, startDate: "2022-01", endDate: "2024-06" });
    expect(jobPaidIn(past, { start: "2024-06-30", end: "2024-07-13", payday: "2024-07-18" })).toBe(true);
    expect(jobPaidIn(past, { start: "2024-07-01", end: "2024-07-14", payday: "2024-07-19" })).toBe(false);
    expect(jobPaidIn(job(), { start: "2040-01-01", end: "2040-01-14", payday: "2040-01-19" })).toBe(true);
  });
});

describe("A job's pay periods with dates that can't be read", () => {
  const weekly: PaySchedule = { id: "w", name: "Weekly", kind: "weekly", periodStart: "2026-12-14", monthDays: [], everyDays: null, paydayAfter: 0, weekend: "friday-before", createdAt: "" };

  it("treats an unreadable start date as unknown, so a current job shows this period", () => {
    const shown = jobPeriod(job({ startDate: "Spring 2027" }), weekly, "2026-12-16");
    expect(shown?.label).toBe("This period");
    expect(shown?.period.start).toBe("2026-12-14");
    expect(jobPaidIn(job({ startDate: "Spring 2027" }), { start: "2026-12-14", end: "2026-12-20", payday: "2026-12-18" })).toBe(true);
  });

  it("shows no last period for a past job whose end date can't be read", () => {
    expect(jobPeriod(job({ current: false, endDate: "sometime" }), weekly, "2026-12-16")).toBeNull();
    expect(jobPaidIn(job({ current: false, endDate: "sometime" }), { start: "2026-12-14", end: "2026-12-20", payday: "2026-12-18" })).toBe(false);
  });

  it("lists paydays from the start of the period holding the job's first day, so one moved before it isn't lost", () => {
    // Starts Sunday Dec 20; that week's payday falls on Sunday and moves back to Friday Dec 18.
    expect(jobPaydaysFrom(job({ startDate: "2026-12-20" }), weekly)).toBe("2026-12-14");
    expect(jobPaydaysFrom(job({ startDate: "" }), weekly)).toBe("");
    expect(jobPaydaysFrom(job({ startDate: "Spring 2027" }), weekly)).toBe("");
  });
});
