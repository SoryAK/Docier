/** Shift timing for the Schedule card's week: the Next line. */

import { clock, clockRange, type TimeFormat } from "./clock";
import { hoursLabel, localDay, scheduleItems, shiftClashes, shiftSpan, wallMinutes, type ScheduleFeed, type ScheduleItem } from "./home-schedule";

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
export function nextShift(items: ScheduleItem[], now: Date, format: TimeFormat = "24h"): NextShift | null {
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
    return { item, now: true, text: `Now: ${item.title} until ${clock(item.until ?? "", format)} · ${item.detail}` };
  }
  if (coming) {
    const { item, start } = coming;
    const text = `Next: ${item.title}, ${dayWord(localDay(now), item.day)} ${clockRange(item.time ?? "", item.until ?? "", format)} · ${item.detail} · in ${inWord(start - at)}`;
    return { item, now: false, text };
  }
  return null;
}

/** A shift that starts after too little rest: the shift before it, and the gap in minutes. */
export type RestGap = { after: ScheduleItem; minutes: number };

/**
 * Shifts that start after less rest than the minimum, by the later shift's id.
 * Walks shifts by start and measures from the latest end so far, so a short shift
 * inside a long one never stands in for it. A shift that starts before that end
 * is a clash, not a rest gap. Minimum 0 turns it off.
 */
export function restGaps(items: ScheduleItem[], minimumHours: number): Map<string, RestGap> {
  const gaps = new Map<string, RestGap>();
  if (minimumHours <= 0) return gaps;
  const spans = items
    .flatMap((item) => {
      const span = shiftSpan(item);
      return span ? [{ item, ...span }] : [];
    })
    .sort((a, b) => a.start - b.start);
  let latest: { item: ScheduleItem; end: number } | null = null;
  for (const { item, start, end } of spans) {
    if (latest && start >= latest.end) {
      const minutes = start - latest.end;
      if (minutes < minimumHours * 60) gaps.set(item.id, { after: latest.item, minutes });
    }
    if (!latest || end > latest.end) latest = { item, end };
  }
  return gaps;
}

/**
 * The rest a shift being added or changed would leave: short rest before it
 * (side "after", with the shift before) and before the stored shift it precedes
 * (side "before", with that later shift). `ignoreId` is the shift being changed.
 */
export function restGapFor(
  items: ScheduleItem[],
  shift: { days: string[]; start: string; end: string },
  minimumHours: number,
  ignoreId?: string,
): Array<{ with: ScheduleItem; minutes: number; side: "after" | "before" }> {
  const PREFIX = "\u0000new-";
  const isNew = (id: string) => id.startsWith(PREFIX);
  const others = items.filter((item) => item.id !== ignoreId);
  const added: ScheduleItem[] = shift.days.map((day, n) => ({
    kind: "shift",
    id: `${PREFIX}${n}`,
    parentId: "",
    day,
    time: shift.start,
    until: shift.end,
    title: "",
    detail: "",
    done: false,
    open: false,
  }));
  const gaps = restGaps([...others, ...added], minimumHours);
  const found: Array<{ with: ScheduleItem; minutes: number; side: "after" | "before"; at: number }> = [];
  for (const [id, gap] of gaps) {
    const candidate = isNew(id);
    if (candidate === isNew(gap.after.id)) continue;
    const later = candidate ? gap.after : others.find((item) => item.id === id)!;
    found.push({
      with: later,
      minutes: gap.minutes,
      side: candidate ? "after" : "before",
      at: shiftSpan(candidate ? added.find((a) => a.id === id)! : later)!.start,
    });
  }
  return found.sort((a, b) => a.at - b.at).map(({ at, ...rest }) => rest);
}

/** "8 h", "7 h 30 m" or "30 m", rounded down to the half hour; null under 30 minutes. */
export function restAmount(minutes: number): string | null {
  const rounded = Math.floor(minutes / 30) * 30;
  if (rounded === 0) return null;
  return rounded < 60 ? `${rounded} m` : hoursLabel(rounded);
}

/** "8 h rest after Night", or "No rest after Night" when there's under half an hour. */
export function restLabel(gap: RestGap): string {
  const amount = restAmount(gap.minutes);
  return amount ? `${amount} rest after ${gap.after.title}` : `No rest after ${gap.after.title}`;
}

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
  /** Which of the row's lanes it sits in, from 0: overlapping bars never share one. */
  lane: number;
};

/** `lanes`: how many lanes the row's bars need, at least 1. */
export type WeekRow = { day: string; isToday: boolean; bars: WeekBar[]; dots: ScheduleItem[]; lanes: number };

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
          lane: 0,
        });
      } else if (item.day === yesterday && span.end > midnight) {
        bars.push({ item, from: 0, to: span.end - midnight, continued: true, clash, rest: null, lane: 0 });
      }
    }
    bars.sort((a, b) => a.from - b.from);
    // Each bar takes the first lane free by its start, so overlapping ones stack.
    const laneEnds: number[] = [];
    for (const bar of bars) {
      const free = laneEnds.findIndex((end) => end <= bar.from);
      bar.lane = free === -1 ? laneEnds.length : free;
      laneEnds[bar.lane] = bar.to;
    }
    rows.push({ day, isToday: day === today, bars, dots, lanes: Math.max(1, laneEnds.length) });
  }
  return rows;
}

/** A job's shift for its Now group: the one running, or the next within 7 days. */
export type RoleShiftLine = { id: string; label: "On shift" | "Next shift"; text: string };

/**
 * One job's shift running now, or else its next one within 7 days, worded for the
 * job's own History and for Activity, where the job is already named.
 */
export function roleNextShift(
  shifts: NonNullable<ScheduleFeed["shifts"]>,
  roleId: string,
  now: Date,
  format: TimeFormat = "24h",
): RoleShiftLine | null {
  const own = shifts.filter((shift) => shift.role_id === roleId);
  if (!own.length) return null;
  const items = scheduleItems({ opportunities: [], applications: [], interviews: [], offers: [], plans: [], shifts: own });
  const next = nextShift(items, now, format);
  if (!next) return null;
  const { item } = next;
  if (next.now) return { id: item.id, label: "On shift", text: `${item.title} until ${clock(item.until ?? "", format)}` };
  const start = shiftSpan(item)!.start;
  return {
    id: item.id,
    label: "Next shift",
    text: `${item.title}, ${dayWord(localDay(now), item.day)} ${clockRange(item.time ?? "", item.until ?? "", format)} · in ${inWord(start - wallMinutes(now))}`,
  };
}
