import { clock } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ScheduleItem } from "@core/home-schedule";
import { shiftTimes } from "@core/role-shifts";
import { restLabel, weekRows, weekStart, weekTitle, type RestGap } from "@core/shift-week";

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

function moveWeek(start: string, by: number): string {
  const { y, m, d } = parts(start);
  return weekStart(new Date(Date.UTC(y, m - 1, d + by * 7)).toISOString().slice(0, 10));
}

/** Dots a row shows; the rest are counted, and still named in the row and in Coming up. */
const MAX_DOTS = 2;

/** The week as seven rows: a 0–24 h track of shift bars, and a dot for each task or other item. */
export function ScheduleWeek({
  items,
  today,
  rest,
  onOpen,
  viewMenu,
}: {
  items: ScheduleItem[];
  today: string;
  rest: Map<string, RestGap>;
  onOpen: (item: ScheduleItem) => void;
  /** The Week/Month menu, at the end of the week's title row. */
  viewMenu?: ReactNode;
}) {
  const timeFormat = useTimeFormat();
  const thisWeek = weekStart(today);
  const [start, setStart] = useState(thisWeek);
  // Home left open past midnight: when the day moves into another week, show it.
  useEffect(() => setStart(thisWeek), [thisWeek]);
  const rows = useMemo(() => weekRows(items, start, today, rest), [items, start, today, rest]);
  return (
    <div className="sched-weekview">
      <div className="sched-month">
        <div className="sched-month-nav">
          <button type="button" className="sched-nav" aria-label="Previous week" onClick={() => setStart(moveWeek(start, -1))}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <h3 className="sched-month-title" aria-live="polite">
            {start === thisWeek ? (
              weekTitle(start)
            ) : (
              <button type="button" className="sched-today-link" aria-label="Back to this week" onClick={() => setStart(thisWeek)}>
                {weekTitle(start)}
              </button>
            )}
          </h3>
          <button type="button" className="sched-nav" aria-label="Next week" onClick={() => setStart(moveWeek(start, 1))}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        {viewMenu}
      </div>
      <div className="sched-rows">
        {rows.map((row) => {
          const named = [
            ...row.bars.map((bar) =>
              bar.continued
                ? `${bar.item.title} until ${clock(bar.item.until ?? "", timeFormat)}`
                : `${bar.item.title} ${shiftTimes(bar.item.time ?? "", bar.item.until ?? "", timeFormat)}`,
            ),
            ...row.dots.map((item) => item.title),
          ];
          const name = `${longDay(row.day)}: ${named.length > 0 ? named.join(", ") : "nothing scheduled"}`;
          const { d, weekday } = parts(row.day);
          return (
            <div key={row.day} role="group" aria-label={name} className={`sched-row${row.isToday ? " is-today" : ""}`}>
              <span className="sched-row-day" aria-hidden="true">
                {WEEKDAYS[weekday].slice(0, 3)} {d}
              </span>
              <span className="sched-track">
                {row.bars.map((bar) => {
                  const { item } = bar;
                  const label = bar.continued
                    ? `${item.title}, ${item.detail}, until ${clock(item.until ?? "", timeFormat)}`
                    : `${item.title}, ${item.detail}, ${shiftTimes(item.time ?? "", item.until ?? "", timeFormat)}${bar.rest ? `, ${restLabel(bar.rest)}` : ""}`;
                  return (
                    <button
                      key={`${item.id}-${bar.continued ? "c" : "s"}`}
                      type="button"
                      className={`sched-bar${bar.clash ? " is-clash" : ""}${bar.continued ? " is-continued" : ""}${bar.rest ? " has-rest" : ""}`}
                      style={{ left: `${(bar.from / 1440) * 100}%`, width: `${((bar.to - bar.from) / 1440) * 100}%` }}
                      aria-label={label}
                      title={label}
                      onClick={() => onOpen(item)}
                    >
                      {bar.rest ? <span className="sched-rest-mark" aria-hidden="true" /> : null}
                      <span aria-hidden="true">{bar.continued ? `→ ${clock(item.until ?? "", timeFormat)}` : item.title}</span>
                    </button>
                  );
                })}
              </span>
              <span className="sched-row-dots">
                {row.dots.slice(0, MAX_DOTS).map((item) => (
                  <button
                    key={`${item.kind}-${item.id}`}
                    type="button"
                    className={`sched-dot is-${item.kind} sched-row-dot`}
                    aria-label={item.title}
                    title={item.title}
                    onClick={() => onOpen(item)}
                  />
                ))}
                {row.dots.length > MAX_DOTS ? (
                  <span className="sched-row-more" aria-hidden="true">{`+${row.dots.length - MAX_DOTS}`}</span>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
