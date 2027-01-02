import type { ScheduleItem } from "./home-schedule";
import { weekStart } from "./shift-week";

/** How Schedule shows its calendar. */
export type ScheduleView = "week" | "month" | "year";

/** The years Schedule can go to: four digits, as a day is written. */
export const PERIOD_YEAR_MIN = 1000;
export const PERIOD_YEAR_MAX = 9999;

/** A typed year Schedule can go to, or null. */
export function readPeriodYear(typed: string): number | null {
  const value = typed.trim();
  if (!/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return year >= PERIOD_YEAR_MIN && year <= PERIOD_YEAR_MAX ? year : null;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(day: string): [number, number, number] {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return [y, m, d];
}

function iso(y: number, m: number, d: number): string {
  // Through UTC, so a day never moves with the computer's clock.
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

/** The first day of the week (its Sunday), month or year that holds `day`. */
export function periodStart(view: ScheduleView, day: string): string {
  const [y, m] = parts(day);
  if (view === "week") return weekStart(day);
  if (view === "month") return iso(y, m, 1);
  return iso(y, 1, 1);
}

/** The period `by` weeks, months or years from the one starting on `start`. */
export function stepPeriod(view: ScheduleView, start: string, by: number): string {
  const [y, m, d] = parts(start);
  if (view === "week") return iso(y, m, d + by * 7);
  if (view === "month") return iso(y, m + by, 1);
  return iso(y + by, 1, 1);
}

/** Whether the period starting on `start` is the one holding today. */
export function holdsToday(view: ScheduleView, start: string, today: string): boolean {
  return periodStart(view, today) === start;
}

/**
 * Where the period picker goes: the month, the year, or in Week the week that
 * holds the month's first day (today's week, when that month holds today).
 * `month` counts from 0.
 */
export function pickTarget(view: ScheduleView, year: number, month: number, today: string): string {
  if (view === "year") return iso(year, 1, 1);
  const first = iso(year, month + 1, 1);
  if (view === "month") return first;
  return weekStart(today.slice(0, 7) === first.slice(0, 7) ? today : first);
}

export type YearCell = { day: string; isShift: boolean; isEvent: boolean; isToday: boolean };

export type YearMonth = {
  /** The month's first day. */
  first: string;
  /** "Jan" */
  name: string;
  /** Days with at least one shift. */
  shiftDays: number;
  /** Whether today falls in this month. */
  isNow: boolean;
  /** Sunday first; blanks before the month's first day are null. */
  cells: Array<YearCell | null>;
};

/** The twelve months of a year, each with its shift days and today marked. */
export function yearMonths(year: number, items: ScheduleItem[], today: string): YearMonth[] {
  const shiftDays = new Set(items.filter((item) => item.kind === "shift").map((item) => item.day));
  const eventDays = new Set(items.filter((item) => item.kind === "event").map((item) => item.day));
  return SHORT_MONTHS.map((name, index) => {
    const first = iso(year, index + 1, 1);
    const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
    const length = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
    const cells: Array<YearCell | null> = Array.from({ length: lead }, () => null);
    let shifts = 0;
    for (let d = 1; d <= length; d++) {
      const day = iso(year, index + 1, d);
      const isShift = shiftDays.has(day);
      if (isShift) shifts++;
      cells.push({ day, isShift, isEvent: eventDays.has(day), isToday: day === today });
    }
    return { first, name, shiftDays: shifts, isNow: today.slice(0, 7) === first.slice(0, 7), cells };
  });
}
