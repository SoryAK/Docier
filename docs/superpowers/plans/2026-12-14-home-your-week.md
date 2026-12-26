# Home improvements, batch 2: your week — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Schedule card answers "what's my week like?". It shows a Next line for the coming shift, a Week view beside Month, and amber notes when rest between shifts is under a minimum the occupant sets in Settings → Home.

**Architecture:**
- All shift timing lives in a new `core/shift-week.ts`, in wall-clock minutes (the same way `shiftClashes` in `core/home-schedule.ts` works).
- The rest minimum is a new per-occupant `home_settings` table. It has its own validation in `core/home-settings.ts`, a server module and route like the map settings, and it is carried in export and restore.
- The web side only renders:
  - `ScheduleCard` gets the Next line, the Week/Month switch, the week rows and the rest notes.
  - `ShiftForm` moves to its own file and gains the rest warning.
  - Settings gains a Home panel.

**Tech Stack:** TypeScript; `core/` (no framework); `server/` (Hono + node:sqlite); `web/` (Vite + React); vitest + jsdom; pnpm.

**Spec:** `docs/superpowers/specs/2026-12-14-home-improvements-design.md`, the "Batch 2: your week" section and "Calls made after the builder check".

Branch `feat/home-week`, stacked on `feat/home-improvements` (#247).

## Global Constraints

- **Timing:**
  - All timing runs in wall-clock minutes, so overnight shifts and DST behave the same as `shiftClashes`.
  - Zone-dependent core tests go in `*.zoned.test.ts`, which runs with TZ America/New_York.
  - The Next line, week-view overlaps and rest gaps count **shifts only**, never tasks. Shifts from every current role form one chain.
  - `scheduleItems` already gives only current-role shifts.
- **Colours:** shift gold `#9a7412`; rust clash colour `#b4532a`, as today; amber rest colour `#b7791f`.
- **Next line copy:**
  - `Next: Night, tomorrow 19:00–07:00 · Penn Medicine · in 28 h`
  - `Now: Night until 07:00 · Penn Medicine`
  - Day words: "today", "tomorrow", the full weekday name within the week, then a short date ("Mon 21 Dec").
  - "in": minutes under an hour, hours under 48 h, days after that.
  - Only shifts starting within 7 days. Hidden when nothing qualifies. Clicking it opens that shift.
- **Week view:**
  - A **Week / Month** control, kept in localStorage `docier:schedule-view`. Month is today's calendar, unchanged, and stays the default.
  - Week runs Sunday to Saturday, as rows with a 0–24 h track.
  - ‹ › move a week at a time. The header reads "13 – 19 Dec", and today's row is bold.
  - An overnight shift has a continuation bar on the next day labelled "→ 07:00". A clashing bar uses the rust colour.
  - Tasks and other dated items are a dot at the end of the track, with the title as their accessible name. Bars and dots open their item.
  - The Coming up list and filter chips still show under it.
- **Rest notes:**
  - Copy: "8 h rest after Night" or "7 h 30 m rest after Night", rounded down to the half hour.
  - Overlapping shifts are clashes, not rest gaps.
  - The notes show in the Coming up list, in the week view, and in the shift form: "Only 8 h rest after Night on Tue 15 Dec, ends 07:00".
- **Rest minimum setting:**
  - Settings → Career → **Home** reads "Warn when rest between shifts is under [10] hours".
  - Whole hours from 0 to 24. The default is 10, and 0 turns warnings off.
  - Table `home_settings`: `occupant_id` PK, `rest_minimum_hours INTEGER NOT NULL DEFAULT 10`, `updated_at`. It goes into export and restore.
  - The minimum loads with the schedule feed. Until it arrives, no rest notes show.
- **Project rules:**
  - Logic lives in `core/`. Web tests use the real app (`useRealApp`, `send`, `stubBrowser`), and SegmentedControl radios are clicked with `fireEvent.click`.
  - docs/audit.md applies to every changed screen: empty, full, and lots of data.
- **Commits:**
  - Plain sentences, committed by path, with `git -c user.name="Sory Kaba" -c user.email="131464999+SoryAK@users.noreply.github.com" commit -m "<sentence>" -m "Co-Authored-By: <model> <noreply@anthropic.com>" -- <paths>`.
  - Never commit `.superpowers/`. Don't name other products.

## Review Focus

1. **An overnight shift still running:**
   - Started yesterday 19:00, now is 03:00 → the Next line reads "Now: Night until 07:00 · …".
   - The week view shows its "→ 07:00" continuation on today's row.
   - A Saturday-night shift continues onto Sunday when you step to the next week. (Tasks 1 and 2)
2. **A short shift inside a long one:**
   - It's a clash, not a rest gap.
   - The next shift's rest is measured from the latest end so far, not from the short shift. (Task 3)
3. **Minimum 0, or a bad entry:**
   - 0 shows no notes anywhere.
   - Settings refuses 25, 1.5, -1 and an empty box with a message, and keeps the stored value. (Tasks 4 and 5)
4. **DST weekend (1 Nov 2026 in New York):** the "in" count, rest gaps and bar positions use wall-clock time. (Tasks 1 and 3)
5. **Filtered weeks:**
   - With the Tasks filter the week shows dots only. With Shifts it shows bars only.
   - A day with nothing has a row named "…: nothing scheduled". (Task 7)

---

### Task 1: Next shift in core

**Files:**
- Modify: `core/home-schedule.ts` (export a span helper; `shiftClashes` uses it)
- Create: `core/shift-week.ts`
- Test: `core/shift-week.zoned.test.ts`

**Interfaces:**
- Produces, in `core/home-schedule.ts`:
  - `export function shiftSpan(item: ScheduleItem): { start: number; end: number } | null`. Wall-clock minutes since the epoch, taking the item's day as a UTC date plus its clock time. An end at or before the start runs into the next day. It returns null for anything but a shift with `time` and `until`.
  - `export function wallMinutes(date: Date): number`, which is `Date.UTC(y, m, d, h, min) / 60000` from the local fields.
- Produces, in `core/shift-week.ts`:
  - `export type NextShift = { item: ScheduleItem; now: boolean; text: string }`
  - `export function nextShift(items: ScheduleItem[], now: Date): NextShift | null`
  - Ruling: it takes `items`, not the feed (the spec wrote `nextShift(feed, now)`). Items already hold only current-role shifts and carry the organization in `detail`.

- [ ] **Step 1: Write the failing tests** in `core/shift-week.zoned.test.ts`. Build items with a small helper (`shift(id, day, time, until, title = "Night", detail = "Penn Medicine")`).
  - "says the next shift with tomorrow and hours": now `new Date(2026, 11, 14, 15, 0)`, shift `2026-12-15` 19:00–07:00. The text is `Next: Night, tomorrow 19:00–07:00 · Penn Medicine · in 28 h` and `now` is false.
  - "uses today, a weekday name, then a short date", all from now `2026-12-14 06:00`:
    - a shift at `2026-12-14 06:30` reads `today` and `in 30 m`;
    - a shift at `2026-12-14 07:00` reads `in 1 h`;
    - a shift on `2026-12-17` reads `Thursday`;
    - a shift on `2026-12-21` at 06:00, 7 days ahead, reads `Mon 21 Dec` and `in 7 d`.
  - "counts days after 48 hours": a shift 3 days and 2 hours ahead reads `in 3 d`.
  - "says Now during a shift, overnight too": shift `2026-12-13` 19:00–07:00 with now `2026-12-14 03:00` gives `Now: Night until 07:00 · Penn Medicine`, `now: true`.
  - "leaves out shifts past 7 days and tasks, and returns null with nothing": a shift 7 days and 1 minute ahead gives null, and a task item on tomorrow gives null.
  - "picks the earliest start when two run at once".
  - "counts across the DST change in wall-clock time": now `new Date(2026, 9, 31, 20, 0)`, shift `2026-11-01` 19:00–07:00, gives `in 23 h`.
- [ ] **Step 2: Run** `pnpm vitest run core/shift-week.zoned.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `shiftSpan`, `wallMinutes` and `nextShift`, and make `shiftClashes` use `shiftSpan` with its behaviour unchanged.
  - Running: `start <= now < end`. Next: `0 < start - now <= 7 * 1440`.
  - The day word is the calendar-day difference between `localDay(now)` and `item.day`:
    - 0 "today", 1 "tomorrow";
    - 2–6 the full weekday name;
    - 7 `Ddd D Mon`, e.g. "Mon 21 Dec".
  - "in" with d = minutes: `d < 60` → `${d} m`; `d < 2880` → `${floor(d/60)} h`; else `${floor(d/1440)} d`.
- [ ] **Step 4: Run** `pnpm vitest run core/shift-week.zoned.test.ts core/home-schedule.zoned.test.ts`. Expected: PASS, with the existing clash tests unchanged.
- [ ] **Step 5: Commit** `core/home-schedule.ts core/shift-week.ts core/shift-week.zoned.test.ts`: "Core finds the next shift and words it for the Schedule card."

### Task 2: Week rows in core

**Files:**
- Modify: `core/shift-week.ts`
- Test: `core/shift-week.zoned.test.ts`

**Interfaces:**
- Consumes: `shiftSpan`, `shiftClashes`, `localDay` from `core/home-schedule.ts`; `RestGap` from Task 3. Declare the type here, `export type RestGap = { after: ScheduleItem; minutes: number }`, and Task 3 fills it.
- Produces:
  - `export function weekStart(day: string): string`: the Sunday on or before `day`.
  - `export function weekTitle(start: string): string`: "13 – 19 Dec", or "27 Dec – 2 Jan" when it crosses a month. En dash with spaces.
  - `export type WeekBar = { item: ScheduleItem; from: number; to: number; continued: boolean; clash: boolean; rest: RestGap | null }`, where `from` and `to` are minutes into the day, 0–1440.
  - `export type WeekRow = { day: string; isToday: boolean; bars: WeekBar[]; dots: ScheduleItem[] }`
  - `export function weekRows(items: ScheduleItem[], start: string, today: string, rest: Map<string, RestGap>): WeekRow[]`

- [ ] **Step 1: Write the failing tests:**
  - "lays out a week from Sunday": `weekStart("2026-12-17")` is `"2026-12-13"`, and `weekTitle("2026-12-13")` is `"13 – 19 Dec"`. `weekTitle("2026-12-27")` is `"27 Dec – 2 Jan"`.
  - "places a day shift": 07:00–19:00 on Tue gives one bar `{from: 420, to: 1140, continued: false}` on that row.
  - "splits an overnight shift": 19:00–07:00 on Tue gives a bar `{1140, 1440}` on Tue and a `continued: true` bar `{0, 420}` on Wed.
  - "carries a shift from the Saturday before onto Sunday": a shift on `2026-12-12` 19:00–07:00, with week start `2026-12-13`, gives a continued bar on the Sunday row.
  - "ends at midnight without a continuation": 16:00–00:00 gives one bar `{960, 1440}` and nothing on the next day.
  - "marks clashing bars and puts other items as dots": two overlapping shifts both get `clash: true`. A task on Wed is in `dots`, not `bars`. `isToday` is set on the row equal to `today`.
  - "carries a rest gap onto the later shift's first bar only": with `rest` holding `id → gap`, the start-day bar has `rest === gap` and the continuation has `rest: null`.
  - Bars within a row are ordered by `from`.
- [ ] **Step 2: Run** `pnpm vitest run core/shift-week.zoned.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the functions. Build a row's bars from shifts that start that day and from the continuations of shifts that started the day before (`shiftSpan` end past that day's midnight). Dots are the non-shift items with `item.day === row.day`, in item order.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit**: "Core lays out a week of shifts, overnight ones carried into the next day."

### Task 3: Rest gaps in core

**Files:**
- Modify: `core/shift-week.ts`
- Test: `core/shift-week.zoned.test.ts`

**Interfaces:**
- Produces:
  - `export function restGaps(items: ScheduleItem[], minimumHours: number): Map<string, RestGap>`, keyed by the later shift's id.
  - `export function restGapFor(items: ScheduleItem[], shift: { days: string[]; start: string; end: string }, minimumHours: number, ignoreId?: string): Array<{ with: ScheduleItem; minutes: number; side: "after" | "before" }>`
  - `export function restAmount(minutes: number): string | null`: "8 h" or "7 h 30 m", rounded down to the half hour; null under 30 minutes.
  - `export function restLabel(gap: RestGap): string`: "8 h rest after Night", "7 h 30 m rest after Night", or "No rest after Night" when `restAmount` is null.

- [ ] **Step 1: Write the failing tests:**
  - "notes a short rest on the later shift": Night `2026-12-15` 19:00–07:00, then Day `2026-12-16` 15:00–23:00, minimum 10. The map has Day with `minutes: 480`, after Night, and `restLabel` gives `"8 h rest after Night"`.
  - "rounds down to the half hour": a gap of 7 h 50 m reads `"7 h 30 m rest after Night"`.
  - "says nothing at or over the minimum, or with minimum 0": a gap of exactly 600 at minimum 10 gives no entry. Minimum 0 gives an empty map.
  - "treats overlap as a clash, not rest": overlapping shifts give no entries.
  - "measures from the latest end so far": a long shift 07:00–23:00, a short one 09:00–11:00 inside it, then a next shift at 05:00 the next day. The next shift gets 360 minutes after the long one, and the short one gets no entry.
  - "shifts that meet read No rest": 07:00–19:00 and 19:00–07:00 give an entry with `minutes: 0` and `"No rest after Day"`.
  - "measures across the DST change in wall-clock time": Night `2026-10-31` 19:00–07:00 and Day `2026-11-01` 15:00–23:00 give 480.
  - `restGapFor`:
    - A new Day on `2026-12-16` 15:00–23:00 after a stored Night gives `[{ with: Night, minutes: 480, side: "after" }]`.
    - A new Night on `2026-12-15` before a stored Day at 15:00 on the 16th gives `side: "before"`.
    - With `ignoreId` set to the shift being changed, there's no entry about itself.
- [ ] **Step 2: Run** `pnpm vitest run core/shift-week.zoned.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the four functions.
  - `restGaps`: walk shift spans by start, keeping the latest end so far and its item. A span that starts before that end is a clash and is skipped. Otherwise the gap is `start - latestEnd`, recorded when `< minimumHours * 60`.
  - `restGapFor`: add the candidate days as marked items (as `clashesFor` does), run `restGaps`, then read entries:
    - on candidates whose `after` isn't a candidate → side "after";
    - on stored shifts whose `after` is a candidate → side "before", `with` = that stored shift.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit**: "Core finds short rest between shifts, by a minimum the occupant sets."

### Task 4: The rest minimum is stored, served and backed up

**Files:**
- Create: `core/home-settings.ts`, `core/home-settings.test.ts`, `server/home-settings.ts`, `server/home-settings.test.ts`
- Modify: `server/db.ts` (create `home_settings`), `server/app.ts` (routes), `server/portability.ts` (`directTables` and `restoreOrder`, right after `map_settings`)

**Interfaces:**
- Produces, in core:
  - `export type HomeSettings = { restMinimumHours: number }`
  - `export const DEFAULT_HOME_SETTINGS: HomeSettings = { restMinimumHours: 10 }`
  - `export function prepareHomeSettings(input: { restMinimumHours?: unknown }, current: HomeSettings): { ok: true; settings: HomeSettings } | { ok: false; error: "rest-minimum-invalid" }`. It accepts a number that `Number.isInteger` and is 0–24. A missing value keeps `current`.
- Produces, in the server:
  - `readHomeSettings(db, occupantId): HomeSettings`, which gives the default when there's no row.
  - `saveHomeSettings(db, occupantId, input): HomeSettings`, which throws `HomeSettingsError` with `.code`.
- Routes:
  - `GET /api/home-settings` → `{ settings }`.
  - `PUT /api/home-settings` → `{ settings }`, or 400 `{ error: "Choose whole hours from 0 to 24." }`. Shape the error the way `PUT /api/maps` does.

- [ ] **Step 1: Write the failing tests:**
  - core: "accepts whole hours 0–24": 0, 10 and 24 are ok. "refuses others": 25, -1, 1.5, "10" and null give `rest-minimum-invalid`. "keeps current when missing".
  - server, through the app as the map-settings tests do:
    - "reads 10 before anything is saved";
    - "saves 6 and reads it back";
    - "refuses 25 with the message and keeps 6";
    - "a backup carries it, and a backup without it restores as 10".
  - `pnpm vitest run server/portability-coverage.test.ts` must pass, so the new table is covered.
- [ ] **Step 2: Run** `pnpm vitest run core/home-settings.test.ts server/home-settings.test.ts server/portability-coverage.test.ts`. Expected: FAIL. The coverage test fails once the table exists and before portability lists it.
- [ ] **Step 3: Implement.**
  - The table: `CREATE TABLE IF NOT EXISTS home_settings (occupant_id TEXT PRIMARY KEY REFERENCES occupants(id), rest_minimum_hours INTEGER NOT NULL DEFAULT 10, updated_at TEXT NOT NULL)`.
  - Upsert as `saveMapSettings` does.
- [ ] **Step 4: Run** the same command plus `pnpm vitest run server/portability` . Expected: PASS.
- [ ] **Step 5: Commit** by path: "The rest minimum is kept per occupant and goes into backups."

### Task 5: Settings → Home

**Files:**
- Create: `web/src/HomeScheduleSettings.tsx`, `web/src/HomeScheduleSettings.test.tsx`
- Modify: `web/src/HomeSettings.tsx`, `web/src/Home.tsx`, `web/src/HomeCenter.tsx` (to pass the reload on)

**Interfaces:**
- Consumes the `GET` and `PUT /api/home-settings` routes from Task 4.
- Produces:
  - `export function HomeScheduleSettings({ onSaved }: { onSaved?: () => void })`.
  - `SettingsSection` gains `"home"`.
  - `HomeSettings` takes `onHomeSaved?: () => void`.
  - `Home.tsx` keeps `scheduleRevision` and bumps it on `onHomeSaved`.
  - `HomeCenter` takes `scheduleRevision?: number` and passes `refreshKey={fresh + scheduleRevision}`. Both only grow, so any change reloads the Schedule card. The card's existing hold while a form is open still applies.

- [ ] **Step 1: Write the failing tests** (real app):
  - "shows 10 and saves 6": render the panel. The spin button named "Warn when rest between shifts is under" has value 10. Set it to 6 and press Save; "Saved." shows, and `GET /api/home-settings` gives 6.
  - "says 0 turns it off": the help text "0 turns the warning off." is present.
  - "refuses 25": the server's message shows, and the stored value stays 10.
  - "tells Home it saved": with an `onSaved` spy, saving calls it once. (The end-to-end "note goes away" test is in Task 8, once notes exist.)
- [ ] **Step 2: Run** `pnpm vitest run web/src/HomeScheduleSettings.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Add the panel `{ id: "home", label: "Home", description: "Warnings on your Schedule card.", icon: ClockIcon }`, first in the Career group.
  - Add a search entry `{ panel: "home", title: "Rest between shifts", description: "Warn when rest between shifts is short." }`.
  - The panel layout:
    - a number input (`min 0`, `max 24`, `step 1`) labelled "Warn when rest between shifts is under", with "hours" after it;
    - the help text;
    - a Save button;
    - "Saved." on success, or the server's error.
  - Follow the existing settings panel styles (`SettingsRows.tsx` / `home-settings-rows.css`).
- [ ] **Step 4: Run** the same command and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit**: "Settings gets a Home section with the rest minimum."

### Task 6: The Next line, and the minimum loads with the schedule

**Files:**
- Modify: `web/src/ScheduleCard.tsx`, `web/src/schedule-card.css`
- Test: `web/src/ScheduleShifts.test.tsx`

**Interfaces:**
- Consumes: `nextShift` (Task 1).
- Produces: ScheduleCard state `restMinimum: number | null`, loaded in `reload()` alongside `/api/career-management` and `/api/shifts` from `/api/home-settings`. It stays null until the first load succeeds, and Tasks 7 and 8 use it.

- [ ] **Step 1: Write the failing tests.** `today` is passed with a time: `new Date(2026, 11, 14, 15, 0)`.
  - "shows the next shift": a Night on `2026-12-15` makes the region show the button "Next: Night, tomorrow 19:00–07:00 · Penn Medicine · in 28 h". Clicking it opens the "Change shift" dialog for that shift.
  - "shows Now during a shift": `today` is `2026-12-15 21:00` and gives "Now: Night until 07:00 · Penn Medicine".
  - "hides it with no shift in 7 days": a shift on `2026-12-23` gives no button matching `/^Next:/`.
- [ ] **Step 2: Run** `pnpm vitest run web/src/ScheduleShifts.test.tsx -t "next shift|Now during|no shift in 7"`. Expected: FAIL.
- [ ] **Step 3: Implement** the line as a button under the header, in shift gold (`#9a7412`), one line with an ellipsis. Add the `/api/home-settings` fetch to `reload()`'s `Promise.all`.
- [ ] **Step 4: Run** the whole `web/src/ScheduleShifts.test.tsx` file. Expected: PASS.
- [ ] **Step 5: Commit**: "The Schedule card says your next shift, or the one you're on."

### Task 7: Week view

**Files:**
- Create: `web/src/ScheduleWeek.tsx` (the week rows component)
- Modify: `web/src/ScheduleCard.tsx`, `web/src/schedule-card.css`
- Test: `web/src/ScheduleWeek.test.tsx`

**Interfaces:**
- Consumes: `weekStart`, `weekTitle`, `weekRows` (Task 2) and `restLabel` (Task 3).
- Produces: `export function ScheduleWeek({ items, today, rest, onOpen }: { items: ScheduleItem[]; today: string; rest: Map<string, RestGap>; onOpen: (item: ScheduleItem) => void })`. It owns its week state, starting at `weekStart(today)`. Task 7 passes an empty map; Task 8 passes the real gaps.

- [ ] **Step 1: Write the failing tests** (real app, `today` = `2026-12-14`):
  - "switches to Week and remembers it":
    - `fireEvent.click` the radio "Week". The heading "13 – 19 Dec" shows and the month grid is gone.
    - `localStorage["docier:schedule-view"]` is `"week"`.
    - Re-rendering opens on Week.
  - "draws a night shift across two days":
    - A Night on Tue 15 gives a button `Night, Penn Medicine, 19:00–07:00` on the Tue row.
    - A button named `Night, Penn Medicine, until 07:00` with the text "→ 07:00" is on the Wed row.
    - Rows are `role="group"`, named e.g. "Tuesday, December 15: Night 19:00–07:00".
  - "marks clashes rust": overlapping shifts' bars have class `is-clash`.
  - "puts a task as a dot that opens it": a task due Wed gives a button named by the task title on the Wed row. Clicking it opens "Change task".
  - "moves a week at a time": "Next week" then shows "20 – 26 Dec". "Previous week" twice shows "6 – 12 Dec".
  - "names an empty day": the row is "Thursday, December 17: nothing scheduled".
  - "follows the filter": with "Tasks" there are no shift buttons in the week. With "Shifts" there are no task buttons.
  - "keeps Coming up under the week": the "Coming up" heading is still present.
  - "bold today": the Monday 14 row has class `is-today`.
- [ ] **Step 2: Run** `pnpm vitest run web/src/ScheduleWeek.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The control is a `SegmentedControl` labelled "View", with Week and Month, placed above the month nav.
  - Month keeps today's markup.
  - Each row:
    - a day label;
    - a track `position: relative`, with bars as absolutely placed buttons (`left: from/1440`, `width: (to-from)/1440`) in DOM order by time;
    - dots after the track.
  - Bars are gold, or rust when `clash`.
  - Respect reduced motion. Make sure the 7 rows fit the right column (330px) without horizontal scroll.
- [ ] **Step 4: Run** `pnpm vitest run web/src/ScheduleWeek.test.tsx web/src/ScheduleShifts.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit**: "The Schedule card has a Week view: a row per day with shift bars."

### Task 8: Rest notes in the list, the week and the shift form

**Files:**
- Create: `web/src/ShiftForm.tsx` (moved out of `ScheduleForms.tsx` unchanged first, as its own commit)
- Modify: `web/src/ScheduleForms.tsx`, `web/src/ScheduleCard.tsx`, `web/src/ScheduleWeek.tsx`, `web/src/schedule-card.css`
- Test: `web/src/ScheduleShifts.test.tsx`

**Interfaces:**
- Consumes: `restGaps`, `restGapFor`, `restLabel`, `restAmount` (Task 3), and `restMinimum` (Task 6).
- Produces: `ShiftForm` takes `restMinimumHours: number | null`.

- [ ] **Step 1: Move `ShiftForm`** and its helpers into `web/src/ShiftForm.tsx`, with no behaviour change. Run `pnpm vitest run web/src/ScheduleShifts.test.tsx`; expected PASS. Commit: "The shift form moves to its own file."
- [ ] **Step 2: Write the failing tests** (Night `2026-12-15` 19:00–07:00, Day `2026-12-16` 15:00–23:00):
  - "notes short rest under the later shift": the Day row's text includes "8 h rest after Night", and its aria-label ends with ", 8 h rest after Night". The Night row has no note.
  - "shows nothing with minimum 0": after `PUT /api/home-settings` `{ restMinimumHours: 0 }`, there's no "rest after" text in the list or the week. (Notes waiting for the minimum is pinned by the code: `restMinimum` is null until the first load, and null gives an empty map.)
  - "marks it in the week": on Week, the Day bar's accessible name includes "8 h rest after Night", and an element with class `sched-rest-mark` sits in the Wed row.
  - "warns in the form":
    - Add a new Day on `2026-12-16` 15:00–23:00 with the Night stored. The form lists "Only 8 h rest after Night on Tue 15 Dec, ends 07:00", and Save still saves.
    - Adding a Night on `2026-12-15` with a Day stored at 15:00 on the 16th lists "Only 8 h rest before Day on Wed 16 Dec, starts 15:00".
  - "uses a new minimum after Settings saves it": render `<Home>`. Set 6 in Settings → Home, and the note is gone after the dialog closes.
- [ ] **Step 3: Run** `pnpm vitest run web/src/ScheduleShifts.test.tsx -t "rest"`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - The card computes `rest = restMinimum === null ? new Map() : restGaps(allItems, restMinimum)` and passes it to the list rows and `ScheduleWeek`.
  - The note style is like `.sched-clash-note`, with the TriangleAlert icon, in amber `#b7791f`, class `sched-rest-note`.
  - Form lines:
    - "after": `Only ${amount} rest after ${title} on ${shiftDayName(day)}, ends ${until}`;
    - "before": `Only ${amount} rest before ${title} on ${shiftDayName(day)}, starts ${time}`;
    - with `amount` null: "No rest after …" or "No rest before …".
  - Show at most 3, like the overlaps, in a `sched-rest-warn` list next to the overlap list.
- [ ] **Step 5: Run** the whole `pnpm vitest run web/src core --maxWorkers=2` and `pnpm typecheck`. Expected: PASS. The two intermittent `RoleSettings.test.tsx` dialog failures are known and pre-existing: report them, don't fix them.
- [ ] **Step 6: Commit**: "Short rest between shifts shows on the list, the week and the shift form."

## After the last task

- Run `pnpm vitest run --maxWorkers=2` and `pnpm typecheck`. Expected: all pass, apart from the known intermittent RoleSettings pair.
- Browser check on the sample server (127.0.0.1, sample data only) at 1440 and 700px:
  - the Next line;
  - Week view with a night shift and a clash;
  - a rest note in the list, the week and the form;
  - Settings → Home saving 6 and the note going away;
  - empty Home (no shifts) shows no Next line, and the Week rows read "nothing scheduled".
