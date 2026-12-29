import { clock } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useMemo } from "react";
import type { ScheduleItem } from "@core/home-schedule";
import { shiftTimes } from "@core/role-shifts";
import { restLabel, weekRows, type RestGap } from "@core/shift-week";
import { spanText } from "@core/schedule-month";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parts(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** "Tuesday, December 15" */
function longDay(day: string): string {
  const { m, d, weekday } = parts(day);
  return `${WEEKDAYS[weekday]}, ${MONTHS[m - 1]} ${d}`;
}

/** One lane of a day's track, in rem: the track's own height. */
const LANE_REM = 1.5;

/** Dots a row shows; the rest are counted, and still named in the row and in Coming up. */
const MAX_DOTS = 2;

/** The week as seven rows: a 0–24 h track of shift bars over an event's all-day band, and a dot for each task or other item. */
export function ScheduleWeek({
  items,
  today,
  start,
  rest,
  onOpen,
  onPickDay,
}: {
  items: ScheduleItem[];
  today: string;
  /** The Sunday of the week on show; Schedule's header steps it. */
  start: string;
  rest: Map<string, RestGap>;
  /** Opens an item to read, beside what was clicked. */
  onOpen: (item: ScheduleItem, anchor: HTMLElement) => void;
  /** Lists everything on a day, for a row with more items than dots. */
  onPickDay?: (day: string) => void;
}) {
  const timeFormat = useTimeFormat();
  const rows = useMemo(() => weekRows(items, start, today, rest), [items, start, today, rest]);
  return (
    <div className="sched-weekview">
      <div className="sched-rows">
        {rows.map((row) => {
          // An event fills the day; the first is a band behind the shifts, any others are dots.
          const band = row.dots.find((item) => item.kind === "event") ?? null;
          const dots = row.dots.filter((item) => item !== band);
          const bandText = band ? [band.time ? clock(band.time, timeFormat) : "all day", spanText(band)].filter(Boolean).join(", ") : "";
          const named = [
            ...(band ? [`${band.title}, ${bandText}`] : []),
            ...row.bars.map((bar) =>
              bar.continued
                ? `${bar.item.title} until ${clock(bar.item.until ?? "", timeFormat)}`
                : `${bar.item.title} ${shiftTimes(bar.item.time ?? "", bar.item.until ?? "", timeFormat)}`,
            ),
            ...dots.map((item) => item.title),
          ];
          const name = `${longDay(row.day)}: ${named.length > 0 ? named.join(", ") : "nothing scheduled"}`;
          const { d, weekday } = parts(row.day);
          return (
            <div key={row.day} role="group" aria-label={name} className={`sched-row${row.isToday ? " is-today" : ""}`}>
              <span className="sched-row-day" aria-hidden="true">
                {WEEKDAYS[weekday].slice(0, 3)} {d}
              </span>
              <span className="sched-track" style={row.lanes > 1 ? { height: `${row.lanes * LANE_REM}rem` } : undefined}>
                {band ? (
                  <button
                    type="button"
                    className="sched-allday is-event"
                    aria-label={`${band.title}, ${band.detail}, ${bandText}`}
                    title={`${band.title} · ${bandText}`}
                    onClick={(event) => onOpen(band, event.currentTarget)}
                  >
                    <span aria-hidden="true">{band.title}</span>
                  </button>
                ) : null}
                {row.bars.map((bar) => {
                  const { item } = bar;
                  // A clash is said and marked, not shown by colour alone.
                  const overlaps = bar.clash ? ", overlaps another shift" : "";
                  const label = bar.continued
                    ? `${item.title}, ${item.detail}, until ${clock(item.until ?? "", timeFormat)}${overlaps}`
                    : `${item.title}, ${item.detail}, ${shiftTimes(item.time ?? "", item.until ?? "", timeFormat)}${bar.rest ? `, ${restLabel(bar.rest)}` : ""}${overlaps}`;
                  return (
                    <button
                      key={`${item.id}-${bar.continued ? "c" : "s"}`}
                      type="button"
                      className={`sched-bar${bar.clash ? " is-clash" : ""}${bar.continued ? " is-continued" : ""}${bar.rest ? " has-rest" : ""}`}
                      style={{
                        left: `${(bar.from / 1440) * 100}%`,
                        width: `${((bar.to - bar.from) / 1440) * 100}%`,
                        // Overlapping bars stack in lanes, so none covers another.
                        top: `calc(${bar.lane * LANE_REM}rem + 2px)`,
                        bottom: "auto",
                        height: `calc(${LANE_REM}rem - 4px)`,
                      }}
                      aria-label={label}
                      title={label}
                      onClick={(event) => onOpen(item, event.currentTarget)}
                    >
                      {bar.rest ? <span className="sched-rest-mark" aria-hidden="true" /> : null}
                      <span aria-hidden="true">
                        {/* In the title, so it steps past a rest dot with it. */}
                        {bar.clash ? <span className="sched-clash-mark">!</span> : null}
                        {bar.continued ? `→ ${clock(item.until ?? "", timeFormat)}` : item.title}
                      </span>
                    </button>
                  );
                })}
              </span>
              <span className="sched-row-dots">
                {dots.slice(0, MAX_DOTS).map((item) => (
                  <button
                    key={`${item.kind}-${item.id}`}
                    type="button"
                    className={`sched-dot is-${item.kind} sched-row-dot`}
                    aria-label={item.title}
                    title={item.title}
                    onClick={(event) => onOpen(item, event.currentTarget)}
                  />
                ))}
                {dots.length > MAX_DOTS ? (
                  // The rest of the day's items, listed beside the calendar to open each.
                  <button
                    type="button"
                    className="sched-row-more"
                    aria-label={`${dots.length - MAX_DOTS} more on ${longDay(row.day)}`}
                    title={`${dots.length - MAX_DOTS} more on ${longDay(row.day)}`}
                    onClick={() => onPickDay?.(row.day)}
                  >{`+${dots.length - MAX_DOTS}`}</button>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
