import { clockRange, type TimeFormat } from "./clock";
/** Reading and checking a work shift: a day, a start and an end, wall-clock local time. */
import { localDay } from "./home-schedule";

export type ShiftError = "shift-day-invalid" | "shift-time-invalid" | "shift-repeat-invalid";

export type PreparedShift = { day: string; start: string; end: string; name: string; note: string };

const NAME_MAX = 200;
const NOTE_MAX = 2000;
const REPEAT_MAX_DAYS = 364;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function line(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function readDay(value: unknown): [number, number, number] | null {
  if (typeof value !== "string") return null;
  const m = DAY.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // new Date maps years 0-99 to 1900-1999, so a short year can't be read as written.
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) return null;
  return [y, mo, d];
}

export function prepareShift(input: unknown): { ok: true; value: PreparedShift } | { ok: false; error: ShiftError } {
  const body = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (!readDay(body.day)) return { ok: false, error: "shift-day-invalid" };
  const start = typeof body.start === "string" ? body.start : "";
  const end = typeof body.end === "string" ? body.end : "";
  if (!TIME.test(start) || !TIME.test(end) || start === end) return { ok: false, error: "shift-time-invalid" };
  return {
    ok: true,
    value: { day: body.day as string, start, end, name: line(body.name, NAME_MAX), note: text(body.note, NOTE_MAX) },
  };
}

/** Every seventh day from `day` through `until`, by calendar days so a clock change never shifts one. */
export function weeklyDays(day: string, until: string): string[] {
  const from = readDay(day);
  if (!from) return [];
  const [y, m, d] = from;
  const days: string[] = [];
  for (let i = 0; ; i += 7) {
    const next = localDay(new Date(y, m - 1, d + i));
    if (next > until) break;
    days.push(next);
  }
  return days;
}

export function prepareRepeat(
  day: string,
  until: unknown,
): { ok: true; days: string[] } | { ok: false; error: "shift-repeat-invalid" } {
  if (until === undefined || until === null || until === "") return { ok: true, days: [day] };
  const from = readDay(day);
  if (!from || !readDay(until)) return { ok: false, error: "shift-repeat-invalid" };
  const last = localDay(new Date(from[0], from[1] - 1, from[2] + REPEAT_MAX_DAYS));
  if ((until as string) < day || (until as string) > last) return { ok: false, error: "shift-repeat-invalid" };
  return { ok: true, days: weeklyDays(day, until as string) };
}

/** A shift's times, "19:00–07:00" or "7 PM–7 AM". */
export function shiftTimes(start: string, end: string, format: TimeFormat = "24h"): string {
  return clockRange(start, end, format);
}

export function isOvernight(start: string, end: string): boolean {
  return end < start;
}

/** The last day a repeat with no end date is filled to: a year from today. */
export function openRepeatHorizon(today: string): string {
  const from = readDay(today);
  if (!from) return today;
  return localDay(new Date(from[0], from[1] - 1, from[2] + REPEAT_MAX_DAYS));
}

/** A repeat with no end date: every seventh day from `day`, a year ahead of today. */
export function openRepeatDays(day: string, today: string): string[] {
  const horizon = openRepeatHorizon(today);
  return day > horizon ? [day] : weeklyDays(day, horizon);
}

/** The weeks to add after `through`, the last day already filled, to stay a year ahead of today. */
export function openRepeatTopUp(through: string, today: string): string[] {
  return weeklyDays(through, openRepeatHorizon(today)).slice(1);
}

/** What a week of a repeat says: its role, times, name and note. */
export type ShiftOccurrence = { role_id: unknown; start_time: unknown; end_time: unknown; name: unknown; note: unknown };

const OCCURRENCE_FIELDS = ["role_id", "start_time", "end_time", "name", "note"] as const;

function sameOccurrence(a: ShiftOccurrence, b: ShiftOccurrence): boolean {
  return OCCURRENCE_FIELDS.every((field) => a[field] === b[field]);
}

/**
 * A repeat's week coming back from a backup, when the repeat already has a week here on that day
 * under another id (two installs restored from the same backup each fill the same week with their
 * own id). It is one occurrence, not two:
 * - if the two say the same, the one here stays and the backup's isn't added;
 * - if only one was changed from the repeat's own role, times, name and note, the changed one is kept;
 * - if both were changed, each their own way, both are kept, so no change is lost.
 * `repeat` is the repeat's own week, if it is known. Returns whether to add the backup's week and
 * which of the weeks here to drop.
 */
export function restoredOccurrence<Here extends ShiftOccurrence & { id: string }>(
  incoming: ShiftOccurrence,
  here: ReadonlyArray<Here>,
  repeat: ShiftOccurrence | undefined,
): { add: boolean; drop: string[] } {
  if (here.length === 0) return { add: true, drop: [] };
  if (here.some((week) => sameOccurrence(week, incoming))) return { add: false, drop: [] };
  if (!repeat) return { add: true, drop: [] };
  if (sameOccurrence(incoming, repeat)) return { add: false, drop: [] };
  return { add: true, drop: here.filter((week) => sameOccurrence(week, repeat)).map((week) => week.id) };
}
