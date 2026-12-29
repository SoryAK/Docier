import { describe, expect, it } from "vitest";
import { comingUp, filterSchedule, jobsOf, paydayWindow, scheduleItems, scheduleJobIds, scheduleKinds, type ScheduleFeed } from "./home-schedule";
import type { PayJob } from "./pay-jobs";
import type { PaySchedule } from "./pay-schedule";
import { EMPTY_PAY } from "./role-pay";

const schedule: PaySchedule = {
  id: "s1",
  name: "Penn biweekly",
  kind: "biweekly",
  periodStart: "2026-12-06",
  monthDays: [],
  everyDays: null,
  paydayAfter: 5,
  weekend: "friday-before",
  createdAt: "2026-12-19T00:00:00.000Z",
};

function job(id: string, title: string, over: Partial<PayJob> = {}): PayJob {
  return { id, title, organization: "Penn Medicine", current: true, startDate: "2023-01-09", endDate: "", pay: { ...EMPTY_PAY, payScheduleId: "s1" }, payHistory: [], ...over };
}

function feed(jobs: PayJob[], schedules: PaySchedule[] = [schedule], from = "2026-12-01", to = "2027-01-31"): ScheduleFeed {
  return {
    opportunities: [],
    applications: [],
    interviews: [],
    offers: [],
    plans: [],
    shifts: [
      { id: "sh1", role_id: "nurse", day: "2026-12-12", start: "07:00", end: "19:00", name: "", note: "", series_id: null, role_title: "Registered Nurse", organization: "Penn Medicine", role_current: true, series_size: 1 },
    ],
    pay: { schedules, jobs, from, to },
  };
}

const paydays = (f: ScheduleFeed) => scheduleItems(f).filter((item) => item.kind === "pay");

describe("Paydays on Schedule", () => {
  it("shows one item per payday in the window, named for the job it pays, with its schedule and period", () => {
    const items = paydays(feed([job("nurse", "Registered Nurse")]));
    expect(items.map((item) => item.day)).toEqual(["2026-12-10", "2026-12-24", "2027-01-07", "2027-01-21"]);
    expect(items[1]).toMatchObject({
      kind: "pay",
      id: "pay:s1:2026-12-24",
      parentId: "",
      time: null,
      until: null,
      title: "Payday · Registered Nurse",
      detail: "Penn biweekly",
      jobs: ["nurse"],
      period: { start: "2026-12-06", end: "2026-12-19" },
    });
  });

  it("names how many jobs one payday pays", () => {
    const items = paydays(feed([job("nurse", "Registered Nurse"), job("clerk", "Unit Clerk")]));
    expect(items[0]).toMatchObject({ title: "Payday · 2 jobs", jobs: ["nurse", "clerk"] });
  });

  it("shows no payday before a job started or after a past job ended, and none for a schedule no job uses", () => {
    const starts = paydays(feed([job("nurse", "Registered Nurse", { startDate: "2026-12-20" })]));
    expect(starts.map((item) => item.day)).toEqual(["2027-01-07", "2027-01-21"]);
    const ended = paydays(feed([job("nurse", "Registered Nurse", { current: false, startDate: "2022-01", endDate: "2026-12" })]));
    expect(ended.map((item) => item.day)).toEqual(["2026-12-10", "2026-12-24", "2027-01-07"]);
    expect(paydays(feed([job("nurse", "Registered Nurse", { pay: { ...EMPTY_PAY, payScheduleId: null } })]))).toEqual([]);
    expect(paydays(feed([job("nurse", "Registered Nurse")], [{ ...schedule, id: "other" }]))).toEqual([]);
  });

  it("keeps a two-job payday under either job in the Filter, and lists Pay only when a payday is on the calendar", () => {
    const items = scheduleItems(feed([job("nurse", "Registered Nurse"), job("clerk", "Unit Clerk")]));
    const pay = items.find((item) => item.kind === "pay")!;
    expect(jobsOf(pay)).toEqual(["nurse", "clerk"]);
    expect(filterSchedule(items, { kinds: [], job: "clerk" }).filter((item) => item.kind === "pay")).toHaveLength(4);
    expect(filterSchedule(items, { kinds: ["pay"], job: "" }).every((item) => item.kind === "pay")).toBe(true);
    expect(scheduleKinds(items, false).map((kind) => kind.label)).toEqual(["Shifts", "Pay"]);
    expect(scheduleKinds(scheduleItems({ ...feed([]), pay: undefined }), false).map((kind) => kind.label)).toEqual(["Shifts"]);
    expect(scheduleJobIds(items)).toEqual(["nurse", "clerk"]);
  });

  it("shows no paydays, and doesn't fail, when it isn't given days to show them for", () => {
    const f = feed([job("nurse", "Registered Nurse")], [schedule], "", "");
    expect(() => scheduleItems(f)).not.toThrow();
    expect(paydays(f)).toEqual([]);
  });

  it("shows no paydays for a past job with no end date, since when it ended isn't known", () => {
    expect(paydays(feed([job("nurse", "Registered Nurse", { current: false, endDate: "" })]))).toEqual([]);
  });

  it("lists only each schedule's next payday in Coming up", () => {
    const clerk = job("clerk", "Unit Clerk", { pay: { ...EMPTY_PAY, payScheduleId: "s2" } });
    const items = scheduleItems(feed([job("nurse", "Registered Nurse"), clerk], [schedule, { ...schedule, id: "s2", name: "Second", periodStart: "2026-12-13" }], "2026-12-01", "2027-06-30"));
    const listed = comingUp(items, "2026-12-14").days.flatMap((day) => day.items).filter((item) => item.kind === "pay");
    expect(listed.map((item) => item.id)).toEqual(["pay:s2:2026-12-17", "pay:s1:2026-12-24"]);
  });

  it("asks for two years before and after today", () => {
    expect(paydayWindow("2026-12-19")).toEqual({ from: "2024-12-19", to: "2028-12-19" });
    expect(paydayWindow("2028-02-29")).toEqual({ from: "2026-02-28", to: "2030-02-28" });
  });
});

describe("Review fixes for paydays on Schedule", () => {
  it("pays a past job that ended in a year alone through that year's last day", () => {
    const items = paydays(feed([job("nurse", "Registered Nurse", { current: false, endDate: "2026" })]));
    // Jan 7 pays for Dec 20 – Jan 2, which still has days of 2026 in it; Jan 21 pays only for 2027.
    expect(items.map((item) => item.day)).toEqual(["2026-12-10", "2026-12-24", "2027-01-07"]);
  });

  it("makes one payday of the periods paid on the same day", () => {
    const daily: PaySchedule = { ...schedule, kind: "every-n-days", everyDays: 1, periodStart: "2026-12-01", paydayAfter: 0, weekend: "monday-after" };
    const items = paydays(feed([job("nurse", "Registered Nurse")], [daily], "2026-12-11", "2026-12-15"));
    const monday = items.filter((item) => item.day === "2026-12-14");
    expect(monday).toHaveLength(1);
    expect(monday[0]).toMatchObject({ id: "pay:s1:2026-12-14", jobs: ["nurse"], period: { start: "2026-12-12", end: "2026-12-14" } });
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it("names a payday's job by its organization when it has no title", () => {
    const items = paydays(feed([job("nurse", "  ")]));
    expect(items[0]!.title).toBe("Payday · Penn Medicine");
  });
});
