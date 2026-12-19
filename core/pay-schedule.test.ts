import { describe, expect, it } from "vitest";
import {
  legacyFrequency,
  payScheduleSummary,
  periodOn,
  periodsBetween,
  periodsPerYear,
  preparePaySchedule,
  type PaySchedule,
} from "./pay-schedule";

let n = 0;
const makeId = () => `s${++n}`;
const NOW = "2026-12-19T12:00:00.000Z";

function schedule(over: Partial<PaySchedule>): PaySchedule {
  return {
    id: "s",
    name: "Penn biweekly",
    kind: "biweekly",
    periodStart: "2026-12-06",
    monthDays: [],
    everyDays: null,
    paydayAfter: 5,
    weekend: "friday-before",
    createdAt: NOW,
    ...over,
  };
}

function made(input: Record<string, unknown>, others: PaySchedule[] = [], saved?: PaySchedule) {
  return preparePaySchedule(input, others, makeId, NOW, saved);
}

describe("Pay schedules", () => {
  it("keeps a trimmed name and fills in the defaults", () => {
    const two = made({ name: "  Penn biweekly ", kind: "biweekly", periodStart: "2026-12-06" });
    expect(two).toMatchObject({ ok: true, value: { name: "Penn biweekly", paydayAfter: 5, weekend: "friday-before", monthDays: [], everyDays: null } });
    expect(made({ name: "Mid and end", kind: "semimonthly" })).toMatchObject({ ok: true, value: { monthDays: [1, 16], periodStart: null } });
    expect(made({ name: "Monthly", kind: "monthly" })).toMatchObject({ ok: true, value: { monthDays: [1] } });
    expect(made({ name: "Every ten", kind: "every-n-days", everyDays: 10, periodStart: "2026-01-01" })).toMatchObject({ ok: true, value: { everyDays: 10 } });
  });

  it("refuses what doesn't make a schedule, and says why", () => {
    const penn = schedule({ id: "penn" });
    expect(made({ name: "", kind: "weekly", periodStart: "2026-12-06" })).toEqual({ ok: false, error: "name-required" });
    expect(made({ name: "x".repeat(61), kind: "weekly", periodStart: "2026-12-06" })).toEqual({ ok: false, error: "name-too-long" });
    expect(made({ name: "penn BIWEEKLY", kind: "weekly", periodStart: "2026-12-06" }, [penn])).toEqual({ ok: false, error: "name-taken" });
    expect(made({ name: "Penn biweekly", kind: "weekly", periodStart: "2026-12-06" }, [penn], penn)).toMatchObject({ ok: true, value: { id: "penn", createdAt: NOW } });
    expect(made({ name: "A", kind: "yearly" })).toEqual({ ok: false, error: "kind-invalid" });
    expect(made({ name: "A", kind: "biweekly" })).toEqual({ ok: false, error: "period-start-invalid" });
    expect(made({ name: "A", kind: "biweekly", periodStart: "2026-02-30" })).toEqual({ ok: false, error: "period-start-invalid" });
    expect(made({ name: "A", kind: "every-n-days", everyDays: 0, periodStart: "2026-01-01" })).toEqual({ ok: false, error: "every-days-invalid" });
    expect(made({ name: "A", kind: "every-n-days", everyDays: 91, periodStart: "2026-01-01" })).toEqual({ ok: false, error: "every-days-invalid" });
    expect(made({ name: "A", kind: "weekly", periodStart: "2026-12-06", paydayAfter: 32 })).toEqual({ ok: false, error: "payday-after-invalid" });
    expect(made({ name: "A", kind: "weekly", periodStart: "2026-12-06", weekend: "sunday" })).toEqual({ ok: false, error: "weekend-invalid" });
    expect(made({ name: "A", kind: "semimonthly", monthDays: [15] })).toEqual({ ok: false, error: "month-days-invalid" });
    expect(made({ name: "A", kind: "semimonthly", monthDays: [15, 15] })).toEqual({ ok: false, error: "month-days-invalid" });
    expect(made({ name: "A", kind: "monthly", monthDays: [32] })).toEqual({ ok: false, error: "month-days-invalid" });
  });

  it("works out a two-weekly period forwards and backwards from its start", () => {
    const s = schedule({});
    expect(periodOn(s, "2026-12-19")).toEqual({ start: "2026-12-06", end: "2026-12-19", payday: "2026-12-24" });
    expect(periodOn(s, "2026-12-05")).toEqual({ start: "2026-11-22", end: "2026-12-05", payday: "2026-12-10" });
    expect(periodOn(s, "2026-12-06").start).toBe("2026-12-06");
  });

  it("runs every N days backwards from the period start too", () => {
    const s = schedule({ kind: "every-n-days", everyDays: 10, periodStart: "2026-01-01" });
    expect(periodOn(s, "2025-12-31")).toMatchObject({ start: "2025-12-22", end: "2025-12-31" });
    expect(periodOn(s, "2026-01-11")).toMatchObject({ start: "2026-01-11", end: "2026-01-20" });
  });

  it("clamps twice-a-month days to short months, and the periods tile every day once", () => {
    const s = schedule({ kind: "semimonthly", periodStart: null, monthDays: [15, 31] });
    expect(periodOn(s, "2027-02-20")).toMatchObject({ start: "2027-02-15", end: "2027-02-27" });
    expect(periodOn(s, "2027-03-01")).toMatchObject({ start: "2027-02-28", end: "2027-03-14" });
    expect(periodOn(s, "2027-04-20")).toMatchObject({ start: "2027-04-15", end: "2027-04-29" });
    expect(periodOn(s, "2027-05-01")).toMatchObject({ start: "2027-04-30", end: "2027-05-14" });
    let day = "2027-01-01";
    let previousEnd = "";
    while (day < "2028-01-01") {
      const period = periodOn(s, day);
      if (previousEnd) expect(period.start > previousEnd).toBe(true);
      expect(period.start <= day && day <= period.end).toBe(true);
      previousEnd = period.end;
      day = nextDay(period.end);
      expect(periodOn(s, day).start).toBe(day);
    }
  });

  it("runs monthly from a day past the month's end on that month's last day", () => {
    const s = schedule({ kind: "monthly", periodStart: null, monthDays: [31] });
    expect(periodOn(s, "2027-02-10")).toMatchObject({ start: "2027-01-31", end: "2027-02-27" });
  });

  it("moves a weekend payday by its rule, without moving its period", () => {
    const base = schedule({ kind: "weekly", periodStart: "2027-02-23" }); // Tue to Mon
    const period = periodOn(base, "2027-03-01");
    expect(period).toEqual({ start: "2027-02-23", end: "2027-03-01", payday: "2027-03-05" });
    expect(periodOn({ ...base, weekend: "monday-after" }, "2027-03-01").payday).toBe("2027-03-08");
    expect(periodOn({ ...base, weekend: "keep" }, "2027-03-01").payday).toBe("2027-03-06");
    const crossing = schedule({ kind: "weekly", periodStart: "2027-01-26", paydayAfter: 4, weekend: "monday-after" }); // ends Mon Feb 1? no: Tue Jan 26 – Mon Feb 1
    expect(periodOn(crossing, "2027-01-27")).toEqual({ start: "2027-01-26", end: "2027-02-01", payday: "2027-02-05" });
    const intoMarch = schedule({ kind: "weekly", periodStart: "2027-02-21", paydayAfter: 6, weekend: "monday-after" }); // Sun Feb 21 – Sat Feb 27, +6 = Fri Mar 5
    expect(periodOn(intoMarch, "2027-02-25").payday).toBe("2027-03-05");
    const satPay = schedule({ kind: "weekly", periodStart: "2027-02-22", paydayAfter: 6, weekend: "monday-after" }); // Mon Feb 22 – Sun Feb 28, +6 = Sat Mar 6 -> Mon Mar 8
    expect(periodOn(satPay, "2027-02-25")).toEqual({ start: "2027-02-22", end: "2027-02-28", payday: "2027-03-08" });
  });

  it("lists the periods whose payday falls in a range, oldest first", () => {
    const s = schedule({});
    expect(periodsBetween(s, "2026-12-01", "2026-12-31").map((p) => p.payday)).toEqual(["2026-12-10", "2026-12-24"]);
    expect(periodsBetween(s, "2026-12-11", "2026-12-23")).toEqual([]);
  });

  it("counts periods in a year, and names the old frequency each kind had", () => {
    expect(periodsPerYear(schedule({ kind: "weekly" }))).toBe(52);
    expect(periodsPerYear(schedule({}))).toBe(26);
    expect(periodsPerYear(schedule({ kind: "semimonthly" }))).toBe(24);
    expect(periodsPerYear(schedule({ kind: "monthly" }))).toBe(12);
    expect(periodsPerYear(schedule({ kind: "every-n-days", everyDays: 14 }))).toBe(365 / 14);
    expect(legacyFrequency("biweekly")).toBe("biweekly");
    expect(legacyFrequency("every-n-days")).toBe("");
  });

  it("sums a schedule up in a line", () => {
    expect(payScheduleSummary(schedule({}))).toBe("Every two weeks · paid 5 days after");
    expect(payScheduleSummary(schedule({ kind: "every-n-days", everyDays: 10, paydayAfter: 0 }))).toBe("Every 10 days · paid the same day");
    expect(payScheduleSummary(schedule({ kind: "monthly", paydayAfter: 1 }))).toBe("Monthly · paid 1 day after");
  });
});

function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}
