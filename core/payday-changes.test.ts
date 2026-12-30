import { describe, expect, it } from "vitest";
import { scheduleItems, type ScheduleFeed } from "./home-schedule";
import type { PayJob } from "./pay-jobs";
import type { PaySchedule } from "./pay-schedule";
import { EMPTY_PAY } from "./role-pay";
import { changeFor, changesFor, changeSummary, coversPayday, moveFor, paydayMark, preparePaydayChange, type PaydayChange } from "./payday-changes";

const NOW = "2026-12-19T10:00:00.000Z";
let n = 0;
const makeId = () => `c${++n}`;
const base = { scheduleId: "s1", jobId: "nurse", from: "2026-12-24", through: "2026-12-24", note: "" };
const prepare = (input: Record<string, unknown>) => preparePaydayChange({ ...base, ...input }, makeId, NOW);

describe("What each answer needs", () => {
  it("not paid needs nothing more, and keeps why", () => {
    const made = prepare({ outcome: "not-paid", note: "  Payroll error, paid with the next check " });
    expect(made).toMatchObject({ ok: true, value: { outcome: "not-paid", note: "Payroll error, paid with the next check", paidOn: null, amount: null, rate: null } });
  });

  it("paid late needs the day it came, after the payday, and may keep an amount", () => {
    expect(prepare({ outcome: "paid-late" })).toEqual({ ok: false, error: "paid-on-required" });
    expect(prepare({ outcome: "paid-late", paidOn: "2026-12-24" })).toEqual({ ok: false, error: "paid-on-after-payday" });
    expect(prepare({ outcome: "paid-late", paidOn: "2026-02-30" })).toEqual({ ok: false, error: "paid-on-invalid" });
    expect(prepare({ outcome: "paid-late", paidOn: "2026-12-26", amount: 931 })).toMatchObject({ ok: true, value: { paidOn: "2026-12-26", amount: 931 } });
  });

  it("a different amount needs the amount; a different rate needs the rate", () => {
    expect(prepare({ outcome: "different-amount" })).toEqual({ ok: false, error: "amount-required" });
    expect(prepare({ outcome: "different-amount", amount: -5 })).toEqual({ ok: false, error: "amount-invalid" });
    expect(prepare({ outcome: "different-amount", amount: 812.5 })).toMatchObject({ ok: true, value: { amount: 812.5 } });
    expect(prepare({ outcome: "different-rate" })).toEqual({ ok: false, error: "rate-required" });
    expect(prepare({ outcome: "different-rate", rate: 26, through: null })).toMatchObject({ ok: true, value: { rate: 26, through: null } });
  });

  it("moved needs the new day, is one payday only, and is the schedule's, not a job's", () => {
    expect(prepare({ outcome: "moved", jobId: null })).toEqual({ ok: false, error: "paid-on-required" });
    expect(prepare({ outcome: "moved", jobId: null, paidOn: "2026-12-24" })).toEqual({ ok: false, error: "moved-same-day" });
    expect(prepare({ outcome: "moved", jobId: null, paidOn: "2026-12-23", through: "2027-01-07" })).toEqual({ ok: false, error: "moved-one-payday" });
    expect(prepare({ outcome: "moved", jobId: "nurse", paidOn: "2026-12-23" })).toEqual({ ok: false, error: "moved-no-job" });
    expect(prepare({ outcome: "moved", jobId: null, paidOn: "2026-12-23" })).toMatchObject({ ok: true, value: { jobId: null, paidOn: "2026-12-23" } });
  });

  it("every other answer is for a job, from a payday through one on or after it", () => {
    expect(prepare({ outcome: "not-paid", jobId: null })).toEqual({ ok: false, error: "job-required" });
    expect(prepare({ outcome: "sort-of" })).toEqual({ ok: false, error: "outcome-invalid" });
    expect(prepare({ outcome: "not-paid", from: "Dec 24" })).toEqual({ ok: false, error: "from-invalid" });
    expect(prepare({ outcome: "not-paid", through: "2026-12-10" })).toEqual({ ok: false, error: "through-invalid" });
    expect(prepare({ outcome: "not-paid", note: "x".repeat(501) })).toEqual({ ok: false, error: "note-too-long" });
    expect(prepare({ outcome: "not-paid", scheduleId: "" })).toEqual({ ok: false, error: "schedule-required" });
  });

  it("keeps out what another answer would use", () => {
    expect(prepare({ outcome: "not-paid", paidOn: "2026-12-26", amount: 3, rate: 4 })).toMatchObject({ ok: true, value: { paidOn: null, amount: null, rate: null } });
  });
});

const change = (over: Partial<PaydayChange>): PaydayChange => ({
  id: "c",
  scheduleId: "s1",
  jobId: "nurse",
  from: "2026-12-24",
  through: "2026-12-24",
  outcome: "not-paid",
  paidOn: null,
  amount: null,
  rate: null,
  note: "",
  createdAt: NOW,
  ...over,
});

describe("Which change covers a payday", () => {
  it("covers just this payday, a run, or this one and every one after, for its job and schedule only", () => {
    const just = change({ id: "just" });
    const run = change({ id: "run", from: "2027-01-07", through: "2027-02-04" });
    const after = change({ id: "after", from: "2027-03-04", through: null });
    const all = [just, run, after];
    expect(changeFor(all, "s1", "nurse", "2026-12-24")?.id).toBe("just");
    expect(changeFor(all, "s1", "nurse", "2027-01-07")?.id).toBe("run");
    expect(changeFor(all, "s1", "nurse", "2027-02-04")?.id).toBe("run");
    expect(changeFor(all, "s1", "nurse", "2027-02-18")).toBeNull();
    expect(changeFor(all, "s1", "nurse", "2028-06-01")?.id).toBe("after");
    expect(changeFor(all, "s1", "clerk", "2026-12-24")).toBeNull();
    expect(changeFor(all, "s2", "nurse", "2026-12-24")).toBeNull();
  });

  it("uses the change made last when two cover one payday, and a move never covers a job", () => {
    const older = change({ id: "older", from: "2026-12-10", through: null, createdAt: "2026-12-01T00:00:00.000Z" });
    const newer = change({ id: "newer", outcome: "paid-late", paidOn: "2026-12-26", createdAt: "2026-12-18T00:00:00.000Z" });
    const moved = change({ id: "moved", jobId: null, outcome: "moved", paidOn: "2026-12-23", createdAt: "2026-12-19T00:00:00.000Z" });
    expect(changeFor([newer, older, moved], "s1", "nurse", "2026-12-24")?.id).toBe("newer");
    expect(moveFor([newer, older, moved], "s1", "2026-12-24")?.id).toBe("moved");
    expect(moveFor([newer, older, moved], "s1", "2027-01-07")).toBeNull();
  });
});

describe("Every change covering a payday", () => {
  it("lists them newest first, so one a newer run covers can still be read, changed and removed", () => {
    const late = change({ id: "late", from: "2027-01-07", through: "2027-01-07", outcome: "paid-late", paidOn: "2027-01-08", createdAt: "2026-12-01T00:00:00.000Z" });
    const run = change({ id: "run", from: "2026-12-24", through: null, createdAt: "2026-12-18T00:00:00.000Z" });
    const moved = change({ id: "moved", jobId: null, outcome: "moved", from: "2027-01-07", through: "2027-01-07", paidOn: "2027-01-06" });
    expect(changesFor([late, run, moved], "s1", "nurse", "2027-01-07").map((c) => c.id)).toEqual(["run", "late"]);
    expect(changesFor([late, run, moved], "s1", "nurse", "2026-12-10")).toEqual([]);
  });
});

describe("How a change reads", () => {
  it("marks a payday in a word or two", () => {
    expect(paydayMark(change({ outcome: "paid" }))).toBe("Paid");
    expect(paydayMark(change({ outcome: "not-paid" }))).toBe("Not paid");
    expect(paydayMark(change({ outcome: "paid-late", paidOn: "2026-12-26" }))).toBe("Paid late");
    expect(paydayMark(change({ outcome: "different-amount", amount: 812.5 }))).toBe("Paid $812.50");
    expect(paydayMark(change({ outcome: "different-rate", rate: 26 }))).toBe("$26.00/hr");
    expect(paydayMark(change({ outcome: "moved", jobId: null, paidOn: "2026-12-23" }))).toBe("Moved");
  });

  it("says what happened and which paydays it covers", () => {
    expect(changeSummary(change({ outcome: "paid-late", paidOn: "2026-12-26", amount: 931 }))).toEqual(["Paid late, on Sat, Dec 26. $931.00 came."]);
    expect(changeSummary(change({ outcome: "not-paid", from: "2026-12-24", through: "2027-01-21" }))).toEqual(["Not paid.", "Paydays Dec 24 through Jan 21"]);
    expect(changeSummary(change({ outcome: "different-rate", rate: 26, through: null }))).toEqual([
      "$26.00/hr for these paydays. The usual rate comes back after.",
      "Dec 24 and every payday after",
    ]);
    expect(changeSummary(change({ outcome: "moved", jobId: null, paidOn: "2026-12-23" }), "Penn biweekly")).toEqual([
      "Moved from Thu, Dec 24 to Wed, Dec 23, for every job Penn biweekly pays.",
    ]);
  });
});

const schedule: PaySchedule = {
  id: "s1",
  name: "Penn biweekly",
  kind: "biweekly",
  periodStart: "2026-12-06",
  monthDays: [],
  everyDays: null,
  paydayAfter: 5,
  weekend: "friday-before",
  createdAt: NOW,
};
const nurse: PayJob = { id: "nurse", title: "Registered Nurse", organization: "Penn Medicine", current: true, startDate: "2023-01-09", endDate: "", pay: { ...EMPTY_PAY, payScheduleId: "s1" }, payHistory: [] };
const clerk: PayJob = { ...nurse, id: "clerk", title: "Unit Clerk" };

function feed(jobs: PayJob[], changes: PaydayChange[]): ScheduleFeed {
  return { opportunities: [], applications: [], interviews: [], offers: [], plans: [], pay: { schedules: [schedule], jobs, changes, from: "2026-12-01", to: "2027-01-31" } };
}
const paydays = (f: ScheduleFeed) => scheduleItems(f).filter((item) => item.kind === "pay");

describe("Changed paydays on Schedule", () => {
  it("marks a not-paid payday in its title", () => {
    const items = paydays(feed([nurse], [change({ outcome: "not-paid" })]));
    expect(items.find((item) => item.payday === "2026-12-24")?.title).toBe("Payday · Registered Nurse · Not paid");
    expect(items.find((item) => item.payday === "2027-01-07")?.title).toBe("Payday · Registered Nurse");
  });

  it("shows a moved payday on its new day, keeping the payday the schedule made", () => {
    const items = paydays(feed([nurse, clerk], [change({ jobId: null, outcome: "moved", paidOn: "2026-12-23" })]));
    const moved = items.find((item) => item.payday === "2026-12-24")!;
    expect(moved).toMatchObject({ day: "2026-12-23", id: "pay:s1:2026-12-24", title: "Payday · 2 jobs · Moved" });
  });

  it("says how many of a payday's jobs were changed", () => {
    const items = paydays(feed([nurse, clerk], [change({ outcome: "not-paid" })]));
    expect(items.find((item) => item.payday === "2026-12-24")?.title).toBe("Payday · 2 jobs · 1 changed");
  });
});

describe("Review fixes for payday changes", () => {
  it("refuses an amount or rate that rounds to nothing or is too large to keep", () => {
    expect(prepare({ outcome: "different-amount", amount: "0.001" })).toEqual({ ok: false, error: "amount-invalid" });
    expect(prepare({ outcome: "different-amount", amount: "1e308" })).toEqual({ ok: false, error: "amount-invalid" });
    expect(prepare({ outcome: "different-rate", rate: "0.004" })).toEqual({ ok: false, error: "rate-invalid" });
    expect(prepare({ outcome: "different-rate", rate: "1e308" })).toEqual({ ok: false, error: "rate-invalid" });
    expect(prepare({ outcome: "different-amount", amount: "0.005" })).toMatchObject({ ok: true, value: { amount: 0.01 } });
  });

  it("shows a payday moved into the days Schedule shows, though the schedule made it before them", () => {
    const moved = change({ jobId: null, outcome: "moved", paidOn: "2027-01-02" });
    const later = { ...feed([nurse], [moved]), pay: { ...feed([nurse], [moved]).pay!, from: "2027-01-01", to: "2027-01-31" } };
    expect(paydays(later).find((item) => item.payday === "2026-12-24")).toMatchObject({ day: "2027-01-02", id: "pay:s1:2026-12-24", period: { start: "2026-12-06", end: "2026-12-19" } });
  });

  it("says whether a change still covers a payday the schedule makes, one that pays its job", () => {
    const weekly: PaySchedule = { ...schedule, kind: "weekly", weekend: "keep" };
    const brief: PayJob = { ...nurse, current: false, startDate: "2026-12-10", endDate: "2026-12-10" };
    // Dec 6–12 is paid Dec 17, five days after.
    expect(coversPayday(change({ from: "2026-12-17", through: "2026-12-17" }), weekly, brief)).toBe(true);
    // Twelve days after: Dec 17 pays Nov 29 – Dec 5, which the job never worked.
    const later = { ...weekly, paydayAfter: 12 };
    expect(coversPayday(change({ from: "2026-12-17", through: "2026-12-17" }), later, brief)).toBe(false);
    expect(coversPayday(change({ from: "2026-12-17", through: "2026-12-17" }), later, null)).toBe(true);
    expect(coversPayday(change({ from: "2026-12-18", through: "2026-12-18" }), later, null)).toBe(false);
    // A run whose ends are no longer paydays still covers the ones between.
    expect(coversPayday(change({ from: "2026-12-16", through: "2027-01-02" }), later, null)).toBe(true);
    expect(coversPayday(change({ from: "2026-12-18", through: null }), later, null)).toBe(true);
  });
});
