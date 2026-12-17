import { useMemo } from "react";
import type { ScheduleItem } from "@core/home-schedule";
import { yearMonths } from "@core/schedule-periods";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A year at a glance: twelve small months with shift days marked. A month's name opens it. */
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
              aria-label={`Open ${MONTHS[index]} ${year}${month.shiftDays > 0 ? `, ${month.shiftDays} ${month.shiftDays === 1 ? "day" : "days"} with shifts` : ""}`}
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
                  <span key={cell.day} className={[cell.isToday ? "is-today" : cell.isShift ? "is-shift" : "", cell.isEvent ? "is-event" : ""].filter(Boolean).join(" ") || undefined} />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
