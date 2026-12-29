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

/** A month-only date counts from its first day, a year alone from January 1. */
function fromDay(date: string): string {
  if (date.length === 4) return `${date}-01-01`;
  return date.length === 7 ? `${date}-01` : date;
}

/** The last day of a month-only date, December 31 of a year alone, or the day itself. */
function throughDay(date: string): string {
  if (date.length === 4) return `${date}-12-31`;
  if (date.length !== 7) return date;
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
  if (!job.endDate) return null;
  return { label: "Last period", period: periodOn(schedule, throughDay(job.endDate)) };
}

/** The first day a job was held, month-only dates counting from the 1st; "" when unknown. */
export function jobFirstDay(job: Pick<PayJob, "startDate">): string {
  return job.startDate ? fromDay(job.startDate) : "";
}

/** Whether a job is paid for a period: the period overlaps the days it was held. A past job needs its end date. */
export function jobPaidIn(job: PayJob, period: PayPeriod): boolean {
  // A past job with no end date: when it ended isn't known, so no payday can be placed.
  if (!job.current && !job.endDate) return false;
  if (job.startDate && period.end < fromDay(job.startDate)) return false;
  if (!job.current && job.endDate && period.start > throughDay(job.endDate)) return false;
  return true;
}
