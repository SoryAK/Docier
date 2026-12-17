import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ScheduleView } from "@core/schedule-periods";
import { FloatingCard } from "./FloatingCard";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Goes straight to a period: type or step a year, then pick a month. In Year
 * view, pick a year from twelve, or type one.
 */
export function PeriodPicker({
  anchor,
  view,
  year,
  month,
  onGo,
  onClose,
}: {
  anchor: HTMLElement;
  view: ScheduleView;
  /** The period on show: its year, and its month counted from 0. */
  year: number;
  month: number;
  onGo: (year: number, month: number) => void;
  onClose: (refocus: boolean) => void;
}) {
  const [typed, setTyped] = useState(String(year));
  const [page, setPage] = useState(year - 5);
  const read = /^\d{4}$/.test(typed.trim()) ? Number(typed.trim()) : null;
  const pickYear = view === "year";

  function stepYear(by: number) {
    const next = (read ?? year) + by;
    setTyped(String(next));
  }

  const yearField = (
    <div className="sched-pick-year">
      {pickYear ? null : (
        <button type="button" className="sched-step-btn" aria-label="Previous year" onClick={() => stepYear(-1)}>
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
      )}
      <label className="sched-pick-label" htmlFor="sched-pick-year">
        Year
      </label>
      <input
        id="sched-pick-year"
        inputMode="numeric"
        maxLength={4}
        value={typed}
        data-autofocus
        aria-invalid={read === null}
        onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 4))}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || read === null) return;
          event.preventDefault();
          onGo(read, month);
        }}
      />
      {pickYear ? null : (
        <button type="button" className="sched-step-btn" aria-label="Next year" onClick={() => stepYear(1)}>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  return (
    <FloatingCard anchor={anchor} label={pickYear ? "Go to a year" : "Go to a month"} className="sched-pick" width={248} onClose={onClose}>
      {yearField}
      {pickYear ? (
        <>
          <div className="sched-pick-page">
            <button type="button" className="sched-step-btn" aria-label="Earlier years" onClick={() => setPage(page - 12)}>
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <span>{`${page}–${page + 11}`}</span>
            <button type="button" className="sched-step-btn" aria-label="Later years" onClick={() => setPage(page + 12)}>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="sched-pick-grid">
            {Array.from({ length: 12 }, (_, i) => page + i).map((y) => (
              <button key={y} type="button" className="sched-pick-cell" aria-current={y === year ? "true" : undefined} onClick={() => onGo(y, 0)}>
                {y}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="sched-pick-grid">
          {MONTHS.map((name, i) => (
            <button
              key={name}
              type="button"
              className="sched-pick-cell"
              aria-label={name}
              aria-current={i === month && read === year ? "true" : undefined}
              disabled={read === null}
              onClick={() => read !== null && onGo(read, i)}
            >
              {name.slice(0, 3)}
            </button>
          ))}
        </div>
      )}
    </FloatingCard>
  );
}
