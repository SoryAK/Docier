import { useMemo } from "react";
import type { ScheduleItem } from "@core/home-schedule";
import { yearMonths, type YearCell } from "@core/schedule-periods";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "3", "3 and 14" or "3, 5 and 14". */
function listDays(days: number[]): string {
  return days.length < 2 ? days.join("") : `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}`;
}

/** The month button says what the hidden grid shows: today, if it falls here, and each day with shifts or events. */
function monthLabel(name: string, year: number, cells: Array<YearCell | null>): string {
  const dayOf = (iso: string) => Number(iso.slice(8));
  const today = cells.find((cell) => cell?.isToday);
  const shifts = cells.filter((cell) => cell?.isShift).map((cell) => dayOf(cell!.day));
  const events = cells.filter((cell) => cell?.isEvent).map((cell) => dayOf(cell!.day));
  return [
    `Open ${name} ${year}`,
    ...(today ? [`today is ${dayOf(today.day)} ${name}`] : []),
    ...(shifts.length > 0 ? [`${shifts.length} ${shifts.length === 1 ? "day" : "days"} with shifts: ${listDays(shifts)} ${name}`] : []),
    ...(events.length > 0 ? [`${events.length} ${events.length === 1 ? "day" : "days"} with events: ${listDays(events)} ${name}`] : []),
  ].join(", ");
}

/** Today is ringed, a shift day is a round dot and an event day has a band along its foot, so none rests on colour alone. */
function markerClass(cell: YearCell): string | undefined {
  const marks = [...(cell.isToday ? ["is-today is-ring"] : []), ...(cell.isShift ? ["is-shift is-dot"] : []), ...(cell.isEvent ? ["is-event is-band"] : [])];
  return marks.length > 0 ? marks.join(" ") : undefined;
}

/** A year at a glance: twelve small months with shift and event days marked. A month's name opens it. */
export function ScheduleYear({
  items,
  today,
  year,
  onOpenMonth,
}: {
  items: ScheduleItem[];
  today: string;
  year: number;
  /** Opens the month starting on this day in Month view. */
  onOpenMonth: (first: string) => void;
}) {
  const months = useMemo(() => yearMonths(year, items, today), [year, items, today]);
  return (
    <div className="sched-yearview">
      <div className="sched-year">
        {months.map((month, index) => (
          <div key={month.first} className={`sched-mini${month.isNow ? " is-now" : ""}`}>
            <button
              type="button"
              className="sched-mini-name"
              aria-label={monthLabel(MONTHS[index], year, month.cells)}
              onClick={() => onOpenMonth(month.first)}
            >
              {month.name}
              {month.shiftDays > 0 ? <small aria-hidden="true">{month.shiftDays}</small> : null}
            </button>
            <div className="sched-mini-days" aria-hidden="true">
              {month.cells.map((cell, at) =>
                cell === null ? (
                  <span key={`lead-${at}`} className="is-blank" />
                ) : (
                  <span key={cell.day} className={markerClass(cell)} />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
