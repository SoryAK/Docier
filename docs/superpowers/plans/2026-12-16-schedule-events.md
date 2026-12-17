# Schedule events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Schedule gets a plain event that can span days. Adding works from one form with Event · Shift · Task tabs. A click on an item reads it first, and the period gets a picker. Coming up stops growing the card.

**Architecture:**
- **Server:** events are stored in their own `schedule_events` table and served like shifts.
- **Core:** `scheduleItems` spreads an event over its days, one item per day with a `span`, so Month dots, Week rows, Year shading and the picked day's list all work without view-specific code. Range lines and "day 2 of 12" read `span`.
- **Web:** React renders; logic stays in `core/`.

**Spec:** `docs/superpowers/specs/2026-12-16-schedule-events-design.md`. Approved look: `web/prototypes/calendar-events/index.html`.

**Branch:** `feat/schedule-events`, stacked on `feat/home-activity-feed`.

## Global Constraints

- The form's kinds are Event, Shift and Task, with Event as the default for ＋. Interviews and offer decisions are no longer offered in ＋. They read with "Open the application".
- **An event has:**
  - title (required);
  - `first` and `last` day (`last` ≥ `first`);
  - `allDay`, or `start` and `end` (HH:MM);
  - optional `role_id`;
  - `note`.
- Deleting a job keeps its events and drops their job.
- Backups export and restore events.
- A click on any item opens the read card. ✎ Edit opens that kind's form, and Delete removes after the same confirm the forms use.
- The ‹ › arrows sit beside the period's name. The name opens a picker: type a year, then pick a month; in Year view, type or pick a year.
- Coming up has a fixed height of about four rows and scrolls inside itself. "Show all" goes.

## Review Focus

1. An event whose `last` is before `first`, or with a bad time, is refused with a message, and nothing is saved.
2. A range crossing a month or a year shows on both sides, in Month and in Year.
3. Coming up shows a range once: on its first day, or as "now" when it started before today.
4. Deleting the job of an event keeps the event.
5. A backup round trip keeps events.

---

### Task 1: Events in core and on the server
**Files:**
- `core/schedule-events.ts` (+ test): `prepareEvent(input) → {ok, value} | {ok:false, error}`, with codes `event-title-missing`, `event-day-invalid`, `event-order-invalid` and `event-time-invalid`.
- `server/db.ts`: the table.
- `server/schedule-events.ts`: list, add, change and remove.
- `server/app.ts`:
  - `GET /api/schedule-events`;
  - `POST /api/schedule-events`;
  - `PUT /api/schedule-events/:id`;
  - `DELETE /api/schedule-events/:id`.
- `server/work-map.ts`: a deleted role sets `role_id` to NULL. With `?events=remove` on the delete, its events are deleted instead; Career History's Remove confirmation offers that as an unticked box when the chosen jobs have events.
- `server/portability.ts`: both lists.
- `server/schedule-events.test.ts`: add, change, remove, refusals, role delete keeps the event, backup round trip, and private to the occupant.

### Task 2: Events on the calendar, in core
**Files:**
- `core/home-schedule.ts` (+ test):
  - `ScheduleFeed.events?`;
  - `ScheduleKind` gains `"event"`;
  - `ScheduleItem` gains `span?: {first, last, index, count}`.
  - `scheduleItems` gives one item per day of an event. `comingUp` lists a range once. `kindsOn` orders events first.
  - The filter gains `events`; the choices show only buckets that hold something.
  - `spanText(item)` gives "day 2 of 12" or "Dec 21 – Jan 1".
- `core/schedule-periods.ts` (+ test): `pickTarget(view, year, month)` gives the start of the period.

### Task 3: The card
**Files:**
- `web/src/EventForm.tsx`: Title, From → To, All day or times, Job, Notes, with Remove when changing.
- `ScheduleForms.tsx`: `FormDialog` takes `tabs`, and the Shift and Task forms pass them.
- `ScheduleItemCard.tsx`: the read card.
- `ScheduleCard.tsx`:
  - load events;
  - ＋ opens Event;
  - items open the card;
  - ‹ name › with the picker;
  - Coming up is a fixed-height box;
  - range lines in the month cells.
- `ScheduleWeek` and `ScheduleYear`: range marks.
- CSS: `.is-event`.
- Tests: `ScheduleEvents.test.tsx`, and updates to the Schedule tests that used ＋ → Shift, clicking an item to edit, "Show all" and the header arrows.

## Finishing
Full `pnpm test` and `tsc`, then check in the dev app (side column and filled). A fresh review follows; fix the Important findings test-first. Then push and open the PR on `feat/home-activity-feed`.
