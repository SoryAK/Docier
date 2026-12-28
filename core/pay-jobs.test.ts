import { describe, expect, it } from "vitest";
import { jobPaidIn, type PayJob } from "./pay-jobs";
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
