# Work Shifts on the Home Schedule Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The occupant adds the shifts they work, by date, and sees them on Home's Schedule card beside their job-search items. Each shift can be changed or removed from the card.

**Architecture:**
- **Core:** a new module `core/role-shifts.ts` reads and checks a shift.
- **Server:** `server/role-shifts.ts` stores shifts in a new `role_shifts` table and serves them with the roles and named shifts the form needs.
- **Schedule:** `core/home-schedule.ts` turns shifts into schedule items.
- **Web:** the card loads `/api/shifts` beside `/api/career-management`. A new `ShiftForm` in `web/src/ScheduleForms.tsx` adds, changes and removes shifts, using the shared `FormDialog` and save guard.

**Tech Stack:** TypeScript, Hono, node:sqlite, React, `@astryxdesign/core`, vitest with jsdom (no jest-dom matchers), pnpm.

**Spec:** `docs/superpowers/specs/2026-12-14-home-shifts-design.md`, which builds on `docs/superpowers/specs/2026-12-14-home-schedule-design.md`, already built on this branch.

## Global Constraints

- **Layering:** logic lives in `core/`, storage in `server/`, routes in `server/app.ts`, and screens in `web/src/`.
- **One form:** the fields used to add a shift are the fields used to change it. "Repeat weekly until" is shown only when adding, and it is never stored.
- **Times:** `HH:MM`, 24-hour, wall-clock local time, with no zone. An end earlier than the start runs overnight. A start equal to the end is refused.
- **Repeats:** at most 364 days after the first shift. Days are counted with calendar arithmetic (`new Date(y, m, d + 7)`), never by adding milliseconds.
- **Error codes and copy:**
  - `shift-day-invalid` → "Choose a date."
  - `shift-time-invalid` → "Choose a start and an end time that differ."
  - `shift-repeat-invalid` → "Repeat up to a year after the first shift."
  - `role-not-current` → 404.
  - An unknown shift or role → `not-found` 404.
- **Colours:**
  - shift **#9a7412**
  - interview #2d5e91
  - offer #b4532a
  - task #6f7f5c
- **Empty copy:**
  - "Nothing scheduled. Add a shift or a task with a due date." when `canAddApplicationItems` is false.
  - "Nothing scheduled. Add a shift, an interview, an offer decision or a task." when it is true.
- **Add menu order:** Shift, Interview, Offer decision, Task. Interview and Offer decision appear only when `canAddApplicationItems` is true.
- **Shift form copy:**
  - Titles: "New shift" and "Change shift".
  - Shift choices: "Custom times", and named shifts as "Night · 19:00–07:00".
  - Hints: "Ends the next day" and "Adds N shifts". The latter reads "Adds 1 shift" for N = 1.
  - No current role: "Shifts belong to a role you're in now. Mark a role as current to add shifts."
- **Remove copy:**
  - A single shift: "Remove this shift?"
  - A shift in a series: "Remove the Night shift on Tue 15 Dec?", or "the shift" when it has no name. The buttons are "Just this shift" and "This and the later ones".
- **Row text:** `start–end · title · detail`, e.g. "19:00–07:00 · Night · Penn Medicine". The title is "Shift" when the shift has no name.
- **Privacy:** shifts never enter work-setup details, publications, projections or snapshots.
- **Identity:** commit with `git -c user.name="Sory Kaba" -c user.email="131464999+SoryAK@users.noreply.github.com" commit`. Messages are plain sentences ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Commit files by path, and never commit `.superpowers/`.

## Review Focus

1. **A repeat across the end of daylight saving** (US, 2026-11-01) or across a year end: every shift lands on the same weekday, and none is skipped or doubled. → Task 1 test.
2. **Removing "This and the later ones" from the middle of a series:** earlier shifts stay, and shifts of other series and single shifts stay. → Task 2 test.
3. **A shift moved to another role** leaves its series. A later "This and the later ones" on its old series doesn't remove it. → Task 2 test.
4. **An overnight shift** (19:00–07:00) on the last day of a month shows only on its start day, and reads "19:00–07:00". → Task 3 test.
5. **Changing a shift whose named shift has since been renamed or removed** from the role opens on "Custom times" with the stored name kept, and saves without losing it. → Task 5 test.

---

### Task 1: Reading a shift (core)

**Files:**
- Create: `core/role-shifts.ts`
- Modify: `core/index.ts` (export the module's names)
- Test: `core/role-shifts.test.ts`

**Interfaces:**
- Produces:
  - `type ShiftError = "shift-day-invalid" | "shift-time-invalid" | "shift-repeat-invalid"`
  - `type PreparedShift = { day: string; start: string; end: string; name: string; note: string }`
  - `prepareShift(input: unknown): { ok: true; value: PreparedShift } | { ok: false; error: ShiftError }`. It reads `day`, `start`, `end`, `name` and `note` from the input record. Name and note are trimmed, whitespace in the name is collapsed, and they are cut to 200 and 2000 characters.
  - `prepareRepeat(day: string, until: unknown): { ok: true; days: string[] } | { ok: false; error: "shift-repeat-invalid" }`. An empty or missing `until` gives `[day]`.
  - `weeklyDays(day: string, until: string): string[]`
  - `shiftTimes(start: string, end: string): string` returns `"19:00–07:00"`, with an en dash.
  - `isOvernight(start: string, end: string): boolean`

- [ ] **Step 1: Write the failing tests** in `core/role-shifts.test.ts`:

```ts
it("reads a shift", () => {
  expect(prepareShift({ day: "2026-12-15", start: "19:00", end: "07:00", name: "  Night  shift ", note: " Ward 4 " }))
    .toEqual({ ok: true, value: { day: "2026-12-15", start: "19:00", end: "07:00", name: "Night shift", note: "Ward 4" } });
});
it("refuses a day that isn't on the calendar", () => {
  for (const day of ["", "2026-02-30", "2026-13-01", "15/12/2026", null])
    expect(prepareShift({ day, start: "07:00", end: "19:00" })).toEqual({ ok: false, error: "shift-day-invalid" });
});
it("refuses bad or equal times", () => {
  for (const [start, end] of [["7:00", "19:00"], ["24:00", "07:00"], ["07:00", "07:00"], ["", "19:00"]])
    expect(prepareShift({ day: "2026-12-15", start, end })).toEqual({ ok: false, error: "shift-time-invalid" });
});
it("repeats weekly through the until day", () => {
  expect(weeklyDays("2026-12-15", "2026-12-29")).toEqual(["2026-12-15", "2026-12-22", "2026-12-29"]);
  expect(weeklyDays("2026-12-15", "2026-12-28")).toEqual(["2026-12-15", "2026-12-22"]);
});
it("keeps the weekday across a daylight-saving change and a year end", () => {
  expect(weeklyDays("2026-10-25", "2026-11-08")).toEqual(["2026-10-25", "2026-11-01", "2026-11-08"]);
  expect(weeklyDays("2026-12-29", "2027-01-12")).toEqual(["2026-12-29", "2027-01-05", "2027-01-12"]);
});
it("repeats up to a year", () => {
  expect(prepareRepeat("2026-12-15", "")).toEqual({ ok: true, days: ["2026-12-15"] });
  expect(prepareRepeat("2026-12-15", "2027-12-14")).toMatchObject({ ok: true });
  expect(prepareRepeat("2026-12-15", "2027-12-15")).toEqual({ ok: false, error: "shift-repeat-invalid" });
  expect(prepareRepeat("2026-12-15", "2026-12-14")).toEqual({ ok: false, error: "shift-repeat-invalid" });
  expect(prepareRepeat("2026-12-15", "2026-02-30")).toEqual({ ok: false, error: "shift-repeat-invalid" });
});
it("writes times and knows an overnight shift", () => {
  expect(shiftTimes("19:00", "07:00")).toBe("19:00–07:00");
  expect(isOvernight("19:00", "07:00")).toBe(true);
  expect(isOvernight("07:00", "19:00")).toBe(false);
});
```

Pin the zone for the daylight-saving test at the top of the file with `process.env.TZ = "America/New_York";`, and assert `new Date(2026, 10, 1).getTimezoneOffset()` is 240 or 300 so it can be seen to take effect. This is the same way `core/home-schedule.test.ts` does it.

- [ ] **Step 2: Run** `pnpm vitest run core/role-shifts.test.ts`. Expected: it fails because the module doesn't exist.
- [ ] **Step 3: Implement** `core/role-shifts.ts` with the signatures above. Reuse the calendar check approach of `validDay` in `core/home-schedule.ts`, and use the time pattern `/^([01]\d|2[0-3]):[0-5]\d$/`. The 364-day limit means the until day must be a real date, on or after `day`, and no later than `day + 364` calendar days, computed with `new Date(y, m - 1, d + 364)`.
- [ ] **Step 4: Run** `pnpm vitest run core/role-shifts.test.ts`. Expected: all pass.
- [ ] **Step 5: Commit** `core/role-shifts.ts`, `core/role-shifts.test.ts` and `core/index.ts`.

### Task 2: Storing shifts and their routes (server)

**Files:**
- Modify: `server/db.ts`. Add the `role_shifts` table after `role_contacts`, and an index `role_shifts_by_day ON role_shifts(occupant_id, day)`.
- Create: `server/role-shifts.ts`
- Modify: `server/app.ts` (the routes)
- Modify: `server/work-map.ts`. In the remove-role transaction, add `DELETE FROM role_shifts WHERE role_id = ? AND occupant_id = ?`.
- Modify: `server/portability.ts`. Add `"role_shifts"` to `directTables` and to `restoreOrder`, after `"work_history"` in each.
- Test: `server/role-shifts.test.ts`

**Interfaces:**
- Consumes: `prepareShift`, `prepareRepeat` and `PreparedShift` from Task 1. Also `normalizeWorkMapDetails` from `core/work-map.ts`, to read a role's named shifts from `work_history_details.details_json`.
- Produces:
  - **The table:** `role_shifts(id TEXT PRIMARY KEY, occupant_id TEXT NOT NULL REFERENCES occupants(id), role_id TEXT NOT NULL, day TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', series_id TEXT, created_at TEXT NOT NULL)`.
  - **`GET /api/shifts`** returns `{ shifts: ShiftRow[]; roles: ShiftRole[] }`.
    - `ShiftRow` is `{ id, role_id, day, start, end, name, note, series_id: string | null, role_title, organization, role_current: boolean, series_size: number }`. Rows are ordered by day, then start, then id. `series_size` is 1 when `series_id` is null.
    - `ShiftRole` is `{ id, title, organization, current: boolean, namedShifts: Array<{ id; name; start; end }> }`. It covers every current role, plus every role with a stored shift, ordered by title.
  - **`POST /api/roles/:id/shifts`** takes `{ day, start, end, name, note, repeatUntil? }` and returns 201 `{ shifts: ShiftRow[] }`.
  - **`PUT /api/shifts/:id`** takes `{ roleId, day, start, end, name, note }` and returns `{ shift: ShiftRow }`.
  - **`DELETE /api/shifts/:id?scope=one|following`** returns `{ ok: true, removed: number }`.
  - **Errors:** the existing `careerError` shape, `{ error: code }`. Add `"role-not-current"` to its `notFound` set so it returns 404. Throw `CareerManagementStoreError` from `server/role-shifts.ts`.

- [ ] **Step 1: Write the failing tests** in `server/role-shifts.test.ts`. Seed the data the way `server/role-work-setup.test.ts` does: a current job role "Nurse" at "Penn Medicine", with `PUT /api/work-map/roles/:id/work-setup` setting `shifts: [{ name: "Night", start: "19:00", end: "07:00" }]`. Cover these cases:
  - **"adds a shift and lists it with its role":**
    - POST `{ day: "2026-12-15", start: "19:00", end: "07:00", name: "Night", note: "" }` gives 201 with one shift whose `series_id` is null.
    - GET gives that shift with `role_title` "Nurse", `organization` "Penn Medicine", `role_current` true and `series_size` 1.
    - `roles[0].namedShifts` is `[{ id: <any>, name: "Night", start: "19:00", end: "07:00" }]`.
  - **"repeats weekly into one series":** POST with `repeatUntil: "2026-12-29"` makes 3 shifts on 12-15, 12-22 and 12-29, sharing one `series_id`, each with `series_size` 3.
  - **"changes one shift of a series":** PUT on the 12-22 shift with `start: "18:00"` changes only that one. It keeps its `series_id`, and the other two still start at 19:00.
  - **"moving a shift to another role takes it out of its series":**
    - Add a second current role. PUT the 12-22 shift with that `roleId`: its `series_id` becomes null, and the other two now have `series_size` 2.
    - Then DELETE the 12-15 shift with `?scope=following`: it removes 2 (12-15 and 12-29), and the moved shift remains.
  - **"removes this and the later ones from the middle":**
    - Make a 3-shift series, plus a single shift on 12-22.
    - DELETE the series' 12-22 shift with `?scope=following`: it gives `removed: 2`. The 12-15 series shift and the single shift remain.
    - On a single shift, `following` removes just it.
  - **"refuses what can't be a shift":**
    - Equal times give 400 `shift-time-invalid`.
    - `repeatUntil` more than a year after the day gives 400 `shift-repeat-invalid`.
    - Unknown role ids give 404 `not-found`.
    - A role not marked current (created without `isCurrent`) gives 404 `role-not-current`.
    - An unknown shift id on PUT or DELETE gives 404 `not-found`.
  - **"removing a role removes its shifts":** `DELETE /api/work-map/roles/:id`, then GET, and the shift list is empty.
  - **"a backup keeps shifts":** follow an existing round-trip test in `server/portability*.test.ts`. Export, restore into a new database, and `GET /api/shifts` returns the same shift.
  - **"shifts stay private":** after adding a shift, `JSON.stringify` of the role's details (from `GET /api/work-map`) doesn't contain "Night shift note". Give the shift that note so the check means something.
- [ ] **Step 2: Run** `pnpm vitest run server/role-shifts.test.ts`. Expected: it fails with 404s, because the routes don't exist.
- [ ] **Step 3: Implement.**
  - Write the table, and `listShifts`, `addShifts`, `changeShift` and `removeShift` in `server/role-shifts.ts`, following the shape of `server/career-management.ts`.
  - Create a series in one transaction.
  - The PUT merges the stored row with the body, as `updateTask` does, then runs `prepareShift`. Its role must be one of the occupant's roles, but not necessarily current.
  - Add the routes in `server/app.ts` next to the task routes.
- [ ] **Step 4: Run** `pnpm vitest run server/role-shifts.test.ts server/role-work-setup.test.ts`, then the portability test file you followed. Expected: all pass.
- [ ] **Step 5: Commit.**

### Task 3: Shifts on the schedule (core)

**Files:**
- Modify: `core/home-schedule.ts`
- Test: `core/home-schedule.test.ts`

**Interfaces:**
- Consumes: `shiftTimes` from Task 1. The `GET /api/shifts` shapes from Task 2.
- Produces:
  - `ScheduleKind` gains `"shift"`.
  - `ScheduleFeed` gains an optional `shifts?: Array<{ id; role_id; day; start; end; name; note; series_id: string | null; role_title; organization; role_current: boolean; series_size: number }>`. It is optional so existing callers and tests stay valid.
  - `ScheduleItem` gains `until: string | null`: the shift's end time, null for other kinds.
  - `KIND_ORDER` is `["shift", "interview", "offer", "task"]`.
  - **A shift item:**
    - It is made only when `role_current` is true and `day` is a real date.
    - `kind: "shift"`, `id`, `parentId: role_id`, `day`.
    - `time: start`, `until: end`.
    - `title`: `name.trim()` or `"Shift"`.
    - `detail`: `organization.trim()` or `role_title`.
    - `done: false`, `open: false`.
  - `comingUp` never puts a shift in overdue, and lists every shift from today on.

- [ ] **Step 1: Write the failing tests** in `core/home-schedule.test.ts`:
  - **"turns current roles' shifts into items":** a feed with two shifts. One on a current role, named "Night", 19:00–07:00, organization "Penn Medicine". One on a role that isn't current. The result is one item: `{ kind: "shift", title: "Night", detail: "Penn Medicine", time: "19:00", until: "07:00", done: false, open: false }`.
  - **"names an unnamed shift and falls back to the role title":** name `""` and organization `""` give title "Shift" and detail "Nurse".
  - **"puts an overnight shift only on its start day":** a 19:00–07:00 shift on 2026-12-31. `itemsOn(items, "2026-12-31")` has it, and `itemsOn(items, "2027-01-01")` is empty.
  - **"never counts a shift as overdue":** with today 2026-12-14, a shift on 12-10 is in neither `overdue` nor `days`. A shift on 12-14 is in `days[0]`.
  - **"orders a day: untimed first, then by time":** on one day, a task, a 10:00 interview and a 07:00 shift come out in the order task, shift, interview.
  - **"marks shift days on the grid first":** a `monthGrid` cell with a shift and a task has `kinds` `["shift", "task"]`.
- [ ] **Step 2: Run** `pnpm vitest run core/home-schedule.test.ts`. Expected: the new tests fail, and the existing ones pass.
- [ ] **Step 3: Implement** the shape changes and the shift loop in `scheduleItems`. Set `until: null` on the other kinds.
- [ ] **Step 4: Run** `pnpm vitest run core/home-schedule.test.ts` and `pnpm typecheck`. Expected: all pass, and typecheck is clean. Fix any web compile errors from the new `until` field with `until: null` only.
- [ ] **Step 5: Commit.**

### Task 4: The card shows shifts and offers "Shift" in its menu

**Files:**
- Modify: `web/src/ScheduleCard.tsx`, `web/src/schedule-card.css`
- Test: `web/src/ScheduleCard.test.tsx`

**Interfaces:**
- Consumes: Task 3's item shape, and Task 2's `GET /api/shifts`.
- Produces:
  - **The card's feed state:** a `ScheduleFeed` with `shifts` filled in, plus `roles: ShiftRole[]` held in state for Task 5. Export `type ShiftRole` from `web/src/ScheduleForms.tsx` in this task.
  - **Its form state:** `form` gains `{ kind: "shift"; id: string | null }`.
  - **A placeholder:** a `ShiftForm` stub that renders nothing, wired with props `{ feed, roles, editing: { shiftId } | null, isOpen, onClose, onSaved }`. Task 5 fills it in.

- [ ] **Step 1: Write the failing tests** in `web/src/ScheduleCard.test.tsx`. Seed shifts through `send()` the way the server test does: a current role with a named shift.
  - **"shows a shift with its times":** a row reads "19:00–07:00", "Night" and "Penn Medicine". The day button for 12-15 reads "Tuesday, December 15, 1 item".
  - **"marks shifts in gold":** the row's mark has the class `is-shift`.
  - **"the Add menu lists Shift first":**
    - With `canAddApplicationItems` false, "＋ Add" opens a menu whose items are exactly ["Shift", "Task"].
    - With it true, they are ["Shift", "Interview", "Offer decision", "Task"].
    - Choosing Task still opens the task form (title "New task").
  - **"says how to add when nothing is scheduled":** the empty text for each flag value, copied exactly from Global Constraints.
  - **"one failed load fails the card":** `server.failWhen((m, p) => p.startsWith("/api/shifts"))` shows "Could not load your schedule."
  - Update the existing tests that clicked "＋ Add" to get the task form directly. They now pick "Task" from the menu.
- [ ] **Step 2: Run** `pnpm vitest run web/src/ScheduleCard.test.tsx`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - **Loading:** `reload()` fetches both URLs with `Promise.all` inside its existing latest-request guard.
  - **Menu:** it is always shown, in the Global Constraints order. Keep the Escape and outside-click behaviour.
  - **Rows:** a shift row's time column shows `shiftTimes(time, until)`. Its accessible name ends with that range instead of the time. Clicking it sets `form` to `{ kind: "shift", id }`.
  - **CSS:** `.sched-dot.is-shift` and `.sched-mark.is-shift` use #9a7412.
  - **Kind label:** "Shift".
- [ ] **Step 4: Run** `pnpm vitest run web/src/ScheduleCard.test.tsx web/src/ScheduleForms.test.tsx web/src/HomeWorkspace.test.tsx` and `pnpm typecheck`. Expected: all pass.
- [ ] **Step 5: Commit.**

### Task 5: The shift form

**Files:**
- Modify: `web/src/ScheduleForms.tsx` (replace the stub with `ShiftForm`)
- Test: `web/src/ScheduleShifts.test.tsx` (new)

**Interfaces:**
- Consumes:
  - The shared `FormDialog`, `useSaveGuard`, `attempt`, `send`, `FormError` and `RemoveConfirm` in `ScheduleForms.tsx`.
  - `weeklyDays`, `prepareRepeat` and `isOvernight` from Task 1.
  - Task 4's props and `ShiftRole`.
- Produces: `export function ShiftForm(props: { feed: ScheduleFeed; roles: ShiftRole[]; editing: { shiftId: string } | null; isOpen: boolean; onClose: () => void; onSaved: () => void })`.

- [ ] **Step 1: Write the failing tests** in `web/src/ScheduleShifts.test.tsx`. Render `ScheduleCard` with `TODAY` 2026-12-14 against the real app, and seed a current role "Nurse · Penn Medicine" with named shifts Night 19:00–07:00 and Day 07:00–19:00.
  - **"adds a shift from a named shift":**
    - Open Add → Shift. Role is preset to the only current role.
    - Pick "Night · 19:00–07:00": Start reads 19:00, End reads 07:00, and "Ends the next day" shows.
    - Set Date 2026-12-15 and Save. The dialog closes, and the row "19:00–07:00 · Night" shows on the card.
  - **"repeats weekly":** set "Repeat weekly until" to 2026-12-29, and "Adds 3 shifts" shows. Save, and three rows show (use "Show all" when needed).
  - **"custom times ask for a name":** choosing "Custom times" shows the Name field, and saving with name "On call", 08:00–12:00 shows "08:00–12:00 · On call".
  - **"refuses equal times":** 07:00–07:00 shows "Choose a start and an end time that differ.", and no shift is stored.
  - **"changes a shift with the fields it was added with":**
    - Click the row: the title is "Change shift", and the fields hold the stored values.
    - There is no "Repeat weekly until".
    - Change End to 08:00 and Save, and the row reads "19:00–08:00".
  - **"opens on Custom times when the named shift has changed":**
    - Add a Night shift, then rename the role's named shift to "Nights" through the work-setup route.
    - Open the shift: Shift reads "Custom times", and Name holds "Night".
    - Save, and the name is still "Night".
  - **"removes one shift or the later ones":**
    - On a 3-shift series, open the middle shift and press Remove. The question reads "Remove the Night shift on Tue 22 Dec?".
    - "Just this shift" leaves 2.
    - On a new 3-shift series, "This and the later ones" on the first leaves none of that series.
    - A single shift asks "Remove this shift?".
  - **"no current role":** with no current role, Add → Shift shows the no-current-role sentence and a Close button, and no Save.
  - **"saves once":** pressing Save twice quickly stores one shift. This guard behaviour is already tested for the task form, so mirror that test.
- [ ] **Step 2: Run** `pnpm vitest run web/src/ScheduleShifts.test.tsx`. Expected: it fails, because the stub renders nothing.
- [ ] **Step 3: Implement `ShiftForm`.**
  - **Fields:** in the spec's order, labelled Role, Shift, Name (Custom times only), Date, Start, End, Note, and Repeat weekly until (adding only).
  - **Role:** its options are current roles, plus the edited shift's role. The label is "Title · Organization", or just the title when there is no organization.
  - **Shift:** picking a named shift fills Start, End and Name. When editing, open on the named shift whose name, start and end all match; otherwise open on "Custom times".
  - **Hints:** "Ends the next day" uses `isOvernight`. "Adds N shifts" uses `prepareRepeat`, shown only while it is ok and N > 1.
  - **Requests:** POST to `/api/roles/:roleId/shifts` and PUT to `/api/shifts/:id`. Show the error copy from Global Constraints.
  - **Remove:** a shift with `series_size` > 1 gets the two-button question. Format its date as "Tue 22 Dec" from the shift's day, with local `Date` getters and no time zone conversion. Others get `RemoveConfirm` with "Remove this shift?". After a removal, run `onSaved`.
- [ ] **Step 4: Run** `pnpm vitest run web/src/ScheduleShifts.test.tsx web/src/ScheduleCard.test.tsx web/src/ScheduleForms.test.tsx` and `pnpm typecheck`. Expected: all pass.
- [ ] **Step 5: Commit.**

## Finish

- [ ] Run `pnpm typecheck`. Expected: exit 0.
- [ ] Run the full `pnpm vitest run` in the background. Expected: every file passes. Re-run a file that timed out on its own before calling it a failure.
