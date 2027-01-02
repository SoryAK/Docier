/** Laying out a month's week: events that run across days as bars, and one-day items beside them. */
import type { ScheduleItem } from "./home-schedule";

export type MonthBar = {
  /** The item on the first day of the bar in this week. */
  item: ScheduleItem;
  /** Columns in the week, Sunday 0 to Saturday 6. */
  from: number;
  to: number;
  lane: number;
  /** Whether the event began before this week, or goes on after it. */
  before: boolean;
  after: boolean;
};

/**
 * Bars for one week of the month: ranges first (longest, then earliest), then
 * one-day items in the day's order, each in the first lane free across its days.
 * What doesn't fit in `maxLanes` lanes is counted for each day it covers.
 */
export function monthLanes(items: ScheduleItem[], week: string[], maxLanes = 3): { bars: MonthBar[]; hidden: number[] } {
  const first = week[0]!;
  const last = week[week.length - 1]!;
  const ranges = new Map<string, MonthBar>();
  const singles: MonthBar[] = [];
  for (const item of items) {
    const col = week.indexOf(item.day);
    if (col < 0) continue;
    if (item.span && item.span.count > 1) {
      const key = `${item.kind}-${item.id}`;
      const bar = ranges.get(key);
      if (bar) bar.to = Math.max(bar.to, col);
      else ranges.set(key, { item, from: col, to: col, lane: 0, before: item.span.first < first, after: item.span.last > last });
    } else {
      singles.push({ item, from: col, to: col, lane: 0, before: false, after: false });
    }
  }
  const ordered = [...ranges.values()].sort(
    (a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from || (a.item.span!.first < b.item.span!.first ? -1 : 1),
  );
  const taken: boolean[][] = [];
  const placed: MonthBar[] = [];
  const hidden = week.map(() => 0);
  for (const bar of [...ordered, ...singles]) {
    let lane = 0;
    while (taken[lane]?.slice(bar.from, bar.to + 1).some(Boolean)) lane++;
    if (lane >= maxLanes) {
      for (let c = bar.from; c <= bar.to; c++) hidden[c]!++;
      continue;
    }
    taken[lane] ??= week.map(() => false);
    for (let c = bar.from; c <= bar.to; c++) taken[lane]![c] = true;
    placed.push({ ...bar, lane });
  }
  return { bars: placed, hidden };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function short(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`;
}

/** "Mon, Dec 21 – Fri, Jan 1", or one day, "Thu, Dec 17". */
export function rangeText(first: string, last: string): string {
  return last > first ? `${short(first)} – ${short(last)}` : short(first);
}

/**
 * An event's days in words. "day": which day of a range this item is ("day 2
 * of 12"), empty for a one-day event. "range": its first to last day.
 */
export function spanText(item: ScheduleItem, as: "day" | "range" = "day"): string {
  const span = item.span;
  if (!span) return "";
  if (as === "range") return rangeText(span.first, span.last);
  return span.count > 1 ? `day ${span.index + 1} of ${span.count}` : "";
}

/** "Thu, Dec 17" */
export const dayText = short;
