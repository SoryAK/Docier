# Shift types from the shift form: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the shift form, a job's shift types can be picked, added, changed and removed. They are the same records that role settings shows.

**Architecture:**
- In `core/`, the shift-type check moves out of `prepareWorkSetup` into `prepareShiftTypes`, which both callers use.
- The server gains one narrow route. It replaces a job's shift-type list and leaves the rest of the work setup alone.
- `ShiftForm` gains three modes: pick a type, make a new one, or change the picked one.

**Tech stack:**
- `core/` (TypeScript)
- `server/` (Hono, node:sqlite)
- `web/` (React 19, `@astryxdesign/core`)
- Vitest + Testing Library

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md`, Part 4. Prototype: `web/prototypes/home-workspace/index.html`, the shift form.

## Global constraints

- Logic lives in `core/`, not in routes or screens.
- The fields that add a shift type are the fields that change it. Add, read, change and remove stay together.
- No new dependencies. Dropdowns use the kit's `Selector`.
- Copy, exactly:
  - "＋ New shift type…"
  - "New shift type"
  - "Keep it in <job>'s shift types"
  - "<job> has no shift types yet. Name this one, and it is there next time."
  - "Change “<name>”"
  - "Remove it"
  - "Back to the list"
  - "Save type"

<job> is the job's organization, or its title when there is no organization.

## Rulings (made while planning)

1. **A narrow route, not a full work-setup save.**
   - The spec says to save "through the API that role settings uses". That route replaces the whole work setup, so the form would have to send every other field back unchanged.
   - Instead, `PUT /api/work-map/roles/:id/shift-types` writes only `shifts`, through the same `writeDetails`. Role settings therefore sees the same records, and the change history records it the same way.
   - Cost if wrong: one extra route.
2. **"Custom times" goes.**
   - The list becomes the job's types followed by "＋ New shift type…". A one-off shift is now a new type with the Keep box unticked.
   - Editing a shift whose name matches no type shows that name as an extra first choice, with no Change or Remove links.
3. **The "Set up shifts for this role" link goes**, along with the `onSetUpShifts` prop from `ScheduleCard` and `HomeWorkspace`. The spec replaces it with the box and its line.
4. **The type being changed uses the shift's own Start and End fields.** This follows the prototype.
   - While a type is being changed, the form's Save is disabled, and "Save type" saves the type.
   - The shift keeps the new times.
5. **A kept new type cannot reuse a name the job already has** (case is ignored). The message is "<job> already has a “<name>” shift type."
6. **"Remove it" removes the type straight away, without asking first.** This follows the prototype.
   - Shifts already on the calendar keep their name and times.
   - A line in the form says what was removed.

## Review focus

1. Switching jobs while making a new type. The form returns to the new job's list, or to the new-type box if that job has none.
2. The type save works but the shift save fails. The type stays kept, the form stays open, and the error is shown.
3. Editing an old shift whose type was renamed. Its own name shows as a choice, and Save keeps that name.
4. Changing a type's name to one the job already has. The same message as ruling 5, and nothing is saved.
5. A reload while the form is open does not reset the mode or lose what was typed. The form keeps its own copy of the types after it saves one.

---

### Task 1: `prepareShiftTypes` in core and the shift-types route

**Files:**
- Modify: `core/role-work-setup.ts`
- Modify: `server/work-map.ts`
- Modify: `server/app.ts`
- Test: `server/role-shifts.test.ts`

**Interfaces:**
- Core: `prepareShiftTypes(input: unknown, makeId: () => string): { ok: true; value: RoleShift[] } | { ok: false; error: "shift-name-required" | "shift-time-invalid" | "shift-name-taken" }`
  - `prepareWorkSetup` calls it.
  - `"shift-name-taken"` covers a repeated name, case ignored. The work-setup route rejects repeats too, which is consistent.
- Server: `saveShiftTypes(db, occupantId, roleId, input: JsonObject): { ok: true; shifts: RoleShift[] } | { ok: false; error }`
- Route: `PUT /api/work-map/roles/:id/shift-types`
  - Body: `{ shifts }`
  - Answers: 200 `{ shifts }`; 400 `{ error }`; 404 for an unknown role.

- [ ] **Step 1: Write the failing tests** in `server/role-shifts.test.ts`, under `describe("a job's shift types")`:
  - "saves a job's shift types and leaves the rest of its work setup": seed the work setup with team `{ department: "ICU" }` and shift Night. PUT shift-types `[Night, {name:"Weekend",start:"08:00",end:"20:00"}]`. Expect `/api/shifts` roles[0].namedShifts to have 2 names, and the work-setup team department to still be "ICU".
  - "refuses a repeated name": `[Night, night]` → 400 `shift-name-taken`.
  - "refuses an unknown role" → 404.
- [ ] **Step 2: Run** `pnpm exec vitest run server/role-shifts.test.ts --testTimeout=30000`. Expected: FAIL, with 404 or no route.
- [ ] **Step 3: Implement** the three interfaces above.
- [ ] **Step 4: Run** the same file together with `core` and `server/work-map*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 2: the shift form's types

**Files:**
- Modify: `web/src/ShiftForm.tsx`
- Modify: `web/src/ScheduleCard.tsx`
- Modify: `web/src/HomeWorkspace.tsx`
- Modify: `web/src/schedule.css`, or wherever `.sched-*` lives
- Test: `web/src/ScheduleShifts.test.tsx`
- Test: `web/src/HomeWorkspace.test.tsx`

**Interfaces:**
- Consumes the Task 1 route.
- `ShiftForm` loses `onSetUpShifts`.
- The form keeps `types: Record<roleId, RoleShift[]>`. It is set from `roles` when the form opens and updated after each type save.

- [ ] **Step 1: Write the failing tests** in `ScheduleShifts.test.tsx`, under `describe("Shift types from the shift form")`. Each test uses the real app.
  - "lists the job's types, then New shift type": options are `["Night · 19:00–07:00", "Day · 07:00–19:00", "＋ New shift type…"]`.
  - "a new type is kept in the job's shift types": choose New, then Name "On call", 08:00–12:00, a date, and Save. The shift is saved with name "On call", and namedShifts now holds "On call".
  - "an unticked new type is this shift only": the shift is saved, and namedShifts is unchanged.
  - "a job with no types opens on the new-type box": the line "Penn Medicine has no shift types yet. Name this one, and it is there next time." is shown, the Keep box is ticked, and there is no "Back to the list".
  - "Back to the list returns to the types".
  - "changes the picked type": choose Night, then Change “Night”, then Name "Nights" and End 08:00, then Save type. namedShifts has Nights 19:00–08:00, the list shows "Nights · 19:00–08:00", and the form's Save is enabled again.
  - "removes the picked type": choose Day, then Remove it. namedShifts holds only Night, and the line "Removed “Day” from Penn Medicine's shift types" is shown.
  - "refuses a name the job already has": "Penn Medicine already has a “Night” shift type." is shown, and nothing is stored.
  - "switching jobs goes back to that job's list" (review focus 1).
  - "keeps the type when the shift fails" (review focus 2): with equal times the shift is refused. Then check the type is kept with those times… In fact equal times fail on the type too, so use an invalid date instead.

  The existing tests change as follows:
  - "custom times ask for a name" becomes the unticked test.
  - "opens on Custom times…" becomes "shows a renamed type's old name as its own choice" (review focus 3).
  - The three "Setting up a role's shifts" tests are removed.
  - HomeWorkspace's "opens a role's Shifts settings from the shift form" is removed.
- [ ] **Step 2: Run** `pnpm exec vitest run web/src/ScheduleShifts.test.tsx --testTimeout=30000`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `ShiftForm` with `mode: "pick" | "new" | "edit"`.
  - The Shift Selector holds the types, then `NEW_TYPE`.
  - In new and edit mode, a `<fieldset>` holds the Name, plus either the Keep box and Back, or Cancel and Save type.
  - `save()` puts the type first when the box is kept, then the shift.
  - Remove the `onSetUpShifts` chain.
- [ ] **Step 4: Run** ScheduleShifts, HomeWorkspace, ScheduleEvents and ScheduleCard, and `pnpm exec tsc -p . --noEmit`. Expected: PASS and clean.
- [ ] **Step 5: Commit.**

### Closing checks

- `pnpm test`, `pnpm typecheck` and `pnpm build`, all with exit 0. A flake that happens under load gets rerun on its own.
- In the browser, on throwaway servers, check that every mode can be read and that focus moves sensibly.

## After the review

- **The card learns about a saved type straight away** (`onTypesSaved`). A type removed before Cancel stays removed when the form opens again, and is not written back.
- **Picking a type**, or a changed shift's own name, closes the new-type box.
- **Removing a changed shift's type leaves that shift as it was.** It shows its own name as a choice.
- **Choosing another job ticks Keep again.**
- **Ruling 7: only new or changed types are checked for a repeated name, or for a start equal to the end.** Types stored as they are still pass, so a job saved before these rules can be saved from role settings again.
  - Cost if wrong: an old repeat stays until it is changed.
- **Deferred minors:**
  - Change and Cancel reset Start and End to the type's times, not to what was typed.
  - The removal line is not in a live region that is always present.
  - Remove it and Back to the list stay clickable while a save is under way.
  - "Remove it" has no label that names the type.
