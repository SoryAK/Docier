/**
 * An event on Schedule: something that happens on a day or across days, such as
 * two weeks of training, a family visit, or a call. All day, or with clock times.
 */
import { localDay } from "./home-schedule";

export type EventError =
  | "event-title-missing"
  | "event-title-long"
  | "event-note-long"
  | "event-day-invalid"
  | "event-order-invalid"
  | "event-time-invalid";

export type PreparedEvent = {
  title: string;
  first: string;
  last: string;
  /** Both null for an all-day event. */
  start: string | null;
  end: string | null;
  roleId: string | null;
  note: string;
};

/** The longest title and note an event keeps. Longer is refused, never cut short. */
export const EVENT_TITLE_MAX = 200;
export const EVENT_NOTE_MAX = 2000;
/** The longest an event runs: a year, so a typo in the year can't fill the calendar. */
const SPAN_MAX_DAYS = 365;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function readDay(value: unknown): [number, number, number] | null {
  if (typeof value !== "string") return null;
  const m = DAY.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) return null;
  return [y, mo, d];
}

export function prepareEvent(input: unknown): { ok: true; value: PreparedEvent } | { ok: false; error: EventError } {
  const body = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ") : "";
  if (!title) return { ok: false, error: "event-title-missing" };
  if (title.length > EVENT_TITLE_MAX) return { ok: false, error: "event-title-long" };
  const from = readDay(body.first);
  if (!from) return { ok: false, error: "event-day-invalid" };
  const first = body.first as string;
  const lastGiven = body.last === undefined || body.last === null || body.last === "" ? first : body.last;
  if (!readDay(lastGiven)) return { ok: false, error: "event-day-invalid" };
  const last = lastGiven as string;
  const latest = localDay(new Date(from[0], from[1] - 1, from[2] + SPAN_MAX_DAYS - 1));
  if (last < first || last > latest) return { ok: false, error: "event-order-invalid" };
  let start: string | null = null;
  let end: string | null = null;
  if (body.allDay !== true) {
    start = typeof body.start === "string" ? body.start : "";
    end = typeof body.end === "string" ? body.end : "";
    if (!TIME.test(start) || !TIME.test(end)) return { ok: false, error: "event-time-invalid" };
    // On a single day the end follows the start; across days it may fall earlier in the clock.
    if (first === last && end <= start) return { ok: false, error: "event-time-invalid" };
  }
  const roleId = typeof body.roleId === "string" && body.roleId ? body.roleId : null;
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > EVENT_NOTE_MAX) return { ok: false, error: "event-note-long" };
  return { ok: true, value: { title, first, last, start, end, roleId, note } };
}

/** Days from `first` to `last`, counting both: Dec 21 to Jan 1 is 12. */
export function eventDays(first: string, last: string): number {
  const a = readDay(first);
  const b = readDay(last);
  if (!a || !b) return 1;
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86_400_000) + 1;
}
