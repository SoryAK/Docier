import { describe, expect, it } from "vitest";
import { EMPTY_PAY, PAY_HISTORY_MAX, applyRateChange, payHistoryFits, daysLeft, differentialText, formatPay, payEventText, paySummary, preparePayAndBenefits, rateSince, type PayAndBenefits, type PayEvent } from "./role-pay";

let n = 0;
const makeId = () => `id${++n}`;

describe("pay and benefits", () => {
  it("takes the rate, differentials, history, benefits, and time off", () => {
    const result = preparePayAndBenefits(
      {
        compensation: {
          currency: "usd",
          amount: "24.5",
          payType: "hourly",
          frequency: "biweekly",
          overtimeRate: 1.5,
          differentials: [{ label: "Nights", amount: 2, unit: "per-hour" }],
          bonusNotes: " Yearly, up to 5% ",
        },
        payHistory: [
          { date: "2023-01", kind: "raise", amount: 26 },
          { date: "2022-12", kind: "bonus", amount: 500, note: "Holiday" },
        ],
        benefits: ["Health", "health", "Dental", "  Boot allowance "],
        timeOff: [
          { year: 2022, kind: "pto", total: 10, used: 4 },
          { year: 2023, kind: "pto", total: 15, used: 2, carriedOver: 3 },
        ],
        paidTimeOff: "Accrues each pay period.",
      },
      { ...EMPTY_PAY, visibility: "public" },
      makeId,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const value = result.value;
    expect(value.compensation).toMatchObject({ currency: "USD", amount: 24.5, period: "hourly", payType: "hourly", frequency: "biweekly", overtimeRate: 1.5, bonusNotes: "Yearly, up to 5%" });
    // This form never changes whether pay is published.
    expect(value.compensation.visibility).toBe("public");
    expect(value.compensation.differentials).toEqual([{ id: expect.any(String), label: "Nights", amount: 2, unit: "per-hour" }]);
    expect(value.payHistory.map((event) => event.date)).toEqual(["2022-12", "2023-01"]);
    expect(value.benefits).toEqual(["Health", "Dental", "Boot allowance"]);
    expect(value.timeOff.map((item) => item.year)).toEqual([2023, 2022]);
  });

  it("puts salary per year and hourly per hour; a contract says which", () => {
    const period = (payType: string, given?: string) => {
      const result = preparePayAndBenefits({ compensation: { payType, period: given, amount: 10 } }, EMPTY_PAY, makeId);
      return result.ok ? result.value.compensation.period : null;
    };
    expect(period("salary", "hourly")).toBe("annual");
    expect(period("hourly", "annual")).toBe("hourly");
    expect(period("contract", "hourly")).toBe("hourly");
    expect(period("contract")).toBe("annual");
  });

  it("refuses what isn't a rate, a month, a kind, or a day count", () => {
    const bad: Array<[unknown, string]> = [
      [{ compensation: { currency: "dollars" } }, "currency-invalid"],
      [{ compensation: { amount: -1 } }, "amount-invalid"],
      [{ compensation: { payType: "tips" } }, "pay-type-invalid"],
      [{ compensation: { frequency: "daily" } }, "frequency-invalid"],
      [{ compensation: { overtimeRate: 9 } }, "overtime-invalid"],
      [{ compensation: { differentials: [{ label: "", amount: 2 }] } }, "differential-invalid"],
      [{ payHistory: [{ date: "2023", kind: "raise" }] }, "pay-event-date-invalid"],
      [{ payHistory: [{ date: "2023-01", kind: "gift" }] }, "pay-event-kind-invalid"],
      [{ timeOff: [{ year: 23, kind: "pto" }] }, "time-off-year-invalid"],
      [{ timeOff: [{ year: 2023, kind: "nap" }] }, "time-off-kind-invalid"],
      [{ timeOff: [{ year: 2023, kind: "pto", used: 400 }] }, "time-off-days-invalid"],
    ];
    for (const [input, error] of bad) {
      expect(preparePayAndBenefits(input as never, EMPTY_PAY, makeId)).toEqual({ ok: false, error });
    }
  });

  it("reads pay, events, and balances the way people say them", () => {
    expect(formatPay(24.5, "USD", "hourly")).toBe("$24.50/hr");
    expect(formatPay(62000, "USD", "annual")).toBe("$62,000/yr");
    const pay = { currency: "USD", period: "hourly" as const };
    expect(payEventText({ id: "a", date: "2023-01", kind: "raise", amount: 26, note: "" }, pay)).toBe("Raise to $26/hr");
    expect(payEventText({ id: "b", date: "2022-12", kind: "bonus", amount: 500, note: "Holiday" }, pay)).toBe("Bonus of $500 · Holiday");
    expect(daysLeft({ id: "t", year: 2023, kind: "pto", total: 15, used: 2, carriedOver: 3 })).toBe(16);
    expect(
      paySummary({
        compensation: { ...EMPTY_PAY, amount: 24.5, period: "hourly", frequency: "biweekly" },
        benefits: ["Health", "Dental"],
        timeOff: [{ id: "t", year: 2023, kind: "pto", total: 15, used: 2, carriedOver: 3 }],
      }),
    ).toBe("$24.50/hr · Every two weeks · 2 benefits · 16 PTO days left (2023)");
    expect(paySummary({ compensation: EMPTY_PAY, benefits: [], timeOff: [] })).toBe("");
  });
});

describe("a pay differential", () => {
  it("reads in the pay's own currency, or as a percent", () => {
    expect(differentialText({ id: "a", label: "Weekend", amount: 2, unit: "per-hour" }, "USD")).toBe("+$2/hr");
    expect(differentialText({ id: "b", label: "Nights", amount: 1.25, unit: "per-hour" }, "EUR")).toBe("+€1.25/hr");
    expect(differentialText({ id: "c", label: "Holiday", amount: 10, unit: "percent" }, "USD")).toBe("+10%");
  });
});

describe("Changing the rate", () => {
  const hourly = (amount: number | null, payHistory: PayEvent[] = []): PayAndBenefits => ({
    compensation: { ...EMPTY_PAY, payType: "hourly", period: "hourly", amount },
    payHistory,
    benefits: [],
    benefitNotes: "",
    timeOff: [],
    paidTimeOff: "",
  });
  let id = 0;
  const nextId = () => `c${++id}`;
  const shape = (value: PayAndBenefits) => value.payHistory.map(({ date, kind, amount, note }) => ({ date, kind, amount, note }));

  it("from a day on, keeps the old rate as the starting rate and logs a raise that day", () => {
    const next = applyRateChange(hourly(26), hourly(24.5), "now", "2026-12-21", "2023-01-09", nextId);
    expect(shape(next)).toEqual([
      { date: "2023-01-09", kind: "adjustment", amount: 24.5, note: "Starting rate" },
      { date: "2026-12-21", kind: "raise", amount: 26, note: "" },
    ]);
    expect(next.compensation.amount).toBe(26);
  });

  it("replaces a change already logged that day instead of adding a second", () => {
    const logged = [{ id: "r", date: "2023-01-09", kind: "adjustment" as const, amount: 24.5, note: "Starting rate" }, { id: "r2", date: "2026-12-21", kind: "raise" as const, amount: 25, note: "" }];
    const next = applyRateChange(hourly(26, logged), hourly(25, logged), "now", "2026-12-21", "2023-01-09", nextId);
    expect(shape(next)).toEqual([
      { date: "2023-01-09", kind: "adjustment", amount: 24.5, note: "Starting rate" },
      { date: "2026-12-21", kind: "raise", amount: 26, note: "" },
    ]);
  });

  it("logs a cut when the rate goes down, keeps a later day as given, and skips the starting rate when one is on record", () => {
    const logged = [{ id: "r", date: "2024-03-15", kind: "raise" as const, amount: 26, note: "" }];
    const next = applyRateChange(hourly(25, logged), hourly(26, logged), "now", "2027-01-04", "2023-01-09", nextId);
    expect(shape(next)).toEqual([
      { date: "2024-03-15", kind: "raise", amount: 26, note: "" },
      { date: "2027-01-04", kind: "cut", amount: 25, note: "" },
    ]);
  });

  it("for earlier paydays too, replaces the latest change's rate, or with none logs nothing", () => {
    const logged = [{ id: "r", date: "2024-03-15", kind: "raise" as const, amount: 26, note: "" }];
    expect(shape(applyRateChange(hourly(27, logged), hourly(26, logged), "earlier", "2026-12-21", "2023-01-09", nextId))).toEqual([
      { date: "2024-03-15", kind: "raise", amount: 27, note: "" },
    ]);
    expect(applyRateChange(hourly(27), hourly(26), "earlier", "2026-12-21", "2023-01-09", nextId).payHistory).toEqual([]);
    expect(rateSince(logged)).toBe("2024-03-15");
    expect(rateSince([{ id: "b", date: "2024-05-01", kind: "bonus", amount: 500, note: "" }])).toBeNull();
  });

  it("asks nothing of a first rate, a cleared rate or an unchanged one", () => {
    expect(applyRateChange(hourly(24.5), hourly(null), "now", "2026-12-21", "2023-01-09", nextId).payHistory).toEqual([]);
    expect(applyRateChange(hourly(null), hourly(24.5), "now", "2026-12-21", "2023-01-09", nextId).payHistory).toEqual([]);
    expect(applyRateChange(hourly(24.5), hourly(24.5), "now", "2026-12-21", "2023-01-09", nextId).payHistory).toEqual([]);
  });

  it("dates pay changes by day, keeps an older month-only date, and keeps the pay schedule", () => {
    const ok = preparePayAndBenefits(
      {
        compensation: { amount: 26, payType: "hourly", payScheduleId: "s1" },
        payHistory: [
          { date: "2026-12-21", kind: "raise", amount: 26 },
          { date: "2024-03", kind: "raise", amount: 25 },
        ],
      },
      EMPTY_PAY,
      nextId,
    );
    expect(ok.ok && ok.value.payHistory.map((event) => event.date)).toEqual(["2024-03", "2026-12-21"]);
    expect(ok.ok && ok.value.compensation.payScheduleId).toBe("s1");
    expect(preparePayAndBenefits({ compensation: {} }, EMPTY_PAY, nextId)).toMatchObject({ ok: true, value: { compensation: { payScheduleId: null } } });
    expect(preparePayAndBenefits({ compensation: {}, payHistory: [{ date: "2026-13-01", kind: "raise" }] }, EMPTY_PAY, nextId)).toEqual({ ok: false, error: "pay-event-date-invalid" });
    expect(preparePayAndBenefits({ compensation: {}, payHistory: [{ date: "2026-02-30", kind: "raise" }] }, EMPTY_PAY, nextId)).toEqual({ ok: false, error: "pay-event-date-invalid" });
  });
});

describe("Review fixes for changing the rate", () => {
  const hourly = (amount: number | null, payHistory: PayEvent[] = []): PayAndBenefits => ({
    compensation: { ...EMPTY_PAY, payType: "hourly", period: "hourly", amount },
    payHistory,
    benefits: [],
    benefitNotes: "",
    timeOff: [],
    paidTimeOff: "",
  });
  let id = 0;
  const nextId = () => `f${++id}`;

  it("logs the new rate even when the job has no start date, with no starting rate", () => {
    const next = applyRateChange(hourly(25), hourly(20), "now", "2026-12-21", "", nextId);
    expect(next.payHistory.map(({ date, kind, amount }) => ({ date, kind, amount }))).toEqual([{ date: "2026-12-21", kind: "raise", amount: 25 }]);
  });

  it("doesn't log a second raise when the occupant added that rate's change in the same save, but keeps the starting rate", () => {
    const added: PayEvent = { id: "new", date: "2026-12-15", kind: "raise", amount: 25, note: "" };
    const next = applyRateChange(hourly(25, [added]), hourly(20), "now", "2026-12-21", "2023-01-09", nextId);
    expect(next.payHistory.map(({ date, kind, amount, note }) => ({ date, kind, amount, note }))).toEqual([
      { date: "2023-01-09", kind: "adjustment", amount: 20, note: "Starting rate" },
      { date: "2026-12-15", kind: "raise", amount: 25, note: "" },
    ]);
  });
});

describe("Second review fixes for changing the rate", () => {
  const hourly = (amount: number | null, payHistory: PayEvent[] = []): PayAndBenefits => ({
    compensation: { ...EMPTY_PAY, payType: "hourly", period: "hourly", amount },
    payHistory,
    benefits: [],
    benefitNotes: "",
    timeOff: [],
    paidTimeOff: "",
  });
  let id = 0;
  const nextId = () => `g${++id}`;
  const shape = (value: PayAndBenefits) => value.payHistory.map(({ date, kind, amount, note }) => ({ date, kind, amount, note }));

  it("keeps the starting rate when it replaces a change already logged that day", () => {
    const logged: PayEvent[] = [{ id: "d", date: "2026-12-21", kind: "raise", amount: 22, note: "" }];
    expect(shape(applyRateChange(hourly(25, logged), hourly(20, logged), "now", "2026-12-21", "2023-01-09", nextId))).toEqual([
      { date: "2023-01-09", kind: "adjustment", amount: 20, note: "Starting rate" },
      { date: "2026-12-21", kind: "raise", amount: 25, note: "" },
    ]);
  });

  it("matches a change logged by month to the first of that month", () => {
    const logged: PayEvent[] = [
      { id: "s", date: "2023-01", kind: "adjustment", amount: 20, note: "Starting rate" },
      { id: "m", date: "2026-12", kind: "raise", amount: 22, note: "" },
    ];
    expect(shape(applyRateChange(hourly(25, logged), hourly(22, logged), "now", "2026-12-01", "2023-01-09", nextId))).toEqual([
      { date: "2023-01", kind: "adjustment", amount: 20, note: "Starting rate" },
      { date: "2026-12", kind: "raise", amount: 25, note: "" },
    ]);
  });

  it("says when a logged change would pass the history's limit", () => {
    const full: PayEvent[] = Array.from({ length: PAY_HISTORY_MAX }, (_, i) => ({ id: `h${i}`, date: `20${String(i).padStart(2, "0")}-01-01`, kind: "bonus", amount: 10, note: "" }));
    expect(payHistoryFits(hourly(20, full))).toBe(true);
    expect(payHistoryFits(applyRateChange(hourly(25, full), hourly(20, full), "now", "2026-12-21", "", nextId))).toBe(false);
  });
});

describe("Third review fixes for changing the rate", () => {
  const hourly = (amount: number | null, payHistory: PayEvent[] = []): PayAndBenefits => ({
    compensation: { ...EMPTY_PAY, payType: "hourly", period: "hourly", amount },
    payHistory,
    benefits: [],
    benefitNotes: "",
    timeOff: [],
    paidTimeOff: "",
  });
  const nextId = () => "t";

  it("changes the last rate logged that day, as a change for earlier paydays does", () => {
    const logged: PayEvent[] = [
      { id: "a", date: "2026-12", kind: "raise", amount: 21, note: "" },
      { id: "b", date: "2026-12", kind: "adjustment", amount: 22, note: "" },
    ];
    const next = applyRateChange(hourly(25, logged), hourly(22, logged), "now", "2026-12-01", "", nextId);
    expect(next.payHistory.map(({ id, amount }) => ({ id, amount }))).toEqual([{ id: "a", amount: 21 }, { id: "b", amount: 25 }]);
  });
});
