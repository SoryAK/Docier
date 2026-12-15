/** Shift timing for the Schedule card's week: the Next line. */

import { localDay, shiftSpan, wallMinutes, type ScheduleItem } from "./home-schedule";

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
