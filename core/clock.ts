/**
 * Clock times as the occupant chose to read them. Times are kept as 24-hour
 * "HH:MM" everywhere; only what is shown changes.
 */

/** How clock times read: "19:00" (24-hour) or "7 PM" (12-hour). */
export type TimeFormat = "24h" | "12h";

/** A stored "HH:MM" time as it reads; anything that isn't one is left alone. */
export function clock(time: string, format: TimeFormat): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match || format === "24h") return time;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours < 12 ? "AM" : "PM";
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return minutes === "00" ? `${hour} ${suffix}` : `${hour}:${minutes} ${suffix}`;
}

/** From one time to another, such as a shift: "19:00–07:00" or "7 PM–7 AM". */
export function clockRange(start: string, end: string, format: TimeFormat): string {
  return `${clock(start, format)}–${clock(end, format)}`;
}

/** For dates and times the browser writes out (`toLocaleString`): whether they use AM and PM. */
export function hour12(format: TimeFormat): boolean {
  return format === "12h";
}
