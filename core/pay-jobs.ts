/**
 * The jobs a pay schedule pays, for Schedule's paydays. A payday shows as that job's payday,
 * with no hours or estimated pay: those wait until hours can be trusted (see the design).
 */
import { periodOn, type PayPeriod, type PaySchedule } from "./pay-schedule";
import type { PayEvent, RolePay } from "./role-pay";

/** What paydays need of a job. */
export type PayJob = {
  id: string;
  title: string;
  organization: string;
  current: boolean;
  /** `YYYY-MM-DD` or, for older records, `YYYY-MM`. */
  startDate: string;
  endDate: string;
  pay: RolePay;
  payHistory: PayEvent[];
};

/** A job's name where paydays and pay schedules list it: its title, or its organization when it has none. */
export function jobName(job: Pick<PayJob, "title" | "organization">): string {
  return job.title.trim() || job.organization.trim() || "Untitled job";
}

/** A real calendar day, `YYYY-MM-DD`. */
function isDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/**
 * A month-only date counts from its first day, a year alone from January 1.
 * Text that can't be read as a date, as an import may keep, is unknown: "".
 */
function fromDay(date: string): string {
  const day = date.length === 4 ? `${date}-01-01` : date.length === 7 ? `${date}-01` : date;
  return isDay(day) ? day : "";
}

/** The last day of a month-only date, December 31 of a year alone, or the day itself. */
function throughDay(date: string): string {
  if (date.length === 4) return isDay(`${date}-12-31`) ? `${date}-12-31` : "";
  if (date.length !== 7) return isDay(date) ? date : "";
  if (!isDay(`${date}-01`)) return "";
  const [y, m] = date.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * The period a job's page shows: the one holding today while the job is held,
 * its first one while it hasn't started, or a past job's last one, holding the
 * day it ended. A past job with no end date has none.
 */
export function jobPeriod(
  job: Pick<PayJob, "current" | "startDate" | "endDate">,
  schedule: PaySchedule,
  today: string,
): { label: "This period" | "First period" | "Last period"; period: PayPeriod } | null {
  const first = jobFirstDay(job);
  if (job.current && first > today) return { label: "First period", period: periodOn(schedule, first) };
  if (job.current) return { label: "This period", period: periodOn(schedule, today) };
  const last = throughDay(job.endDate);
  if (!last) return null;
  return { label: "Last period", period: periodOn(schedule, last) };
}

/** The first day a job was held, month-only dates counting from the 1st; "" when unknown. */
export function jobFirstDay(job: Pick<PayJob, "startDate">): string {
  return fromDay(job.startDate);
}

/**
 * Where a job's list of paydays starts: the start of the period holding its first day,
 * so a payday moved back before that day by the weekend rule is still listed. "" when
 * the first day is unknown. Which periods pay the job is still for `jobPaidIn` to say.
 */
export function jobPaydaysFrom(job: Pick<PayJob, "startDate">, schedule: PaySchedule): string {
  const first = jobFirstDay(job);
  return first ? periodOn(schedule, first).start : "";
}

/** Whether a job is paid for a period: the period overlaps the days it was held. A past job needs its end date. */
export function jobPaidIn(job: PayJob, period: PayPeriod): boolean {
  const first = fromDay(job.startDate);
  const last = job.current ? "" : throughDay(job.endDate);
  // A past job with no end date, or one that can't be read: when it ended isn't known, so no payday can be placed.
  if (!job.current && !last) return false;
  // A start date that can't be read limits nothing.
  if (first && period.end < first) return false;
  if (last && period.start > last) return false;
  return true;
}
