# Home next steps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Do a next step in a small dialog that walks its roles, set a step aside (Not now / Don't suggest this again) and bring it back, and remember "Yes, still here" per role.

**Architecture:** `core/home-next-steps.ts` stays the one place that decides which steps show. It gains `roleIds` on each step and takes the occupant's set-asides. `core/career-timeline.ts` `rolesToConfirmCurrent` skips confirmed roles. The server adds a `home_step_set_asides` table with routes, and a nullable `work_history.current_confirmed_at` column with confirm/clear routes. On the web, a new `StepDialog.tsx` saves through the routes the role settings already use, and `WorkspaceSteps.tsx` gets a "⋯" menu and a set-aside footer.

**Tech Stack:** TypeScript, Hono + node:sqlite (`server/`), Vite + React (`web/`), vitest + jsdom, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-14-home-improvements-design.md`, section "Batch 3: next steps", plus "Calls made after the builder check" and "The occupant's answer after the builder check".

Branch `feat/home-next-steps`, stacked on `feat/home-week` (#248).

## Global Constraints

- Logic lives in `core/`, with tests there. Not in routes or React screens.
- Add, read, change and remove stay together. Set-aside steps can be listed and brought back. "Yes, still here" can be undone with **Ask again**.
- Both the new table and the new column go into export and restore, so `server/portability-coverage.test.ts` passes. An older backup without `current_confirmed_at` restores as not confirmed.
- Web tests use the real app (`useRealApp`, `send`, `stubBrowser`). Click segmented controls with `fireEvent.click`.
- Copy, verbatim:
  - Progress: "2 of 5 · Nursing Assistant".
  - Buttons: **Save and next**, **Skip**, **Done for now**.
  - Current: "Still in this role?", **Yes, still here**, **It ended**.
  - Story: "What you did".
  - Menu: **Not now** ("Hidden for 30 days"), **Don't suggest this again**.
  - Footer: "N step(s) set aside · Show" ("1 step set aside", "2 steps set aside"); each listed step has **Bring back**.
  - Role settings: "Confirmed current on 14 Dec 2026", **Ask again**.
- Table `home_step_set_asides`:
  - columns `occupant_id`, `step_kind`, `until` (ISO date for Not now, NULL for never), `created_at`;
  - primary key (`occupant_id`, `step_kind`).
- Set aside **by kind**; every kind can be set aside. Not now hides the kind while the local date is before `until`, where `until` = today + 30 days. Bring back deletes the row.
- The set-aside count counts only kinds that have something to do now; Show lists those.
- Nothing flashes in: the steps card shows nothing until the set-asides have loaded.
- The dialog walks `roleIds` as they were when it opened. It moves past a role once that role is saved, closes after the last role, and Home's roles reload after each save, so the count drops.
- `map`, `photo` and `milestones` keep today's behaviour: `map` places roles, and the others open the role.
- Giving a role an end date, or making it not current, clears `current_confirmed_at` in the same core save path.
- Commits are plain sentences, by path, with the Sory Kaba identity. Never commit `.superpowers/` or `.claude/`.

## Calls this plan makes (the spec leaves them to the builder)

- **Routes**, modelled on `/api/home-settings`:
  - `GET /api/home-step-set-asides` → `{ setAsides: [{ kind, until }] }`
  - `PUT /api/home-step-set-asides/:kind` with `{ until: "YYYY-MM-DD" | null }` → `{ setAside }`
  - `DELETE /api/home-step-set-asides/:kind` → `{ ok: true }`
  - `PUT /api/work-map/roles/:id/current-confirmed` with `{ date: "YYYY-MM-DD" }` → `{ role }`
  - `DELETE /api/work-map/roles/:id/current-confirmed` → `{ role }`
- **Set-asides load in their own request.** `HomeWorkspace` fetches them on mount and whenever `refreshKey` changes. The card renders nothing until that first load ends, which meets "nothing flashes in" without putting set-asides into `/api/work-map`, which many screens read. If the load fails, it counts as an empty list, so the steps still show.
- **The dates come from the browser.** `until` and the confirmed date are the browser's local date, sent in the body. The server only checks the format, so "compared with the local date" holds.
- **How each kind saves.** The role form has no special skills picker and no place-lookup component of its own, so the dialog reuses what the role form and the add-role dialog actually use:
  - `story`: a "What you did" text box → `PUT /api/work-map/roles/:id/details` `{ summary }`, as Role settings → About does.
  - `skills`: a "Skills" text box, comma-separated as in Role settings → Growth → `PUT /api/work-map/roles/:id/details` `{ skills: string[] }`. `saveWorkMapDetails` merges it.
  - `workplace`:
    - The "Workplace" field is the add-role dialog's `PlaceInput` with `usePlaceSuggestions`. Export it from `CareerHistoryCard.tsx`.
    - It saves with `PUT /api/work-map/roles/:id` `{ locationLabel }`.
    - When a suggestion was chosen, it also sends `POST /api/work-map/roles/:id/locations` `{ kind: "primary", label, address, latitude, longitude }`, exactly as `RoleDraftDialog` does.
  - `current`:
    - **Yes, still here** → `PUT …/current-confirmed`.
    - **It ended** reveals an "Ended" month field. **Save and next** then sends `PUT /api/work-map/roles/:id` `{ isCurrent: false, endDate }`, with the month read by `readMonthInput`.
- **Empty answers.** **Save and next** stays disabled while the answer is blank. On the `current` kind it only shows once **It ended** is chosen.

## Review Focus

1. **A save fails partway through the walk.** The dialog stays on that role and shows "That couldn't be saved. Try again.". Nothing moves on, and the roles saved before it stay saved. (Task 5 test: "keeps the role when a save fails".)
2. **The step's roles change while the dialog is open, after Home reloads.** The dialog keeps walking the list it opened with, and the progress count doesn't jump. (Task 5 test: "walks the roles it opened with".)
3. **An end month before the role's start, or unreadable text.** The month isn't saved, and the role stays current. Messages: "Write the end as a month and year, like March 2019." and "The end can't be before the start." (Task 6 test: "refuses an end it can't read or before the start".)
4. **A Not now step whose `until` is today.** It shows again. Inside the 30 days it stays hidden. (Task 1 test: "brings a Not now step back on its until date".)
5. **Setting aside the only step.** The card stays on screen with just the footer, "1 step set aside · Show", so **Bring back** is reachable. The card goes away only when there's nothing shown and nothing set aside. (Task 4 test: "keeps the footer when every step is set aside".)

---

### Task 1: Core — steps carry their roles, respect set-asides and confirmed roles

**Files:**
- Modify: `core/home-next-steps.ts`, `core/career-timeline.ts`, `core/work-map.ts` (type only), `core/index.ts`
- Test: `core/home-next-steps.test.ts`, `core/career-timeline.test.ts`

**Interfaces:**
- Produces:
  - `HomeNextStep.roleIds: string[]`, the roles the step lists, in the step's order. `roleId === roleIds[0]`.
  - `export type HomeStepSetAside = { kind: HomeNextStepKind; until: string | null }`.
  - `homeNextSteps(roles: WorkMapRole[], unknownPlaces?: string[], setAsides?: HomeStepSetAside[], today?: string): HomeNextStep[]`. Steps whose kind is set aside on `today` are left out.
  - `setAsideSteps(roles: WorkMapRole[], unknownPlaces: string[], setAsides: HomeStepSetAside[], today: string): Array<{ step: HomeNextStep; until: string | null }>`. These are the steps that would show but are set aside, in step order.
  - `isSetAside(setAside: HomeStepSetAside, today: string): boolean`: `until === null || today < until`.
  - `notNowUntil(today: string): string`: today + 30 days, as an ISO date. Use `Date.UTC` arithmetic on the date parts, so no zone is involved.
  - `formatConfirmedOn(date: string): string`: "2026-12-14" → "14 Dec 2026".
  - `WorkMapRole.currentConfirmedAt?: string | null`.
  - `rolesToConfirmCurrent` leaves out roles whose `currentConfirmedAt` is truthy. Widen its generic `Pick` with optional `currentConfirmedAt`.

- [ ] **Step 1: Write the failing tests** (in `core/home-next-steps.test.ts`, using its `full()` helper)
  - `it("lists every role a step names, newest first")`: two roles lacking skills, `r1` started 2024-06 and `r2` started 2020-01 → the skills step has `roleIds` `["r1", "r2"]` and `roleId` `"r1"`.
  - `it("leaves out a kind set aside for good")`: `setAsides: [{ kind: "skills", until: null }]` → no `skills` step. `setAsideSteps(…)` returns it with `until: null`.
  - `it("brings a Not now step back on its until date")`: `{ kind: "skills", until: "2027-01-13" }`. With `today` "2027-01-12" the step is hidden. With "2027-01-13" it shows, and `setAsideSteps` doesn't list it.
  - `it("doesn't list a set-aside kind with nothing to do")`: skills set aside, every role has skills → `setAsideSteps` is `[]`.
  - `it("counts Not now from today")`: `notNowUntil("2026-12-14")` is `"2027-01-13"`, and `notNowUntil("2027-02-27")` is `"2027-03-29"`.
  - `it("formats the confirmed date")`: `formatConfirmedOn("2026-12-14")` is `"14 Dec 2026"`.
  - In `core/career-timeline.test.ts`, `it("leaves out a role confirmed as current")`: the existing unsure fixture plus `currentConfirmedAt: "2026-12-14"` on the unsure role → `rolesToConfirmCurrent` returns `[]`.
  - Also `it("counts down as roles are confirmed")`: two unsure current roles, one confirmed → the `current` step's label names the other role ("Check <org> is still current"), and `roleIds` holds only that one.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run core/home-next-steps.test.ts core/career-timeline.test.ts`
  Expected: FAIL (`roleIds` undefined, `setAsideSteps`/`notNowUntil`/`formatConfirmedOn` not exported).

- [ ] **Step 3: Implement**
  - The `current` step's `roleIds` is the sorted `unsure` ids. Each gap's is the `lacking` ids.
  - Build the full list once. `homeNextSteps` filters it with `isSetAside`, and `setAsideSteps` keeps the complement.
  - With no `today`, nothing is filtered, so existing callers are unchanged.
  - Export the new names from `core/index.ts` if the module's other names are exported there.

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run core/home-next-steps.test.ts core/career-timeline.test.ts && pnpm typecheck`
  Expected: PASS, typecheck clean.

- [ ] **Step 5: Commit**
  "Next steps list all their roles, leave out the kinds set aside, and skip a role confirmed as current."

### Task 2: Server — set-aside steps are stored, listed, brought back and backed up

**Files:**
- Create: `server/home-step-set-asides.ts`, `server/home-step-set-asides.test.ts`
- Modify: `server/db.ts` (table), `server/app.ts` (routes), `server/portability.ts` (`directTables` and `restoreOrder`, right after `home_settings`)
- Core: `prepareStepSetAside(kind: unknown, until: unknown): { ok: true; value: HomeStepSetAside } | { ok: false; error: "step-kind-invalid" | "until-invalid" }` in `core/home-next-steps.ts`. The kind must be one of the 7. `until` is null or passes `isIsoDate(text: string): boolean` (exported; `YYYY-MM-DD` and a real date), which Task 3 reuses. Add its tests to `core/home-next-steps.test.ts`.

**Interfaces:**
- Consumes: `HomeStepSetAside`, `HomeNextStepKind` (Task 1).
- Produces:
  - The routes listed under "Calls this plan makes". A refused body gives 400 `{ error: "Choose a step and a date." }`.
  - `readStepSetAsides(db, occupantId): HomeStepSetAside[]`, `saveStepSetAside(db, occupantId, kind, until)` (upsert), `removeStepSetAside(db, occupantId, kind)`.

- [ ] **Step 1: Write the failing tests** (the `install()` pattern from `server/home-settings.test.ts`)
  - `it("starts with nothing set aside")`: GET → `{ setAsides: [] }`.
  - `it("sets a step aside and lists it")`: PUT `/api/home-step-set-asides/skills` `{ until: "2027-01-13" }` → 200. GET lists `{ kind: "skills", until: "2027-01-13" }`.
  - `it("changes Not now to never")`: PUT skills with a date, then with `{ until: null }` → one row, `until: null`.
  - `it("brings a step back")`: DELETE skills → 200. GET is empty.
  - `it("refuses an unknown kind or a bad date")`: PUT `/…/nope` and PUT skills `{ until: "soon" }` → 400 with the message, and nothing stored.
  - `it("comes back from a backup")`: set two kinds aside on the source, back up, restore into the target → the target lists both.
  - Core: `prepareStepSetAside("skills", "2027-02-30")` → `until-invalid`.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run server/home-step-set-asides.test.ts core/home-next-steps.test.ts`
  Expected: FAIL (404 / not exported).

- [ ] **Step 3: Implement** the table:

  ```sql
  CREATE TABLE IF NOT EXISTS home_step_set_asides (
    occupant_id TEXT NOT NULL REFERENCES occupants(id),
    step_kind TEXT NOT NULL,
    until TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (occupant_id, step_kind)
  )
  ```

  Then the store, the routes, and the portability lists.

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run server/home-step-set-asides.test.ts server/portability-coverage.test.ts core/home-next-steps.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  "Set-aside next steps are stored per kind, can be listed and brought back, and travel in backups."

### Task 3: Server — "Yes, still here" is remembered per role

**Files:**
- Modify:
  - `server/db.ts`: `addColumnIfMissing(db, "work_history", "current_confirmed_at", "TEXT")`.
  - `server/work-map.ts`:
    - `readWorkMap`'s SELECT and `mapRole` → `currentConfirmedAt: row.current_confirmed_at ? String(row.current_confirmed_at) : null`.
    - `updateWorkMapRole` sets `current_confirmed_at = NULL` when the saved row is not current or has a non-empty end date.
    - New `confirmRoleCurrent(db, occupantId, roleId, date: string | null)`.
  - `server/app.ts`: the two `current-confirmed` routes.
- Test: create `server/current-confirmed.test.ts`.

**Interfaces:**
- Consumes: `WorkMapRole.currentConfirmedAt` (Task 1).
- Produces:
  - `PUT /api/work-map/roles/:id/current-confirmed` `{ date }` → `{ role }`; a bad date gives 400 `{ error: "date-invalid" }`, and a role that isn't current gives 400 `{ error: "role-not-current" }`.
  - `DELETE /api/work-map/roles/:id/current-confirmed` → `{ role }`.
  - An unknown role gives 404, as the other role routes do.

- [ ] **Step 1: Write the failing tests** (a role made with `POST /api/work-map/roles` and `isCurrent: true`)
  - `it("remembers that a role is still current")`: PUT `{ date: "2026-12-14" }` → `role.currentConfirmedAt` is "2026-12-14", and `GET /api/work-map` shows it on the role.
  - `it("asks again once cleared")`: then DELETE → `currentConfirmedAt` is null.
  - `it("forgets the confirmation when the role ends")`: confirm, then `PUT /api/work-map/roles/:id` `{ isCurrent: false, endDate: "2026-11" }` → null. Make it current again with `{ isCurrent: true, endDate: "" }` → still null.
  - `it("refuses a bad date or a role that isn't current")`: `{ date: "today" }` → 400 `date-invalid`. On an ended role → 400 `role-not-current`.
  - `it("comes back from a backup, and an older backup is not confirmed")`:
    - Confirm, back up, restore into the target → the date is kept.
    - Then build an archive from a source whose role was never confirmed, restore it → null.
    - This mirrors the `home_settings` restore tests.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run server/current-confirmed.test.ts`
  Expected: FAIL (404 / undefined).

- [ ] **Step 3: Implement.** Validate the date with `isIsoDate` (Task 2).

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run server/current-confirmed.test.ts server/portability-coverage.test.ts server/portability-restore.test.ts && pnpm typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  "A role confirmed as still current is remembered until it ends or you ask again."

### Task 4: Web — set a step aside and bring it back

**Files:**
- Modify: `web/src/WorkspaceSteps.tsx`, `web/src/HomeWorkspace.tsx`, `web/src/home-workspace.css`
- Test: create `web/src/WorkspaceStepsAside.test.tsx` (the `showHome` and `twoJobs` setup from `HomeWorkspace.test.tsx`)

**Interfaces:**
- Consumes: Task 1's `homeNextSteps(…, setAsides, today)`, `setAsideSteps`, `notNowUntil`; Task 2's routes.
- Produces: `WorkspaceSteps` props gain:
  - `setAside: Array<{ step: HomeNextStep; until: string | null }>`;
  - `onSetAside(kind: HomeNextStepKind, until: string | null): Promise<void>`;
  - `onBringBack(kind: HomeNextStepKind): Promise<void>`.

  `HomeWorkspace` owns the fetch, keeps `setAsides: HomeStepSetAside[] | null` (null until loaded), and computes `today` as the local ISO date of `now`.

- [ ] **Step 1: Write the failing tests**
  - `it("sets a step aside for 30 days")`:
    - On "Add skills to 2 roles", open the step's menu (button "More for Add skills to 2 roles") and choose "Not now".
    - The step is gone, and the footer reads "1 step set aside".
    - `GET /api/home-step-set-asides` lists skills with `until` 30 days from today.
    - The menu item's description "Hidden for 30 days" is visible before choosing.
  - `it("never suggests a step again")`: choose "Don't suggest this again" → stored `until: null`.
  - `it("lists set-aside steps and brings one back")`:
    - With skills set aside (seeded with `send("PUT", …)` before `showHome`), click "Show" in the footer.
    - The list names "Add skills to 2 roles" with a "Bring back" button. Click it.
    - The step is back, the footer is gone, and the GET is empty.
  - `it("keeps the footer when every step is set aside")`: seed every kind that `twoJobs` produces as set aside → the region "Next steps" is still there, and holds "N steps set aside".
  - `it("shows no steps until set-asides load")`: make `/api/home-step-set-asides` hang (`server.failWhen` or a pending promise) → no "Next steps" region. Once it resolves, the region appears without the set-aside kind.
  - `it("shows the steps when set-asides fail to load")`: `failWhen` the GET → the steps show.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run web/src/WorkspaceStepsAside.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - The menu is a "⋯" button per step, labelled `More for <label>`, using the menu pattern the app already uses for role actions.
  - After each PUT or DELETE, re-fetch the set-asides.
  - The footer "N step(s) set aside · Show" toggles a list, and each item has **Bring back**.
  - Render nothing while `setAsides === null`, or when both lists are empty.

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run web/src/WorkspaceStepsAside.test.tsx web/src/HomeWorkspace.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  "A next step can be put aside for 30 days or for good, and brought back from the card's footer."

### Task 5: Web — the step dialog, with "What you did" and skills

**Files:**
- Create: `web/src/StepDialog.tsx`, `web/src/StepDialog.test.tsx`
- Modify:
  - `web/src/WorkspaceSteps.tsx`: the arrow of a `story`, `skills`, `workplace` or `current` step opens the dialog; the other kinds do what they do today.
  - `web/src/HomeWorkspace.tsx`: a new `onRolesChanged: () => void` prop.
  - `web/src/HomeCenter.tsx`: passes `onRolesChanged={() => onRoleSaved?.()}`.
  - `web/src/home-workspace.css`.

**Interfaces:**
- Consumes: `HomeNextStep.roleIds` (Task 1). `formatHistoryPeriod` from `@core/career-history` gives the dates.
- Produces: `StepDialog({ step, roles, onSaved, onClose }: { step: HomeNextStep; roles: WorkMapRole[]; onSaved: () => void; onClose: () => void })`.
  - It snapshots `step.roleIds` on mount, and looks each role up in the latest `roles` by id.
  - Its body is a per-kind field component. Task 6 adds `workplace` and `current`. Until then those two kinds open the role as today.

- [ ] **Step 1: Write the failing tests** (real Home, with `twoJobs` plus a third job lacking a summary where needed)
  - `it("walks the roles one at a time")`:
    - Open "Write what you did for 2 roles". The dialog shows a progress bar (`role="progressbar"`, `aria-valuenow` 1, `aria-valuemax` 2) and "1 of 2 · Registered Nurse".
    - "Penn Medicine" and the dates show.
    - Type in "What you did" and click "Save and next" → "2 of 2 · Nursing Assistant".
  - `it("saves what you did the way role settings do")`: after the save, `GET /api/work-map` has that role's `details.summary` equal to the typed text.
  - `it("closes after the last role and the count drops")`:
    - Save both. The dialog closes, and the step is gone from "Next steps".
    - Saving one, then "Done for now": the dialog closes, and the step now names one role ("Write what you did for Camden Clinic").
  - `it("skips a role without saving")`: Skip → "2 of 2". The first role's summary is still empty.
  - `it("saves skills as a list")`: open "Add skills to 2 roles", type "IV therapy, Triage", save → `details.skills` is `["IV therapy", "Triage"]`.
  - `it("keeps Save and next off while the answer is blank")`.
  - `it("keeps the role when a save fails")`: `server.failWhen` the details PUT → the dialog shows "That couldn't be saved. Try again." and stays on "1 of 2".
  - `it("walks the roles it opened with")`: open the dialog, save role 1 (Home reloads, and the step's list shrinks) → the progress still reads "2 of 2".
  - `it("opens the role for a photo step, as before")`.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run web/src/StepDialog.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - Use the app's `Dialog` with a `LayoutFooter`, as `RoleDraftDialog` does.
  - The title is the step's label.
  - Footer: **Done for now** on the left; **Skip** and **Save and next** on the right.
  - On a successful save, call `onSaved()` and move on; after the last role, close.

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run web/src/StepDialog.test.tsx web/src/HomeWorkspace.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  "A next step about what you did or your skills opens a dialog that walks its roles."

### Task 6: Web — workplace and "Still in this role?" in the dialog

**Files:**
- Modify:
  - `web/src/StepDialog.tsx`.
  - `web/src/CareerHistoryCard.tsx`: export `PlaceInput`, unchanged.
  - `web/src/WorkspaceSteps.tsx`: `workplace` and `current` now open the dialog.
- Test: `web/src/StepDialog.test.tsx`

**Interfaces:**
- Consumes: `PlaceInput`, `usePlaceSuggestions`, `readMonthInput` (`@core/month-input`), and Task 3's routes.

- [ ] **Step 1: Write the failing tests**
  - `it("adds a workplace")`:
    - Open "Add a workplace to …", type "Camden Clinic, Camden NJ", click "Save and next".
    - The role's `locationLabel` is that text.
    - With the place suggestions stubbed to one hit, choosing it also adds a primary location with that latitude and longitude. Follow how the existing `RoleDraftDialog` place test stubs `/api/work-map/places`.
  - `it("keeps a current role current")`:
    - Seed an unsure current role: a third job that starts later and has ended.
    - Open "Check … is still current" → "Still in this role?".
    - Click "Yes, still here". The role's `currentConfirmedAt` is today's local date, and the step is gone once the dialog closes.
  - `it("ends a role at the month given")`: click "It ended", type "November 2026" in "Ended", click "Save and next" → `isCurrent` false, `endDate` "2026-11".
  - `it("refuses an end it can't read or before the start")`:
    - "someday" → "Write the end as a month and year, like March 2019.".
    - A month before the start → "The end can't be before the start.".
    - In both cases the role is still current.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run web/src/StepDialog.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - The end-before-start check is core `endBeforeStart(start: string, end: string): boolean` in `core/month-input.ts`. It compares the `YYYY-MM` prefixes. Add a core test.
  - **Yes, still here** saves and moves on at once; it needs no **Save and next**.

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run web/src/StepDialog.test.tsx core/month-input.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  "The step dialog adds a workplace with place suggestions, and asks whether a role is still current."

### Task 7: Web — role settings show the confirmation and can ask again

**Files:**
- Modify: `web/src/RoleSettings.tsx`, in the basics card under "I work here now" / "I study here now".
- Test: `web/src/RoleSettings.test.tsx`

**Interfaces:**
- Consumes: `formatConfirmedOn` (Task 1), `DELETE …/current-confirmed` (Task 3).

- [ ] **Step 1: Write the failing tests**
  - `it("shows when a role was confirmed current and asks again")`:
    - Confirm the role through the API with `{ date: "2026-12-14" }`, then open its settings → "Confirmed current on 14 Dec 2026" shows.
    - Click "Ask again" → the line is gone, and `GET /api/work-map` shows `currentConfirmedAt` null.
  - `it("doesn't show the line for a role never confirmed")`.

- [ ] **Step 2: Run them and see them fail**
  Run: `pnpm vitest run web/src/RoleSettings.test.tsx -t "confirmed"`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - Add a `SettingsRow` with title "Confirmed current on 14 Dec 2026" and an **Ask again** button as its control. It shows only while `role.currentConfirmedAt` is set and the draft is current.
  - The button calls DELETE, then `onSaved()`.

- [ ] **Step 4: Run them and see them pass**
  Run: `pnpm vitest run web/src/RoleSettings.test.tsx`
  Expected: PASS. Two "Unable to find role=dialog" tests here fail intermittently; report them, don't fix them.

- [ ] **Step 5: Commit**
  "Role settings say when a role was confirmed as current, with Ask again."

## After the last task

- Run `pnpm vitest run --maxWorkers=2` and `pnpm typecheck`. Expected: all pass, typecheck clean.
- Check in the browser on a copy of the sample data at 1440 and 700px:
  - Walk each kind's dialog.
  - Set a step aside, then bring it back.
  - Set every step aside: the footer still shows.
  - Confirm a role and see the line in its settings.
  - Long organization names in the progress line.
  - Keyboard: Tab order, Escape closes the dialog, and focus returns to the step.
