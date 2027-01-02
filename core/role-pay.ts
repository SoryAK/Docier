/**
 * A role's pay and benefits: the rate and how it was paid, raises and bonuses
 * over time, benefits, and time off. Private: none of it is published from here.
 */

export const PAY_TYPES = ["salary", "hourly", "contract"] as const;
export type PayType = (typeof PAY_TYPES)[number];
export const PAY_TYPE_LABEL: Record<PayType, string> = { salary: "Salary", hourly: "Hourly", contract: "Contract" };

export const PAY_FREQUENCIES = ["weekly", "biweekly", "semimonthly", "monthly"] as const;
export type PayFrequency = (typeof PAY_FREQUENCIES)[number];
export const PAY_FREQUENCY_LABEL: Record<PayFrequency, string> = {
  weekly: "Weekly",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month",
  monthly: "Monthly",
};

export const PAY_EVENT_KINDS = ["raise", "bonus", "adjustment", "cut"] as const;
export type PayEventKind = (typeof PAY_EVENT_KINDS)[number];
export const PAY_EVENT_LABEL: Record<PayEventKind, string> = { raise: "Raise", bonus: "Bonus", adjustment: "Adjustment", cut: "Pay cut" };

export const TIME_OFF_KINDS = ["pto", "vacation", "sick", "personal", "holiday"] as const;
export type TimeOffKind = (typeof TIME_OFF_KINDS)[number];
export const TIME_OFF_LABEL: Record<TimeOffKind, string> = { pto: "PTO", vacation: "Vacation", sick: "Sick", personal: "Personal", holiday: "Floating holiday" };

/** Common benefits, offered as a checklist; anything else can be added by name. */
export const COMMON_BENEFITS = [
  "Health",
  "Dental",
  "Vision",
  "401(k)",
  "401(k) match",
  "Pension",
  "HSA",
  "FSA",
  "Life insurance",
  "Disability",
  "Tuition help",
  "Stock",
  "Gym",
  "Commuter",
  "Childcare",
  "Uniforms",
] as const;

/** Extra pay for a shift or condition: per hour on top, or a percent of the rate. */
export type PayDifferential = { id: string; label: string; amount: number; unit: "per-hour" | "percent" };

/** Everything about the rate. `period` is what `amount` is per: an hour or a year. */
export type RolePay = {
  currency: string;
  period: "hourly" | "annual";
  amount: number | null;
  visibility: "private" | "range" | "public";
  payType: PayType | "";
  frequency: PayFrequency | "";
  /** Overtime as a multiple of the rate, e.g. 1.5. */
  overtimeRate: number | null;
  differentials: PayDifferential[];
  bonusNotes: string;
  equityNotes: string;
  /** The pay schedule this job is paid on, or null. Its frequency then comes from the schedule. */
  payScheduleId: string | null;
};

/** A dated change: a raise or cut to a new rate, a one-time bonus, or an adjustment. */
export type PayEvent = { id: string; date: string; kind: PayEventKind; amount: number | null; note: string };

/** Time off for one year and kind, in days. */
export type TimeOffBalance = { id: string; year: number; kind: TimeOffKind; total: number | null; used: number | null; carriedOver: number | null };

export type PayAndBenefits = {
  compensation: RolePay;
  payHistory: PayEvent[];
  benefits: string[];
  benefitNotes: string;
  timeOff: TimeOffBalance[];
  /** Notes on time off, e.g. "Unlimited, two-week minimum". */
  paidTimeOff: string;
};

export type PayError =
  | "currency-invalid"
  | "amount-invalid"
  | "pay-type-invalid"
  | "frequency-invalid"
  | "overtime-invalid"
  | "differential-invalid"
  | "pay-event-date-invalid"
  | "pay-history-full"
  | "pay-event-kind-invalid"
  | "pay-event-amount-invalid"
  | "time-off-year-invalid"
  | "time-off-kind-invalid"
  | "time-off-days-invalid";

export const EMPTY_PAY: RolePay = {
  currency: "USD",
  period: "annual",
  amount: null,
  visibility: "private",
  payType: "",
  frequency: "",
  overtimeRate: null,
  differentials: [],
  bonusNotes: "",
  equityNotes: "",
  payScheduleId: null,
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;

/** A pay change's date: a day, or a month from before changes were dated by day. */
function isChangeDate(value: string): boolean {
  return MONTH.test(value) || isDayDate(value);
}

/** A real calendar day, YYYY-MM-DD. */
export function isDayDate(value: string): boolean {
  if (!DAY.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === value;
}
const LIST_MAX = 100;

/** The most changes a job's pay history keeps: a save reads no more than this. */
export const PAY_HISTORY_MAX = LIST_MAX;

/** Whether pay fits what the next save reads back: a longer history would lose its last changes. */
export function payHistoryFits(value: { payHistory: readonly unknown[] }): boolean {
  return value.payHistory.length <= PAY_HISTORY_MAX;
}

/** The day a change takes effect: a change logged by month alone takes effect on its first day. */
function effectiveDay(date: string): string {
  return MONTH.test(date) ? `${date}-01` : date;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.slice(0, LIST_MAX).map(record) : [];
}

/** A number in range, null when blank, or false when it isn't one. */
function amountOf(value: unknown, min: number, max: number): number | null | false {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number) || number < min || number > max) return false;
  return Math.round(number * 100) / 100;
}

function idOr(value: unknown, makeId: () => string): string {
  const id = text(value, 80);
  return id || makeId();
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | "" | false {
  const raw = text(value, 40);
  if (!raw) return "";
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : false;
}

/**
 * Checks pay and benefits as the form sends them. `visibility` is kept from what
 * was saved: this form never publishes pay.
 */
export function preparePayAndBenefits(
  input: Partial<Record<keyof PayAndBenefits, unknown>>,
  saved: RolePay,
  makeId: () => string,
): { ok: true; value: PayAndBenefits } | { ok: false; error: PayError } {
  const pay = record(input.compensation);
  const currency = text(pay.currency, 40).toUpperCase() || "USD";
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "currency-invalid" };
  const amount = amountOf(pay.amount, 0, 100_000_000);
  if (amount === false) return { ok: false, error: "amount-invalid" };
  const payType = oneOf(pay.payType, PAY_TYPES);
  if (payType === false) return { ok: false, error: "pay-type-invalid" };
  const frequency = oneOf(pay.frequency, PAY_FREQUENCIES);
  if (frequency === false) return { ok: false, error: "frequency-invalid" };
  const overtimeRate = amountOf(pay.overtimeRate, 1, 5);
  if (overtimeRate === false) return { ok: false, error: "overtime-invalid" };
  // Salary is per year and hourly per hour; a contract says which.
  const period: RolePay["period"] =
    payType === "salary" ? "annual" : payType === "hourly" ? "hourly" : pay.period === "hourly" ? "hourly" : "annual";

  const differentials: PayDifferential[] = [];
  for (const item of list(pay.differentials)) {
    const label = text(item.label, 80);
    const value = amountOf(item.amount, 0, 1_000_000);
    const unit = item.unit === "percent" ? "percent" : "per-hour";
    if (!label || value === false || value === null) return { ok: false, error: "differential-invalid" };
    differentials.push({ id: idOr(item.id, makeId), label, amount: value, unit });
  }

  const payHistory: PayEvent[] = [];
  for (const item of list(input.payHistory)) {
    const date = text(item.date, 10);
    if (!isChangeDate(date)) return { ok: false, error: "pay-event-date-invalid" };
    const kind = oneOf(item.kind, PAY_EVENT_KINDS);
    if (!kind) return { ok: false, error: "pay-event-kind-invalid" };
    const value = amountOf(item.amount, 0, 100_000_000);
    if (value === false) return { ok: false, error: "pay-event-amount-invalid" };
    payHistory.push({ id: idOr(item.id, makeId), date, kind, amount: value, note: text(item.note, 200) });
  }
  payHistory.sort((a, b) => a.date.localeCompare(b.date));

  const benefits: string[] = [];
  for (const item of Array.isArray(input.benefits) ? input.benefits : []) {
    const name = text(item, 60).replace(/\s+/g, " ");
    if (name && !benefits.some((kept) => kept.toLowerCase() === name.toLowerCase())) benefits.push(name);
  }

  const timeOff: TimeOffBalance[] = [];
  for (const item of list(input.timeOff)) {
    const year = typeof item.year === "string" ? Number(item.year) : item.year;
    if (typeof year !== "number" || !Number.isInteger(year) || year < 1950 || year > 2100) return { ok: false, error: "time-off-year-invalid" };
    const kind = oneOf(item.kind, TIME_OFF_KINDS);
    if (!kind) return { ok: false, error: "time-off-kind-invalid" };
    const total = amountOf(item.total, 0, 366);
    const used = amountOf(item.used, 0, 366);
    const carriedOver = amountOf(item.carriedOver, 0, 366);
    if (total === false || used === false || carriedOver === false) return { ok: false, error: "time-off-days-invalid" };
    timeOff.push({ id: idOr(item.id, makeId), year, kind, total, used, carriedOver });
  }
  timeOff.sort((a, b) => b.year - a.year || a.kind.localeCompare(b.kind));

  return {
    ok: true,
    value: {
      compensation: {
        currency,
        period,
        amount,
        visibility: saved.visibility,
        payType,
        frequency,
        overtimeRate,
        differentials,
        bonusNotes: text(pay.bonusNotes),
        equityNotes: text(pay.equityNotes),
        payScheduleId: pay.payScheduleId === undefined ? (saved.payScheduleId ?? null) : text(pay.payScheduleId, 80) || null,
      },
      payHistory,
      benefits: benefits.slice(0, 50),
      benefitNotes: text(input.benefitNotes),
      timeOff,
      paidTimeOff: text(input.paidTimeOff),
    },
  };
}

/** "$24.50/hr" or "$62,000/yr"; "" with no amount. */
export function formatPay(amount: number | null, currency: string, period: RolePay["period"]): string {
  if (amount == null) return "";
  return `${formatMoney(amount, currency)}${period === "hourly" ? "/hr" : "/yr"}`;
}

/** "+$2/hr" or "+10%". */
export function differentialText(item: PayDifferential, currency: string): string {
  return item.unit === "percent" ? `+${item.amount}%` : `+${formatMoney(item.amount, currency)}/hr`;
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** Days left in a balance: total plus carried over, less used. */
export function daysLeft(balance: TimeOffBalance): number | null {
  if (balance.total == null) return null;
  return Math.round(((balance.total ?? 0) + (balance.carriedOver ?? 0) - (balance.used ?? 0)) * 100) / 100;
}

/** How a pay event reads in the role's History, e.g. "Raise to $26/hr". */
export function payEventText(event: PayEvent, pay: Pick<RolePay, "currency" | "period">): string {
  const label = PAY_EVENT_LABEL[event.kind];
  if (event.amount == null) return event.note ? `${label}: ${event.note}` : label;
  const money =
    event.kind === "bonus" ? formatMoney(event.amount, pay.currency) : formatPay(event.amount, pay.currency, pay.period);
  const head = event.kind === "bonus" ? `Bonus of ${money}` : event.kind === "adjustment" ? `Pay adjusted to ${money}` : `${label} to ${money}`;
  return event.note ? `${head} · ${event.note}` : head;
}

/** One line for the closed section, or "" when nothing is set. */
export function paySummary(value: Pick<PayAndBenefits, "compensation" | "benefits" | "timeOff">): string {
  const { compensation: pay } = value;
  const parts: string[] = [];
  const rate = formatPay(pay.amount, pay.currency, pay.period);
  if (rate) parts.push(rate);
  else if (pay.payType) parts.push(PAY_TYPE_LABEL[pay.payType]);
  if (pay.frequency) parts.push(PAY_FREQUENCY_LABEL[pay.frequency]);
  if (value.benefits.length) parts.push(`${value.benefits.length} benefit${value.benefits.length === 1 ? "" : "s"}`);
  const latest = value.timeOff[0];
  if (latest) {
    const left = daysLeft(latest);
    if (left != null) parts.push(`${left} ${TIME_OFF_LABEL[latest.kind]} day${left === 1 ? "" : "s"} left (${latest.year})`);
  }
  return parts.join(" · ");
}

/** Kinds of pay change that set a new rate. A bonus is a one-time amount and never does. */
export const RATE_KINDS: readonly PayEventKind[] = ["raise", "cut", "adjustment"];

/** Whether a changed rate starts on a day, or reaches back to earlier paydays too. */
export type RateFrom = "now" | "earlier";

/** The date of the latest change that set a rate, or null when none is logged. */
export function rateSince(history: PayEvent[]): string | null {
  const rates = history.filter((event) => RATE_KINDS.includes(event.kind) && event.amount != null);
  return rates.length ? rates.reduce((latest, event) => (event.date > latest.date ? event : latest)).date : null;
}

/**
 * Logs a changed rate in the pay history, so each payday is paid at the rate in force then.
 * - "now": the new rate starts on `day`. A change already dated that day has its rate replaced.
 *   With no rate logged before that day, the old rate is first kept as the starting rate, dated
 *   the job's start, so earlier shifts keep it.
 * - "earlier": the new rate replaces the latest logged change's rate, so every payday since it
 *   uses the new one; with none logged, every payday already uses the stored rate.
 * A first rate, a cleared rate or an unchanged one logs nothing.
 */
export function applyRateChange(
  next: PayAndBenefits,
  saved: PayAndBenefits,
  rateFrom: RateFrom,
  day: string,
  startDay: string,
  makeId: () => string,
): PayAndBenefits {
  const before = saved.compensation.amount;
  const after = next.compensation.amount;
  if (before == null || after == null || before === after) return next;
  const history = next.payHistory.map((event) => ({ ...event }));
  const sets = (event: PayEvent) => RATE_KINDS.includes(event.kind) && event.amount != null;
  const done = () => {
    history.sort((a, b) => effectiveDay(a.date).localeCompare(effectiveDay(b.date)));
    return { ...next, payHistory: history };
  };
  // From a day on, earlier work keeps the old rate: with none logged before that day, it is kept as the starting rate.
  const keepStart = (from: string) => {
    if (startDay && startDay < from && !history.some((event) => sets(event) && effectiveDay(event.date) < from)) {
      history.push({ id: makeId(), date: startDay, kind: "adjustment", amount: before, note: "Starting rate" });
    }
  };
  // The occupant logged this rate themselves in the same save: only the starting rate may still be missing.
  const savedIds = new Set(saved.payHistory.map((event) => event.id));
  const added = history.find((event) => sets(event) && event.amount === after && !savedIds.has(event.id));
  if (added) {
    if (rateFrom === "earlier") return next;
    keepStart(effectiveDay(added.date));
    return done();
  }

  if (rateFrom === "earlier") {
    const since = rateSince(history);
    if (since == null) return next;
    const latest = [...history].reverse().find((event) => sets(event) && event.date === since)!;
    latest.amount = after;
    return { ...next, payHistory: history };
  }

  keepStart(day);
  // The last rate logged that day is the one in force, as "earlier" takes it too.
  const sameDay = [...history].reverse().find((event) => sets(event) && effectiveDay(event.date) === day);
  if (sameDay) sameDay.amount = after;
  else history.push({ id: makeId(), date: day, kind: after > before ? "raise" : "cut", amount: after, note: "" });
  return done();
}
