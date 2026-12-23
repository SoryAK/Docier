# Home Schedule Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Schedule card on Home's right column, above the role card, showing a month and what's coming up, where tasks with due dates (and, once Opportunities is back, interviews and offer decisions) are added, changed and removed.

**Architecture:** `core/home-schedule.ts` turns the `GET /api/career-management` payload into dated schedule items, coming-up groups and a month grid. Tasks get their own server routes, read through a new `prepareTask` in `core/career-management.ts`. The web side adds `ScheduleCard` (Home), one form per kind in `ScheduleForms.tsx` shared by Home and the Opportunities page, and a flag derived from `isHiddenArea("opportunities")` that switches interview and offer adding on or off.

**Tech Stack:** TypeScript, Hono + node:sqlite, React + Vite, `@astryxdesign/core` (Dialog, AlertDialog, TextInput, Selector), lucide-react, vitest + Testing Library (jsdom, no jest-dom matchers).

**Spec:** `docs/superpowers/specs/2026-12-14-home-schedule-design.md`

## Global Constraints

- Install and run with pnpm. Tests: `pnpm vitest run <file>`. Typecheck: `pnpm typecheck`.
- Management logic lives in `core/` (AGENTS.md): parsing dates, which records count as items, ordering, overdue, the month grid and task reading are all `core/`, tested there.
- One form per kind, used for adding and changing, on Home and on Opportunities (AGENTS.md: the fields used to add a record are the fields used to change it). Anything added from the card can be changed and removed from the card.
- No new dependencies, tables or columns. Docier's colors: navy `#0d345e`, navy-2 `#2d5e91`, tan `#ead8b4`, gold `#a78b71`, work area `#f5f3f0`. Kind marks: interview `#2d5e91`, offer decision `#b4532a`, task `#6f7f5c`. Geist font, body 13 px, card titles 14 px, `font-variant-numeric: tabular-nums` for dates and times.
- The right column keeps the role panel's current width (330 px). The activity panel is not changed.
- Release flag: while `isHiddenArea("opportunities")` is true, "＋ Add" opens the Task form directly, and the empty card reads "Nothing scheduled. Add a task with a due date." Otherwise "＋ Add" opens a menu (Interview, Offer decision, Task) and the empty card reads "Nothing scheduled. Add an interview, an offer decision or a task." Stored interviews and offers always show and can always be changed and removed.
- Dates: interview `scheduled_at` is written as `YYYY-MM-DDTHH:mm` (no zone); offer `decision_due_at` and task `due_on` as `YYYY-MM-DD`. Reading is lenient: seconds and `Z` or an offset are accepted and converted to local time, and a date-only interview has no time. Anything else is not on the grid or in Coming up, but still opens in its form. The server adds no new date rejections.
- Commits as Sory Kaba with the no-reply address (`git -c user.name="Sory Kaba" -c user.email="131464999+SoryAK@users.noreply.github.com" commit ...`). Messages are plain sentences ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, naming no other product. Never commit `.superpowers/`.

## Review Focus

1. An interview stored with `Z` near midnight lands on the local day, not the UTC day (Task 2 test `converts a zoned time to the local day`).
2. Impossible dates such as `2026-02-30` or `2026-13-01` are not items, and don't throw (Task 2 test `skips impossible dates`).
3. Changing one task from the card leaves the plan's other tasks with their ids and statuses (Task 1 test `changes one task and leaves the others alone`).
4. Moving the month across a year boundary (December to January and back) shows the right days and title (Task 3 test `moves across the year`).
5. "New plan…" with a blank plan title saves nothing and says why (Task 4 test `refuses a new plan without a title`).

---

### Task 1: Task routes

**Files:**
- Modify: `core/career-management.ts` (add `prepareTask`, add `"status-invalid"` to `CareerManagementError`)
- Modify: `server/career-management.ts` (add `createTask`, `updateTask`, `removeTask`)
- Modify: `server/app.ts` (three routes, beside the plan routes near `app.put("/api/plans/:id"`)
- Test: `server/career-plans.test.ts`

**Interfaces:**
- Produces:
  - `export type PreparedTask = { title: string; dueOn: string | null; status: "todo" | "doing" | "done" }`
  - `export function prepareTask(input: unknown): { ok: true; value: PreparedTask } | { ok: false; error: CareerManagementError }`. Trims; blank title → `title-required`; blank `dueOn` → `null`; missing status → `"todo"`; a status outside the three → `status-invalid`.
  - `POST /api/plans/:id/tasks` `{title, dueOn}` → 201 `{task: {id, planId, title, dueOn, status}}`; unknown plan → 404 `{error:"not-found"}`.
  - `PUT /api/tasks/:id` `{title?, dueOn?, status?}` → 200 `{task}`. A field left out keeps its value (merge the stored row into the input before `prepareTask`, as `updatePlan` does). Unknown task → 404.
  - `DELETE /api/tasks/:id` → 200 `{ok: true}`; unknown → 404.
  - Ownership: a task belongs to the occupant when its plan's `occupant_id` matches. Use the existing `careerError` for status codes.

- [ ] **Step 1: Write the failing tests** in `server/career-plans.test.ts`, reusing its `setup()`:
  - `reads a task the same way for adding and changing`: `prepareTask({title:" Call ", dueOn:" 2026-12-15 "})` → `{ok:true, value:{title:"Call", dueOn:"2026-12-15", status:"todo"}}`; `prepareTask({title:""})` → `{ok:false, error:"title-required"}`; `prepareTask({title:"x", status:"later"})` → `{ok:false, error:"status-invalid"}`; `prepareTask({title:"x", dueOn:""}).value.dueOn` is `null`.
  - `adds one task to a plan`: a plan with task "Ask boss"; POST `{title:"Call Jefferson", dueOn:"2026-12-15"}` → 201, and `plans()[0].tasks` titles are `["Ask boss","Call Jefferson"]` with the new one's `due_on` `"2026-12-15"` and `status` `"todo"`.
  - `changes one task and leaves the others alone`: a plan with tasks A and B; set B done with `PUT /api/tasks/:idB {status:"done"}`; then `PUT /api/tasks/:idA {title:"A2"}`. Afterwards, A keeps its id and has title `"A2"`, B keeps its id with status `"done"` and its title, and A's `due_on` is unchanged.
  - `removes one task`: DELETE → 200, and the plan still exists with its other tasks.
  - `refuses unknown tasks and plans`: POST to `/api/plans/nope/tasks`, PUT and DELETE `/api/tasks/nope` → 404 each; PUT with `{title:"  "}` → 400.
- [ ] **Step 2: Run them to see them fail.** `pnpm vitest run server/career-plans.test.ts`. Expected: FAIL (`prepareTask` is not exported, routes 404).
- [ ] **Step 3: Implement `prepareTask`, the three store functions, and the routes.** Reuse `insertPlanTasks`' insert shape for the new row; return the camelCase task.
- [ ] **Step 4: Run the tests to see them pass.** The same command. Expected: PASS, including the file's existing plan tests.
- [ ] **Step 5: Commit** `core/career-management.ts server/career-management.ts server/app.ts server/career-plans.test.ts`: "Tasks can be added, changed and removed one at a time, without resetting the rest of the plan."

### Task 2: Schedule items in core

**Files:**
- Create: `core/home-schedule.ts`
- Test: `core/home-schedule.zoned.test.ts`

**Interfaces:**
- Produces (all exported from `core/home-schedule.ts`):
  - `export type ScheduleKind = "interview" | "offer" | "task"`
  - `export type ScheduleFeed = { opportunities: Array<{id: string; title: string; organization: string}>; applications: Array<{id: string; opportunity_id: string; stage: string}>; interviews: Array<{id: string; application_id: string; kind: string; scheduled_at: string; notes: string}>; offers: Array<{id: string; application_id: string; summary: string; decision_due_at: string | null}>; plans: Array<{id: string; title: string; status: string; tasks: Array<{id: string; plan_id: string; title: string; due_on: string | null; status: string}>}> }`
  - `export type ScheduleItem = { kind: ScheduleKind; id: string; parentId: string; day: string; time: string | null; title: string; detail: string; done: boolean; open: boolean }`. `day` is a local `YYYY-MM-DD`; `time` is `HH:mm` or `null`; `parentId` is the application id (interview, offer) or the plan id (task); `open` is false for a decided offer's application.
  - `export function localDay(date: Date): string`
  - `export function readScheduleDate(value: string | null | undefined): { day: string; time: string | null } | null`
  - `export const INTERVIEW_KINDS: ReadonlyArray<{ value: string; label: string }>` = `phone-screen` "Phone screen", `interview` "Interview", `panel` "Panel", `final` "Final".
  - `export function interviewKindLabel(kind: string): string`: a preset's label, otherwise the stored text.
  - `export function scheduleItems(feed: ScheduleFeed): ScheduleItem[]`
  - `export function comingUp(items: ScheduleItem[], today: string): { overdue: ScheduleItem[]; days: Array<{ day: string; items: ScheduleItem[] }> }`
  - `export function itemsOn(items: ScheduleItem[], day: string): ScheduleItem[]`
  - `export function monthGrid(year: number, month: number, items: ScheduleItem[], today: string): Array<{ day: string; inMonth: boolean; isToday: boolean; kinds: ScheduleKind[] }>`. `month` is 0–11. Whole weeks from Sunday to Saturday covering the month. `kinds` has at most one of each, in the order interview, offer, task, from `itemsOn` that day.

Rules (from the spec):
- Interview: every interview whose `scheduled_at` reads. Title `Interview · {organization}`; detail `{opportunity title}`, plus ` · {interviewKindLabel(kind)}` when kind isn't `interview`. `done` false.
- Offer: only with a readable `decision_due_at`. Title `Offer decision · {organization}`; detail the summary. `open` is false when the application's stage is `accepted`, `declined`, `withdrawn` or `rejected`.
- Task: only with a readable `due_on`, in a plan whose status isn't `completed`. Title is the task title; detail `Task · {plan title}`; `done` is `status === "done"`.
- `scheduleItems` sorts by day, then untimed before timed, then by time, then by title.
- `comingUp`: `overdue` holds tasks not done and open offers with `day < today`, oldest first. Past interviews are never overdue. `days` holds items with `day >= today`, leaving out done tasks and closed offers, grouped by day, soonest first.
- `readScheduleDate` accepts `YYYY-MM-DD`, and `YYYY-MM-DD[T ]HH:mm[:ss[.fff]]`, optionally ending with `Z` or `±HH:mm` / `±HHmm`. With a zone, convert through `Date` to the local day and time. Rejects impossible calendar dates and hours or minutes out of range. Returns `null` for anything else.

- [ ] **Step 1: Write the failing tests** in `core/home-schedule.zoned.test.ts`, with a small `feed()` builder:
  - `reads plain dates and times`: `"2026-12-15"` → `{day:"2026-12-15", time:null}`; `"2026-12-15T10:00"` → `{day:"2026-12-15", time:"10:00"}`; `"2026-12-15 10:00:30"` → time `"10:00"`.
  - `converts a zoned time to the local day`: for `const v = "2026-12-15T23:30:00Z"`, the result equals `{day: localDay(new Date(v)), time: <local HH:mm of new Date(v)>}`.
  - `skips impossible dates`: `"2026-02-30"`, `"2026-13-01"`, `"2026-12-15T25:00"`, `"next Tuesday"`, `""` and `null` → `null`.
  - `makes items from interviews, offers and tasks`: one of each gives the titles and details above. `Interview · Jefferson Health` / `Clinical Nurse Manager · Panel` for kind `panel`; detail `Clinical Nurse Manager` for kind `interview`; `Offer decision · Mercy Hospital` / `Charge Nurse, nights`; `Send thank-you notes` / `Task · Job search plan`.
  - `leaves out undated items and completed plans`: an offer with `decision_due_at: null`, a task with `due_on: null`, and a dated task in a `completed` plan → no items.
  - `orders a day untimed first, then by time`: on one day a task (due), a 14:00 interview and a 09:00 interview → task, 09:00, 14:00.
  - `puts late tasks and open offers in overdue`: with today `"2026-12-14"`: a task due `12-10` not done, a task due `12-12` done, an interview on `12-11`, an offer due `12-09` on an `offer`-stage application, and an offer due `12-08` on a `declined` application. `overdue` ids are [offer 12-09, task 12-10], and `days` is empty.
  - `groups what's coming by day`: items on `12-14`, `12-15` and `12-15` give `days` `[{day:"2026-12-14", items:[1]}, {day:"2026-12-15", items:[2]}]`; a done task on `12-16` is left out.
  - `lays out December 2026`: `monthGrid(2026, 11, items, "2026-12-14")` has length 35. The first cell is `2026-11-29` with `inMonth` false; `2026-12-01` is index 2; the last cell is `2027-01-02`. Only `2026-12-14` has `isToday`. A day with a task and an interview has `kinds` `["interview","task"]`.
  - `interviewKindLabel`: `"phone-screen"` → `"Phone screen"`, `"Coffee chat"` → `"Coffee chat"`.
- [ ] **Step 2: Run them to see them fail.** `pnpm vitest run core/home-schedule.zoned.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `core/home-schedule.ts`** with the signatures and rules above. No dependencies; local dates come from `Date` getters, never `toISOString()`.
- [ ] **Step 4: Run them to see them pass.** The same command. Expected: PASS.
- [ ] **Step 5: Commit** both files: "Core reads the schedule: interviews, offer decisions and dated tasks, what's overdue and coming up, and a month to show them on."

### Task 3: The Schedule card on Home (reading)

**Files:**
- Create: `web/src/ScheduleCard.tsx`, `web/src/schedule-card.css`
- Modify: `web/src/HomeWorkspace.tsx` (right column), `web/src/home-workspace.css` (column)
- Test: `web/src/ScheduleCard.test.tsx`

**Interfaces:**
- Consumes: Task 2's exports.
- Produces:
  - `export function ScheduleCard(props: { today: Date; canAddApplicationItems: boolean; onOpenOpportunities: () => void }): JSX.Element`. It loads `/api/career-management` itself on mount, and exposes `reload` to Tasks 4 and 5 through local state.
  - The right column wrapper `<div className="home-ws-side">` holds `ScheduleCard` and then `RoleInspector`, at 330 px. Below 900 px, the existing container rule makes the column full width under the main column. The column scrolls when it's taller than the viewport.
  - `HomeWorkspace` passes `today={now}`, `canAddApplicationItems={!isHiddenArea("opportunities")}`, and `onOpenOpportunities={() => { window.location.hash = "#opportunities"; }}`.

Card markup and copy (pinned):
- `<section aria-label="Schedule">` with an `h2` "Schedule". Month title `{Month} {year}` ("December 2026"), between buttons named "Previous month" and "Next month". A "＋ Add" button named "Add to schedule" (inert in this task, wired in Task 4).
- The grid is a `role="grid"` with weekday column headers S M T W T F S. Each day is a button whose accessible name is `{Weekday}, {Month} {d}` plus `, {n} item(s)` when it has items ("Tuesday, December 15, 1 item", "Thursday, December 17, 2 items"). `aria-pressed` marks the picked day, and `aria-current="date"` marks today. Up to three dots per day in the kind colors. Days outside the month are dimmed. Arrow keys move between days (roving tabindex, like the timeline).
- Below the grid, a list headed "Coming up" (or `{Weekday} {d}`, e.g. "Tuesday 15", when a day is picked). With a day picked, a "Coming up" button goes back; clicking the picked day again also goes back.
- Coming up: an "Overdue" subheading in `#b4532a` when there is any, then day subheadings: "Today · Mon 14" for today, otherwise "Tue 15". Shows 4 items in total (overdue first), then a button "Show all {N}" that shows the rest; then "Show fewer".
- An item row is a button: a time cell ("10:00", or "Due" when untimed), a kind mark, the title, and the detail line. Its accessible name is `{title}, {detail}, {time or "due"}`. In this task, clicking does nothing; Task 4 wires it.
- Empty (no items at all): the grid, then "Nothing scheduled. Add a task with a due date." when `canAddApplicationItems` is false, or "Nothing scheduled. Add an interview, an offer decision or a task." when true. With items but nothing coming up: "Nothing coming up."

- [ ] **Step 1: Write the failing tests** in `web/src/ScheduleCard.test.tsx` with `stubBrowser()` and `useRealApp()` (as `HomeWorkspace.test.tsx` does). Seed with `send`: a plan `{title:"Job search plan", horizon:"90 days", tasks:[{title:"Follow up with Jefferson", dueOn:"2026-12-14"}, {title:"Send thank-you notes", dueOn:"2026-12-18"}, {title:"Update references", dueOn:"2026-12-10"}]}`. Render `<ScheduleCard today={new Date(2026, 11, 14)} canAddApplicationItems={false} onOpenOpportunities={() => {}} />`.
  - `shows the month and marks today`: the heading "December 2026"; the day button named "Monday, December 14, 1 item" has `aria-current="date"`.
  - `lists overdue first, then what's coming`: within the "Schedule" region, the texts appear in this order: "Overdue", "Update references", "Today · Mon 14", "Follow up with Jefferson", "Fri 18", "Send thank-you notes".
  - `shows a picked day`: clicking "Friday, December 18, 1 item" shows the heading "Friday 18" with only "Send thank-you notes"; clicking "Coming up" brings back "Overdue".
  - `moves across the year`: "Next month" shows "January 2027", and its first day cell is named starting "Sunday, December 27"; "Previous month" twice shows "November 2026".
  - `shows four, then all`: with 6 coming items, 4 rows show, then "Show all 6" shows 6 and "Show fewer".
  - `says how to start when empty`: with no plans, the text "Nothing scheduled. Add a task with a due date."; re-rendered with `canAddApplicationItems` true, "Nothing scheduled. Add an interview, an offer decision or a task."
  - In `HomeWorkspace.test.tsx`: `puts the schedule above the role`. After `twoJobs()` and `showHome()`, the region "Schedule" comes before the complementary region "Selected role" in document order.
- [ ] **Step 2: Run them to see them fail.** `pnpm vitest run web/src/ScheduleCard.test.tsx web/src/HomeWorkspace.test.tsx`. Expected: FAIL (module not found, and no "Schedule" region).
- [ ] **Step 3: Implement `ScheduleCard`, its CSS, and the `home-ws-side` column.** Use the card look of `home-ws-card` (white raised surface on the work area), the reference mock's proportions, and lucide `ChevronLeft`, `ChevronRight` and `Plus`.
- [ ] **Step 4: Run them to see them pass.** The same command, plus `pnpm vitest run web/src/HomeOne.test.tsx` (Home's existing behavior). Expected: PASS.
- [ ] **Step 5: Commit** the five files: "Home's right column starts with a Schedule card: the month, what's overdue, and what's coming up."

### Task 4: The task form, on the card

**Files:**
- Create: `web/src/ScheduleForms.tsx` (Task form here; Task 5 adds the others)
- Modify: `web/src/ScheduleCard.tsx`
- Test: `web/src/ScheduleForms.test.tsx`

**Interfaces:**
- Consumes: Task 1's routes, and Task 2's `ScheduleFeed` and `ScheduleItem`.
- Produces:
  - `export function TaskForm(props: { feed: ScheduleFeed; editing: { taskId: string } | null; planId?: string; isOpen: boolean; onClose: () => void; onSaved: () => void }): JSX.Element`
  - A dialog (`Dialog` + `DialogHeader`, `purpose="form"`, width 440), titled "New task" or "Edit task".
    - Fields: "Title" (required), "Due date" (`type="date"`), and "Plan" (a select of plans whose status isn't `completed`, then "New plan…").
    - Choosing "New plan…" shows "Plan title". With no plans, "New plan…" is chosen by default.
    - The note "A task without a due date won't appear on the schedule." shows under Due date.
    - When editing, there's a "Done" checkbox, and the plan is fixed (shown as text).
    - Buttons: "Save" and "Cancel"; when editing, "Remove".
    - Remove opens an `AlertDialog` titled `Remove the task "{title}"?` with action "Remove".
  - Saving:
    - Adding: POST `/api/plans/:id/tasks`. For "New plan…", POST `/api/plans` `{title, outcome:"", horizon:"90 days"}` first, then the task.
    - Editing: PUT `/api/tasks/:id` `{title, dueOn, status}`, where `status` is `done` when checked, and otherwise the task's stored status (or `todo` if it was `done`).
    - Errors show in a `Banner` inside the dialog, with these messages:
      - blank title: "Give the task a title."
      - blank plan title: "Give the new plan a title."
      - anything else: "Could not save that task."
  - In `ScheduleCard`:
    - When `canAddApplicationItems` is false, "＋ Add" opens `TaskForm` for adding.
    - Clicking a task row opens it for editing.
    - `onSaved` reloads `/api/career-management`.

- [ ] **Step 1: Write the failing tests** in `web/src/ScheduleForms.test.tsx` (real app, card rendered as in Task 3, today `2026-12-14`):
  - `adds a task from the card`: with plan "Job search plan", press "Add to schedule", type the title "Call Mercy HR", set the due date `2026-12-16`, and Save. The dialog closes, and "Call Mercy HR" shows in Coming up under "Wed 16".
  - `adds a task to a new plan`: with no plans, the form shows "Plan title". Fill "Job search" and the title "Call Mercy HR", and Save. `/api/career-management` then has one plan "Job search" with that task.
  - `refuses a new plan without a title`: with no plans, a title but a blank plan title → the alert "Give the new plan a title." shows, and `/api/career-management` still has no plans.
  - `changes a task and marks it done`: click the row "Follow up with Jefferson…", change the title to "Follow up with Jefferson HR", check "Done", and Save. The row leaves Coming up; picking "Monday, December 14, 1 item" shows "Follow up with Jefferson HR".
  - `removes a task`: open the row, press "Remove", then confirm "Remove". The row is gone, and the plan still has its other tasks.
- [ ] **Step 2: Run them to see them fail.** `pnpm vitest run web/src/ScheduleForms.test.tsx`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `TaskForm` and wire it into `ScheduleCard`.** Follow `DocumentsPage.tsx`'s Dialog and form pattern (`TextInput`, `Selector`, `Banner`).
- [ ] **Step 4: Run them to see them pass.** The same command, plus `pnpm vitest run web/src/ScheduleCard.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit**: "Tasks are added, changed, marked done and removed from the Schedule card."

### Task 5: Interviews and offer decisions, and the Opportunities page

**Files:**
- Modify: `web/src/ScheduleForms.tsx` (add `InterviewForm` and `OfferForm`)
- Modify: `web/src/ScheduleCard.tsx` (the Add menu when `canAddApplicationItems`, and opening interview and offer rows)
- Modify: `web/src/CareerWorkspace.tsx` (Opportunities lists interviews, offers and tasks, and opens the same forms)
- Test: `web/src/ScheduleForms.test.tsx`, `web/src/ScheduleOpportunities.test.tsx`

**Interfaces:**
- Consumes: Task 4's `TaskForm` props pattern, and the existing interview and offer routes.
- Produces:
  - `export function InterviewForm(props: { feed: ScheduleFeed; editing: { interviewId: string } | null; applicationId?: string; isOpen: boolean; onClose: () => void; onSaved: () => void; onOpenOpportunities: () => void }): JSX.Element`
    - Titled "New interview" or "Edit interview".
    - "Application": a select of applications not `withdrawn`, `rejected` or `declined`, labelled `{opportunity title} · {organization}`. It's fixed when editing.
    - "Kind": `INTERVIEW_KINDS`, then "Other". "Other" shows "Kind name", and a stored kind outside the presets opens as Other with its text.
    - "Date and time" (`type="datetime-local"`, required) and "Notes".
    - With no applications: the text "Start an application on Opportunities first" and a button "Open Opportunities", which calls `onOpenOpportunities`, instead of the fields.
    - Remove confirm: `Remove the interview with {organization}?`
    - Errors: "Pick a date and time." and "Could not save that interview."
  - `export function OfferForm(...)`, with the same props shape and `editing: { offerId: string } | null`:
    - Titled "New offer decision" or "Edit offer decision".
    - Fields: "Application" (as above), "Summary" (required) and "Decide by" (`type="date"`), with the note "An offer without a decide-by date won't appear on the schedule."
    - Remove confirm: `Remove the offer decision from {organization}?`
    - Errors: "Write a short summary of the offer." and "Could not save that offer."
  - `ScheduleCard`, when `canAddApplicationItems` is true:
    - "＋ Add" (`aria-expanded`) opens a list of buttons, "Interview", "Offer decision" and "Task", in the style of Home's "Add role" list.
    - Interview and offer rows always open their forms for editing, whatever the flag.
  - `CareerWorkspace` Opportunities:
    - Each application block lists its interviews and offers as buttons (`{kind label} · {date}` and `Offer decision · {date or "no date"}`), each opening its form.
    - Two more buttons: "Add interview" and "Add offer", with the application preset.
    - Each plan lists its tasks as buttons (`{title} · {due date or "no date"}`), plus "Add task" with the plan preset.
    - After any save or removal, the page's `load()` runs.

- [ ] **Step 1: Write the failing tests.**
  - In `web/src/ScheduleForms.test.tsx` (seed an opportunity "Clinical Nurse Manager" at "Jefferson Health" with `POST /api/opportunities`, then an application with `POST /api/opportunities/:id/applications`; render the card with `canAddApplicationItems` true):
    - `offers three kinds to add`: "Add to schedule" shows the buttons "Interview", "Offer decision" and "Task".
    - `adds an interview`: Interview → the application "Clinical Nurse Manager · Jefferson Health", kind Panel, date and time `2026-12-15T10:00`, Save. Coming up shows "Interview · Jefferson Health" with "10:00".
    - `adds an offer decision`: summary "Charge Nurse, nights", decide by `2026-12-17` → "Offer decision · Jefferson Health" under "Thu 17".
    - `keeps an unknown kind as Other`: an interview stored via `send` with kind "Coffee chat" opens with Kind "Other" and Kind name "Coffee chat".
    - `points to Opportunities without an application`: with no applications, Interview shows "Start an application on Opportunities first", and "Open Opportunities" calls the handler.
    - `changes and removes stored interviews while adding is off`: with `canAddApplicationItems` false and an interview stored via `send`, "Add to schedule" opens "New task" directly. Clicking the interview row opens "Edit interview"; Remove and confirm removes it.
  - In `web/src/ScheduleOpportunities.test.tsx`, render `<CareerWorkspace page="opportunities" />` with the real app:
    - `lists an application's interviews and opens the same form`: with an interview stored, its button opens "Edit interview" with the stored date.
    - `adds a task to a plan from Opportunities`: on plan "Job search plan", "Add task" opens "New task" with the plan fixed, and saving lists the task under the plan.
- [ ] **Step 2: Run them to see them fail.** `pnpm vitest run web/src/ScheduleForms.test.tsx web/src/ScheduleOpportunities.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the two forms, the menu, and the Opportunities lists.** Keep the Opportunities page's existing controls and layout. Add the lists inside the application block and under each plan.
- [ ] **Step 4: Run them to see them pass.** The same command, plus `pnpm vitest run web/src/ScheduleCard.test.tsx web/src/HomeNav.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit**: "Interviews and offer decisions have their forms on the Schedule card and on Opportunities, ready for when Opportunities returns."

### Finish

- [ ] `pnpm typecheck`. Expected: no errors.
- [ ] `pnpm vitest run` (the whole suite; run it in the background, it takes minutes). Expected: all pass. A file that times out under load is re-run alone before counting as failing.
