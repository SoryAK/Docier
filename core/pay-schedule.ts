/**
 * Pay schedules: when a job's pay periods run and when pay lands. A schedule is kept by name, and
 * several jobs can share one. Periods are never stored; they are worked out for any day asked,
 * forwards and backwards. Days are the occupant's local days, `YYYY-MM-DD`.
 */
import type { PayFrequency } from "./role-pay";

export const PAY_SCHEDULE_KINDS = ["weekly", "biweekly", "semimonthly", "monthly", "every-n-days"] as const;
export type PayScheduleKind = (typeof PAY_SCHEDULE_KINDS)[number];
export const PAY_SCHEDULE_KIND_LABEL: Record<PayScheduleKind, string> = {
  weekly: "Weekly",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month",
  monthly: "Monthly",
  "every-n-days": "Every N days",
};

export const WEEKEND_RULES = ["friday-before", "monday-after", "keep"] as const;
export type WeekendRule = (typeof WEEKEND_RULES)[number];
export const WEEKEND_RULE_LABEL: Record<WeekendRule, string> = {
  "friday-before": "Pay the Friday before",
  "monday-after": "Pay the Monday after",
  keep: "Keep the day",
};

export const PAY_SCHEDULE_NAME_MAX = 60;
export const PAYDAY_AFTER_MAX = 31;
export const EVERY_DAYS_MAX = 90;

export type PaySchedule = {
  id: string;
  name: string;
  kind: PayScheduleKind;
  /** One day a period started: weekly, every two weeks and every N days. */
  periodStart: string | null;
  /** The days periods start: twice a month has two, monthly one. A day past the month's end is its last day. */
  monthDays: number[];
  /** Every N days only. */
  everyDays: number | null;
  /** Days after a period ends that pay lands. */
  paydayAfter: number;
  weekend: WeekendRule;
  createdAt: string;
};

export type PayPeriod = { start: string; end: string; payday: string };

export type PayScheduleError =
  | "name-required"
  | "name-too-long"
  | "name-taken"
  | "kind-invalid"
  | "period-start-invalid"
  | "month-days-invalid"
  | "every-days-invalid"
  | "payday-after-invalid"
  | "weekend-invalid";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY.test(value)) return false;
  const [y, m, d] = parts(value);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toISOString().slice(0, 10) === value;
}

function parts(day: string): [number, number, number] {
  return day.split("-").map(Number) as [number, number, number];
}

function utc(day: string): number {
  const [y, m, d] = parts(day);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: string, by: number): string {
  const [y, m, d] = parts(day);
  return fromUtc(Date.UTC(y, m - 1, d + by));
}

function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** 0 is Sunday. */
function weekday(day: string): number {
  return new Date(utc(day)).getUTCDay();
}

function lastDayOf(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The day a "day of the month" falls on in a month, clamped to its last day. */
function monthDay(year: number, month: number, day: number): string {
  const real = new Date(Date.UTC(year, month - 1, 1));
  const y = real.getUTCFullYear();
  const m = real.getUTCMonth() + 1;
  return fromUtc(Date.UTC(y, m - 1, Math.min(day, lastDayOf(y, m))));
}

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/** Checks a schedule to add, or to change when `saved` is the one being changed. */
export function preparePaySchedule(
  input: unknown,
  others: PaySchedule[],
  makeId: () => string,
  now: string,
  saved?: PaySchedule,
): { ok: true; value: PaySchedule } | { ok: false; error: PayScheduleError } {
  const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return { ok: false, error: "name-required" };
  if (name.length > PAY_SCHEDULE_NAME_MAX) return { ok: false, error: "name-too-long" };
  const lower = name.toLocaleLowerCase();
  if (others.some((other) => other.id !== saved?.id && other.name.toLocaleLowerCase() === lower)) return { ok: false, error: "name-taken" };

  const kind = body.kind;
  if (typeof kind !== "string" || !(PAY_SCHEDULE_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "kind-invalid" };
  const k = kind as PayScheduleKind;

  let periodStart: string | null = null;
  let monthDays: number[] = [];
  let everyDays: number | null = null;
  if (k === "weekly" || k === "biweekly" || k === "every-n-days") {
    if (!isDay(body.periodStart)) return { ok: false, error: "period-start-invalid" };
    periodStart = body.periodStart;
  }
  if (k === "every-n-days") {
    const every = int(body.everyDays);
    if (every == null || every < 1 || every > EVERY_DAYS_MAX) return { ok: false, error: "every-days-invalid" };
    everyDays = every;
  }
  if (k === "semimonthly" || k === "monthly") {
    const wanted = k === "semimonthly" ? 2 : 1;
    const given = body.monthDays ?? (k === "semimonthly" ? [1, 16] : [1]);
    if (!Array.isArray(given) || given.length !== wanted) return { ok: false, error: "month-days-invalid" };
    const days = given.map(int);
    if (days.some((day) => day == null || day < 1 || day > 31)) return { ok: false, error: "month-days-invalid" };
    monthDays = (days as number[]).slice().sort((a, b) => a - b);
    if (wanted === 2 && monthDays[0] === monthDays[1]) return { ok: false, error: "month-days-invalid" };
  }

  const paydayAfter = body.paydayAfter === undefined ? 5 : int(body.paydayAfter);
  if (paydayAfter == null || paydayAfter < 0 || paydayAfter > PAYDAY_AFTER_MAX) return { ok: false, error: "payday-after-invalid" };
  const weekend = body.weekend === undefined ? "friday-before" : body.weekend;
  if (typeof weekend !== "string" || !(WEEKEND_RULES as readonly string[]).includes(weekend)) return { ok: false, error: "weekend-invalid" };

  return {
    ok: true,
    value: {
      id: saved?.id ?? makeId(),
      name,
      kind: k,
      periodStart,
      monthDays,
      everyDays,
      paydayAfter,
      weekend: weekend as WeekendRule,
      createdAt: saved?.createdAt ?? now,
    },
  };
}

function lengthOf(schedule: PaySchedule): number {
  if (schedule.kind === "weekly") return 7;
  if (schedule.kind === "biweekly") return 14;
  return schedule.everyDays ?? 14;
}

/** The pay day for a period ending on `end`, after the weekend rule. */
export function paydayOf(schedule: PaySchedule, end: string): string {
  const day = addDays(end, schedule.paydayAfter);
  const dow = weekday(day);
  if (schedule.weekend === "keep" || (dow !== 0 && dow !== 6)) return day;
  if (schedule.weekend === "friday-before") return addDays(day, dow === 6 ? -1 : -2);
  return addDays(day, dow === 6 ? 2 : 1);
}

/** The starts of a month-day schedule's periods in one month, in order. */
function startsIn(schedule: PaySchedule, year: number, month: number): string[] {
  return schedule.monthDays.map((day) => monthDay(year, month, day));
}

/** The period holding `day`. */
export function periodOn(schedule: PaySchedule, day: string): PayPeriod {
  if (schedule.kind === "semimonthly" || schedule.kind === "monthly") {
    const [y, m] = parts(day);
    // Every start from the month before to the month after, so the one holding `day` and the next are both there.
    const starts = [...startsIn(schedule, y, m - 1), ...startsIn(schedule, y, m), ...startsIn(schedule, y, m + 1)];
    let index = 0;
    for (let i = 0; i < starts.length; i += 1) if (starts[i]! <= day) index = i;
    const start = starts[index]!;
    const end = addDays(starts[index + 1]!, -1);
    return { start, end, payday: paydayOf(schedule, end) };
  }
  const length = lengthOf(schedule);
  const anchor = schedule.periodStart ?? day;
  const steps = Math.floor(daysBetween(anchor, day) / length);
  const start = addDays(anchor, steps * length);
  const end = addDays(start, length - 1);
  return { start, end, payday: paydayOf(schedule, end) };
}

/** The periods whose payday falls between `from` and `to`, both included, oldest first. */
export function periodsBetween(schedule: PaySchedule, from: string, to: string): PayPeriod[] {
  // A payday is at most paydayAfter + 2 days after its period ends, and never before it ends minus 2.
  let period = periodOn(schedule, addDays(from, -(schedule.paydayAfter + 3)));
  const found: PayPeriod[] = [];
  while (period.end <= addDays(to, 2)) {
    if (period.payday >= from && period.payday <= to) found.push(period);
    period = periodOn(schedule, addDays(period.end, 1));
  }
  return found;
}

export function periodsPerYear(schedule: PaySchedule): number {
  if (schedule.kind === "weekly") return 52;
  if (schedule.kind === "biweekly") return 26;
  if (schedule.kind === "semimonthly") return 24;
  if (schedule.kind === "monthly") return 12;
  return 365 / (schedule.everyDays ?? 14);
}

/** The frequency a job keeps when its schedule is removed. Every N days has none. */
export function legacyFrequency(kind: PayScheduleKind): PayFrequency | "" {
  return kind === "every-n-days" ? "" : kind;
}

/** How often, in words: "Every two weeks", or "Every 10 days". */
export function payScheduleKindText(schedule: PaySchedule): string {
  return schedule.kind === "every-n-days" ? `Every ${schedule.everyDays ?? 14} days` : PAY_SCHEDULE_KIND_LABEL[schedule.kind];
}

/** "Every two weeks · paid 5 days after". */
export function payScheduleSummary(schedule: PaySchedule): string {
  const after = schedule.paydayAfter;
  const paid = after === 0 ? "paid the same day" : `paid ${after} day${after === 1 ? "" : "s"} after`;
  return `${payScheduleKindText(schedule)} · ${paid}`;
}
