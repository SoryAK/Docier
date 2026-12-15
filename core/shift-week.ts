/** Shift timing for the Schedule card's week: the Next line. */

import { localDay, shiftClashes, shiftSpan, wallMinutes, type ScheduleItem } from "./home-schedule";

export type NextShift = { item: ScheduleItem; now: boolean; text: string };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayWord(from: string, to: string): string {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const gap = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
  if (gap === 0) return "today";
  if (gap === 1) return "tomorrow";
  const date = new Date(Date.UTC(ty, tm - 1, td));
  if (gap >= 2 && gap <= 6) return WEEKDAYS[date.getUTCDay()];
  return `${WEEKDAYS[date.getUTCDay()].slice(0, 3)} ${td} ${MONTHS[tm - 1]}`;
}

function inWord(minutes: number): string {
  if (minutes < 60) return `${minutes} m`;
  if (minutes < 2880) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
}

/**
 * The shift running now, or else the next one starting within 7 days. Shifts
 * only, in wall-clock minutes; of two at once the earlier start wins.
 */
export function nextShift(items: ScheduleItem[], now: Date): NextShift | null {
  const at = wallMinutes(now);
  let running: { item: ScheduleItem; start: number } | null = null;
  let coming: { item: ScheduleItem; start: number } | null = null;
  for (const item of items) {
    const span = shiftSpan(item);
    if (!span) continue;
    if (span.start <= at && at < span.end) {
      if (!running || span.start < running.start) running = { item, start: span.start };
    } else if (span.start > at && span.start - at <= 7 * 1440) {
      if (!coming || span.start < coming.start) coming = { item, start: span.start };
    }
  }
  if (running) {
    const { item } = running;
    return { item, now: true, text: `Now: ${item.title} until ${item.until} · ${item.detail}` };
  }
  if (coming) {
    const { item, start } = coming;
    const text = `Next: ${item.title}, ${dayWord(localDay(now), item.day)} ${item.time}–${item.until} · ${item.detail} · in ${inWord(start - at)}`;
    return { item, now: false, text };
  }
  return null;
}

/** A shift that starts with too little rest after `after`; Task 3 produces these. */
export type RestGap = { after: ScheduleItem; minutes: number };

function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

function dayFromNumber(n: number): string {
  const date = new Date(n * 86400000);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** The Sunday on or before `day`. */
export function weekStart(day: string): string {
  const n = dayNumber(day);
  return dayFromNumber(n - new Date(n * 86400000).getUTCDay());
}

/** "13 – 19 Dec", or "27 Dec – 2 Jan" across a month. */
export function weekTitle(start: string): string {
  const first = new Date(dayNumber(start) * 86400000);
  const last = new Date((dayNumber(start) + 6) * 86400000);
  const to = `${last.getUTCDate()} ${MONTHS[last.getUTCMonth()]}`;
  if (first.getUTCMonth() === last.getUTCMonth()) return `${first.getUTCDate()} – ${to}`;
  return `${first.getUTCDate()} ${MONTHS[first.getUTCMonth()]} – ${to}`;
}

export type WeekBar = {
  item: ScheduleItem;
  from: number;
  to: number;
  continued: boolean;
  clash: boolean;
  rest: RestGap | null;
};

export type WeekRow = { day: string; isToday: boolean; bars: WeekBar[]; dots: ScheduleItem[] };

/** Seven rows from `start`; an overnight shift continues onto the next day's row. */
export function weekRows(
  items: ScheduleItem[],
  start: string,
  today: string,
  rest: Map<string, RestGap>,
): WeekRow[] {
  const clashes = shiftClashes(items);
  const first = dayNumber(start);
  const rows: WeekRow[] = [];
  for (let i = 0; i < 7; i++) {
    const day = dayFromNumber(first + i);
    const midnight = (first + i) * 1440;
    const yesterday = dayFromNumber(first + i - 1);
    const bars: WeekBar[] = [];
    const dots: ScheduleItem[] = [];
    for (const item of items) {
      const span = shiftSpan(item);
      if (!span) {
        if (item.day === day) dots.push(item);
        continue;
      }
      const clash = clashes.has(item.id);
      if (item.day === day) {
        bars.push({
          item,
          from: span.start - midnight,
          to: Math.min(span.end - midnight, 1440),
          continued: false,
          clash,
          rest: rest.get(item.id) ?? null,
        });
      } else if (item.day === yesterday && span.end > midnight) {
        bars.push({ item, from: 0, to: span.end - midnight, continued: true, clash, rest: null });
      }
    }
    bars.sort((a, b) => a.from - b.from);
    rows.push({ day, isToday: day === today, bars, dots });
  }
  return rows;
}
