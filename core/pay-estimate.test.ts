import { describe, expect, it } from "vitest";
import { estimatePeriod, estimateText, jobPaidIn, periodMinutes, rateOn, shiftMinutes, type PayJob, type PayShift } from "./pay-estimate";
import type { PaySchedule } from "./pay-schedule";
import { EMPTY_PAY, type PayEvent, type RolePay } from "./role-pay";

const schedule: PaySchedule = {
  id: "s",
  name: "Penn biweekly",
  kind: "biweekly",
  periodStart: "2026-12-06",
  monthDays: [],
  everyDays: null,
  paydayAfter: 5,
  weekend: "friday-before",
  createdAt: "2026-12-19T00:00:00.000Z",
};
const period = { start: "2026-12-06", end: "2026-12-19", payday: "2026-12-24" };
const hourly = (amount: number | null, over: Partial<RolePay> = {}): RolePay => ({ ...EMPTY_PAY, payType: "hourly", period: "hourly", amount, ...over });

function job(pay: RolePay, payHistory: PayEvent[] = [], over: Partial<PayJob> = {}): PayJob {
  return { id: "nurse", title: "Registered Nurse", organization: "Penn Medicine", current: true, startDate: "2023-01-09", endDate: "", pay, payHistory, ...over };
}

/** Three twelve-hour shifts: Dec 7, Dec 12 and Dec 13. */
const shifts: PayShift[] = [
  { role_id: "nurse", day: "2026-12-07", start: "07:00", end: "19:00" },
  { role_id: "nurse", day: "2026-12-12", start: "07:00", end: "19:00" },
  { role_id: "nurse", day: "2026-12-13", start: "07:00", end: "19:00" },
  { role_id: "clerk", day: "2026-12-08", start: "09:00", end: "17:00" },
];

describe("Hours in a pay period", () => {
  it("measures a shift by its clock, running past midnight when it ends earlier than it starts", () => {
    expect(shiftMinutes("19:00", "07:00")).toBe(720);
    expect(shiftMinutes("09:00", "17:30")).toBe(510);
  });

  it("counts a shift in the period its start day falls in, whole, and only for its job", () => {
    const overnight: PayShift[] = [{ role_id: "nurse", day: "2026-12-19", start: "19:00", end: "07:00" }];
    expect(periodMinutes(overnight, "nurse", period)).toBe(720);
    expect(periodMinutes(overnight, "nurse", { start: "2026-12-20", end: "2027-01-02", payday: "2027-01-07" })).toBe(0);
    expect(periodMinutes(shifts, "nurse", period)).toBe(36 * 60);
    expect(periodMinutes(shifts, "clerk", period)).toBe(8 * 60);
  });
});

describe("The rate on a day", () => {
  it("uses the latest change on or before the day, the stored rate with no changes, and says when none is on record", () => {
    expect(rateOn(hourly(24.5), [], "2026-12-07")).toBe(24.5);
    const raise: PayEvent = { id: "r", date: "2024-03-15", kind: "raise", amount: 26, note: "" };
    expect(rateOn(hourly(26), [raise], "2024-03-15")).toBe(26);
    expect(rateOn(hourly(26), [raise], "2024-03-14")).toBe("unknown");
    const start: PayEvent = { id: "a", date: "2023-01-09", kind: "adjustment", amount: 24.5, note: "Starting rate" };
    expect(rateOn(hourly(26), [start, raise], "2024-03-14")).toBe(24.5);
  });

  it("counts an older month-only change from its 1st, and never takes a bonus as a rate", () => {
    const old: PayEvent = { id: "o", date: "2024-03", kind: "raise", amount: 25, note: "" };
    expect(rateOn(hourly(25), [old], "2024-03-01")).toBe(25);
    expect(rateOn(hourly(25), [old], "2024-02-29")).toBe("unknown");
    const bonus: PayEvent = { id: "b", date: "2024-05-01", kind: "bonus", amount: 500, note: "" };
    expect(rateOn(hourly(25), [old, bonus], "2024-06-01")).toBe(25);
  });
});

describe("Estimating a period", () => {
  it("multiplies an hourly job's hours by its rate", () => {
    expect(estimatePeriod(job(hourly(24.5)), schedule, period, shifts)).toEqual({ minutes: 2160, rates: [24.5], amount: 882, unknownMinutes: 0, basis: "hourly" });
  });

  it("pays shifts before a mid-period raise at the old rate and from it at the new one", () => {
    const history: PayEvent[] = [
      { id: "a", date: "2023-01-09", kind: "adjustment", amount: 24.5, note: "Starting rate" },
      { id: "r", date: "2026-12-12", kind: "raise", amount: 26, note: "" },
    ];
    expect(estimatePeriod(job(hourly(26), history), schedule, period, shifts)).toEqual({ minutes: 2160, rates: [24.5, 26], amount: 918, unknownMinutes: 0, basis: "hourly" });
  });

  it("divides a salary by the periods in a year, at the rate on the period's last day", () => {
    const salary = { ...EMPTY_PAY, payType: "salary" as const, period: "annual" as const, amount: 62000 };
    expect(estimatePeriod(job(salary), schedule, period, shifts)).toMatchObject({ amount: 2384.62, rates: [62000], basis: "salary" });
  });

  it("gives no dollars for a contract, a job with no rate, or hours with no rate on record", () => {
    expect(estimatePeriod(job(hourly(40, { payType: "contract" })), schedule, period, shifts)).toMatchObject({ amount: null, basis: "contract", minutes: 2160 });
    expect(estimatePeriod(job(hourly(null)), schedule, period, shifts)).toMatchObject({ amount: null, basis: "no-rate" });
    const late: PayEvent[] = [{ id: "r", date: "2026-12-13", kind: "raise", amount: 26, note: "" }];
    expect(estimatePeriod(job(hourly(26), late), schedule, period, shifts)).toEqual({ minutes: 2160, rates: [26], amount: 312, unknownMinutes: 1440, basis: "hourly" });
    const later: PayEvent[] = [{ id: "r", date: "2027-01-04", kind: "raise", amount: 26, note: "" }];
    expect(estimatePeriod(job(hourly(26), later), schedule, period, shifts)).toMatchObject({ amount: null, unknownMinutes: 2160, basis: "rate-unknown" });
  });

  it("writes the estimate as a line", () => {
    expect(estimateText({ minutes: 2160, rates: [24.5], amount: 882, unknownMinutes: 0, basis: "hourly" }, "USD")).toBe("36 h · about $882.00 at $24.50/hr, estimate, before deductions");
    expect(estimateText({ minutes: 2160, rates: [24.5, 26], amount: 918, unknownMinutes: 0, basis: "hourly" }, "USD")).toBe("36 h · about $918.00 at $24.50–$26/hr, estimate, before deductions");
    expect(estimateText({ minutes: 2160, rates: [], amount: null, unknownMinutes: 0, basis: "contract" }, "USD")).toBe("36 h · contract, no estimate");
    expect(estimateText({ minutes: 2160, rates: [], amount: null, unknownMinutes: 0, basis: "no-rate" }, "USD")).toBe("36 h · no rate");
    expect(estimateText({ minutes: 2160, rates: [], amount: null, unknownMinutes: 2160, basis: "rate-unknown" }, "USD")).toBe("36 h · No rate on record for this period");
    expect(estimateText({ minutes: 2160, rates: [26], amount: 312, unknownMinutes: 1440, basis: "hourly" }, "USD")).toBe("36 h · about $312.00 at $26/hr for 12 h, estimate, before deductions · 24 h with no rate on record");
    expect(estimateText({ minutes: 0, rates: [62000], amount: 2384.62, unknownMinutes: 0, basis: "salary" }, "USD")).toBe("about $2,384.62 of $62,000/yr, estimate, before deductions");
  });
});

describe("Which jobs a payday pays", () => {
  it("treats month-only and day dates alike, and stops after a past job's end", () => {
    const march = { start: "2019-02-24", end: "2019-03-09", payday: "2019-03-14" };
    const before = { start: "2019-02-10", end: "2019-02-23", payday: "2019-02-28" };
    expect(jobPaidIn(job(hourly(20), [], { startDate: "2019-03" }), march)).toBe(true);
    expect(jobPaidIn(job(hourly(20), [], { startDate: "2019-03-01" }), march)).toBe(true);
    expect(jobPaidIn(job(hourly(20), [], { startDate: "2019-03" }), before)).toBe(false);
    const past = job(hourly(20), [], { current: false, startDate: "2022-01", endDate: "2024-06" });
    expect(jobPaidIn(past, { start: "2024-06-30", end: "2024-07-13", payday: "2024-07-18" })).toBe(true);
    expect(jobPaidIn(past, { start: "2024-07-01", end: "2024-07-14", payday: "2024-07-19" })).toBe(false);
    expect(jobPaidIn(job(hourly(20), [], { current: true, endDate: "" }), { start: "2040-01-01", end: "2040-01-14", payday: "2040-01-19" })).toBe(true);
  });
});
