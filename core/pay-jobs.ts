/**
 * The jobs a pay schedule pays, for Schedule's paydays. A payday shows as that job's payday,
 * with no hours or estimated pay: those wait until hours can be trusted (see the design).
 */
import type { PayPeriod } from "./pay-schedule";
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

/** Whether a job is paid for a period: the period overlaps the days it was held. A past job needs its end date. */
export function jobPaidIn(job: PayJob, period: PayPeriod): boolean {
  // A past job with no end date: when it ended isn't known, so no payday can be placed.
  if (!job.current && !job.endDate) return false;
  if (job.startDate && period.end < fromDay(job.startDate)) return false;
  if (!job.current && job.endDate && period.start > throughDay(job.endDate)) return false;
  return true;
}
