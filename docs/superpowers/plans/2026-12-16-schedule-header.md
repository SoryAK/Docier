# Schedule's header Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Schedule's panel header carries ‹ Today ›, the view (Week, Month or the new Year) and ＋ Add; the calendar body below shows only the period.

**Architecture:** Which period is on show, and how it steps, is plain logic in `core/schedule-periods.ts`; the Year view's twelve months are built there too. `ScheduleCard` owns the view and the period's first day and hands them to the week, month and year bodies, which no longer carry arrows or the view menu.

**Tech Stack:** React 19, `@astryxdesign/core` DropdownMenu, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md`, Part 2. Branch `feat/home-schedule-header`, stacked on `feat/home-panels`.

## Global Constraints

- The header holds the title, then **‹ Today ›** as one small control, the view, and **＋**.
- View is Week, Month or Year, in a kit `DropdownMenu`, remembered under `docier:schedule-view` (an unknown value means Month).
- ‹ › step a week, month or year. **Today** returns to the period holding today and is disabled there.
- Where Schedule has been stepped to is not remembered: it opens on today's period.
- ＋ opens the same Add menu (Shift, Interview, Offer decision, Task); Interview and Offer decision only while `canAddApplicationItems`.
- The next item, the Show filter and the hours this week stay.
- Year: twelve small months, shift days marked, today marked; a month's name opens it in Month view.
- The tour anchor `data-tour="schedule"` stays on the panel.

## Review Focus

1. Stepping across a year boundary in Week view (27 Dec – 2 Jan) and in Month view (December → January) lands on the right period.
2. Today is disabled on the current period in every view, and enabled one step away.
3. A month opened from Year keeps Month view afterwards and is remembered as the view.
4. Picking a day in Month view and then stepping away and back leaves no stale pick on another month.
5. Home left open past midnight into a new week or month: Today becomes enabled and returns to the new period.

---

### Task 1: Periods and the year's months, in core

**Files:** Create `core/schedule-periods.ts`, Test `core/schedule-periods.test.ts`

**Interfaces — Produces:**
- `type ScheduleView = "week" | "month" | "year"`
- `periodStart(view, day: string): string` — week: its Sunday (`weekStart` from `core/shift-week.ts`); month: `YYYY-MM-01`; year: `YYYY-01-01`.
- `stepPeriod(view, start: string, by: number): string`
- `holdsToday(view, start: string, today: string): boolean`
- `yearMonths(year: number, items: ScheduleItem[], today: string): YearMonth[]` with `YearMonth = { first: string; name: string; shiftDays: number; isNow: boolean; cells: Array<{ day: string; isShift: boolean; isToday: boolean } | null> }` — leading `null`s for the weekday the month starts on (Sunday first).

- [ ] Tests: `stepPeriod("week","2026-12-27",1)` is `"2027-01-03"`; `stepPeriod("month","2026-12-01",1)` is `"2027-01-01"`; `stepPeriod("year","2026-01-01",-1)` is `"2025-01-01"`; `holdsToday` for each view; `yearMonths(2026, [a shift on 2026-12-16, a task on 2026-12-17], "2026-12-16")` gives 12 months, December `shiftDays` 1, `isNow` true, its first cell after 2 leading nulls (1 Dec 2026 is a Tuesday) and the 16th `isShift` and `isToday`, the 17th not a shift.
- [ ] Run `pnpm vitest run core/schedule-periods.test.ts`: fails (module missing). Implement. Passes. Commit.

### Task 2: The header and the three bodies

**Files:** Modify `web/src/ScheduleCard.tsx`, `web/src/ScheduleWeek.tsx`, `web/src/schedule-card.css`; Create `web/src/ScheduleYear.tsx`; Test `web/src/ScheduleHeader.test.tsx`, and update `ScheduleCard.test.tsx` / `ScheduleWeek.test.tsx` / `HomeWorkspace.test.tsx` where they used the old in-body arrows or "Back to this week".

- `ScheduleCard` keeps `view` (read/written as today, now with `"year"`) and `start` (initially `periodStart(view, today)`); changing the view moves `start` to the period holding the old `start` (or today, when that period held today).
- Header tools, in order: hours this week, a `.sched-step` group with buttons "Previous week|month|year", "Today" (accessible name "Back to today", `disabled` when `holdsToday`), "Next week|month|year"; the view `DropdownMenu` (aria-label `View: <name>`, items Week, Month, Year); the ＋ button (aria-label "Add to schedule", icon only) with today's menu.
- Month body: the month's name as its title, then the grid. The Astryx calendar hooks follow `start`. A picked day outside the shown month is dropped from the grid's pick.
- Week body: `ScheduleWeek` takes `start` and shows its title and rows; no arrows, no view menu.
- Year body: `ScheduleYear` shows the year, then twelve minis; each month's name is a button "Open <Month> <year>" that sets Month view at that month.

- [ ] Tests (first, failing): steps a week, a month and a year and names the period; Today is disabled on the current period and brings it back; Year shows twelve months with today's shift day marked, and a month's name opens it in Month view, which is then remembered; ＋ opens Shift and Task (and Interview, Offer decision while applying); the view menu lists Week, Month and Year.
- [ ] Run them: fail. Implement. Run `pnpm vitest run web/src` and `pnpm exec tsc -p . --noEmit`: pass. Commit.

## Finishing

- Full `pnpm test`, check in the dev app (Week, Month, Year, stepping, Today, ＋), a fresh whole-branch review, fix Important findings test-first, push `feat/home-schedule-header` and open its PR on `feat/home-panels`.
