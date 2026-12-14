# Career Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every role can carry an optional group (such as "Technical"). The group is added, read, changed, undone and removed wherever a role's title and organization are entered by hand, and it travels in backups.

**Architecture:** The rules for a group live in a new `core/career-groups.ts`. The group is stored as `work_history.career_group` and carried as `careerGroup` on `WorkMapRole`, on the role draft, and in the role's edit history, so undo works for it like the other fields. On the web side, one `GroupInput` component offers the groups already in use, and it is placed in role settings, Career History's add form, and duplicate review's editable copies.

**Tech Stack:** TypeScript, Hono, `node:sqlite`, React with `@astryxdesign/core`, vitest (jsdom for web, with `useRealApp` from `web/src/test/app-fetch.ts`). pnpm.

**Spec:** `docs/superpowers/specs/2026-12-13-home-workspace-design.md`, the section "Change 1: career groups". This plan is Change 1 only. Change 2 (Home as a workspace) gets its own plan once this one is merged, because it is built on these names.

## Global Constraints

- On screen the field is called **Group**. In code it is `careerGroup`; in SQL it is `career_group TEXT NOT NULL DEFAULT ''`. Never `group` alone (it clashes with the `RoleGroups` layout component and with SQL).
- A group is trimmed, at most **40** characters, and empty means no group. A longer one is refused with the error code `group-too-long` (HTTP 400). It is never cut short silently.
- Two groups are the same group when they differ only in case, or in spaces at the ends or repeated inside.
- Allowed for every kind: job, internship and school.
- Management logic lives in `core/`, not in routes or React screens (AGENTS.md).
- The fields used to add a record are the fields used to change it (AGENTS.md).
- A role save that doesn't send `careerGroup` leaves the stored group as it is.
- Resume import's review step does not get the field.
- No new dependencies. Install and run with pnpm.
- Commits are made as Sory Kaba with the no-reply address. Messages are plain sentences ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, and name no other product.

## Review Focus

1. **A save from a screen that knows nothing of groups** (an import update, a duplicate merge from an older draft, the map's own saves) must keep the role's group. Pinned in Task 2 ("keeps the group when a save leaves it out").
2. **Restoring a backup made before this change**, whose `work_history` rows have no `career_group`, must restore cleanly, with every role ungrouped. Pinned in Task 2 ("restores an older backup without groups").
3. **A group typed as only spaces**, or with stray spaces, must be stored as no group or as the tidied name, never as "   ". Pinned in Task 1 and in Task 2's API test.
4. **Undoing a group change** in the role's History must bring the old group back, and the History line must read as a group change. Pinned in Task 2 ("undo brings the old group back").
5. **"Technical" and "technical "** on two roles must show as one suggestion, not two. Pinned in Task 1 (`careerGroupsInUse`) and in Task 3's `GroupInput` test.

---

### Task 1: The rules for a group, in core

**Files:**
- Create: `core/career-groups.ts`
- Modify: `core/index.ts` (export the new names)
- Test: `core/career-groups.test.ts`

**Interfaces:**
- Produces:
  - `CAREER_GROUP_MAX = 40`
  - `prepareCareerGroup(value: unknown): { ok: true; value: string } | { ok: false; error: "group-too-long" }`. A non-string gives `""`. The value is trimmed, and its inner runs of whitespace become one space. Over 40 characters after tidying is an error.
  - `careerGroupKey(value: string): string`. The tidied value, lowercased. `""` for no group.
  - `careerGroupsInUse(roles: Array<{ careerGroup: string; startDate: string }>): string[]`. One entry per key, spelled as on the role with the latest `startDate` (an empty `startDate` counts as earliest), sorted alphabetically with `localeCompare`. No empty entries.

- [ ] **Step 1: Write the failing tests** in `core/career-groups.test.ts`

```ts
describe("prepareCareerGroup", () => {
  it("tidies spaces and keeps the spelling", () => {
    expect(prepareCareerGroup("  Care   and  other ")).toEqual({ ok: true, value: "Care and other" });
  });
  it("treats blank and non-text as no group", () => {
    expect(prepareCareerGroup("   ")).toEqual({ ok: true, value: "" });
    expect(prepareCareerGroup(undefined)).toEqual({ ok: true, value: "" });
    expect(prepareCareerGroup(7)).toEqual({ ok: true, value: "" });
  });
  it("allows 40 characters and refuses 41", () => {
    expect(prepareCareerGroup("a".repeat(40))).toEqual({ ok: true, value: "a".repeat(40) });
    expect(prepareCareerGroup("a".repeat(41))).toEqual({ ok: false, error: "group-too-long" });
  });
});

describe("careerGroupKey", () => {
  it("matches groups that differ only in case or spaces", () => {
    expect(careerGroupKey(" Technical ")).toBe(careerGroupKey("technical"));
    expect(careerGroupKey("")).toBe("");
  });
});

describe("careerGroupsInUse", () => {
  it("lists each group once, spelled as on its most recently started role, A to Z", () => {
    expect(
      careerGroupsInUse([
        { careerGroup: "technical", startDate: "2016-03-01" },
        { careerGroup: "Technical ", startDate: "2021-05-01" },
        { careerGroup: "Care", startDate: "" },
        { careerGroup: "", startDate: "2020-01-01" },
      ]),
    ).toEqual(["Care", "Technical"]);
  });
});
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `pnpm vitest run core/career-groups.test.ts`
Expected: FAIL, because `./career-groups` cannot be found.

- [ ] **Step 3: Implement the three functions and the constant** in `core/career-groups.ts`, with the signatures above, and export them from `core/index.ts`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `pnpm vitest run core/career-groups.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add core/career-groups.ts core/career-groups.test.ts core/index.ts
git commit -m "A role's group has its rules in one place: tidied, at most 40 characters, the same whatever its case."
```

### Task 2: Storing the group, the role API, edit history and backups

**Files:**
- Modify: `server/db.ts`. Add `career_group TEXT NOT NULL DEFAULT ''` to the `work_history` `CREATE TABLE` (line 61), and `addColumnIfMissing(db, "work_history", "career_group", "TEXT NOT NULL DEFAULT ''")` beside line 641.
- Modify: `core/work-map.ts`
  - Add `careerGroup: string` to `WorkMapRole` (line 383) and to `WorkMapRoleDraft` (line 533).
  - `prepareWorkMapRoleDraft` (line 550) accepts `careerGroup?: unknown` and runs it through `prepareCareerGroup`. Its error union gains `"group-too-long"`.
- Modify: `server/work-map.ts`
  - `createWorkMapRole`'s `INSERT` (line 292) writes `career_group`.
  - `updateWorkMapRole` (line 130): when `"careerGroup" in input`, prepare it (throw `WorkMapStoreError("group-too-long")` on error); otherwise keep the stored value. Add `career_group` to its `SELECT` and `UPDATE`.
  - The row-to-role mapping (line 1493) sets `careerGroup: String(row.career_group ?? "")`.
  - `undoRoleEdit`'s `UPDATE` (line 253) writes `career_group = next.careerGroup`.
- Modify: `core/role-edits.ts`. Add `careerGroup: string` to `RoleFields` (line 12) and `careerGroup: "group"` to `FIELD_LABEL` (line 66).
- Modify: `server/role-edits.ts`. `readRoleFields` (line 41) selects `career_group` and returns `careerGroup`.
- Fix the fixtures `tsc` then flags. Every object literal typed `WorkMapRole`, `WorkMapRoleDraft` or `RoleFields` needs `careerGroup: ""`, including `core/role-edits.test.ts` line 5. Run `pnpm typecheck` to find them all.
- Test: `server/career-groups.test.ts` (new), and `server/portability-records.test.ts` (two new cases).

**Interfaces:**
- Consumes: `prepareCareerGroup` from Task 1.
- Produces:
  - `WorkMapRole.careerGroup: string` (always present, `""` for none) on `GET /api/work-map`.
  - `POST /api/work-map/roles` and `PUT /api/work-map/roles/:id` accept `careerGroup`. A group that's too long answers 400 `{ error: "group-too-long" }`.
  - `RoleFields.careerGroup`.

- [ ] **Step 1: Write the failing API tests** in `server/career-groups.test.ts`. Use the `setup()` pattern from `server/role-edits.test.ts` (an in-memory `createApp(openDatabase(":memory:"))` with a `send` helper).

```ts
it("adds a role with a group, tidied", async () => {
  const created = await send("POST", "/api/work-map/roles", { kind: "job", title: "Tech", careerGroup: "  Technical " });
  expect(created.status).toBe(201);
  expect((await role(created.body.role.id)).careerGroup).toBe("Technical");
});
it("changes and clears the group", async () => {
  await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Care" });
  expect((await role(id)).careerGroup).toBe("Care");
  await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "" });
  expect((await role(id)).careerGroup).toBe("");
});
it("keeps the group when a save leaves it out", async () => {
  await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Technical" });
  await send("PUT", `/api/work-map/roles/${id}`, { ...base, title: "Lead technician" });
  expect((await role(id)).careerGroup).toBe("Technical");
});
it("refuses a group over 40 characters and saves nothing", async () => {
  const answer = await send("PUT", `/api/work-map/roles/${id}`, { ...base, title: "Changed", careerGroup: "a".repeat(41) });
  expect(answer.status).toBe(400);
  expect(answer.body.error).toBe("group-too-long");
  expect((await role(id)).title).toBe("Technician");
});
it("undo brings the old group back", async () => {
  await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Technical" });
  await send("PUT", `/api/work-map/roles/${id}`, { ...base, careerGroup: "Care" });
  const [latest] = (await role(id)).edits;
  expect(latest.summary).toMatch(/group/);
  await send("POST", `/api/work-map/roles/${id}/edits/${latest.id}/undo`);
  expect((await role(id)).careerGroup).toBe("Technical");
});
```

Also add a database test: open a database file whose `work_history` was created without the column, run `openDatabase` on it, and expect `career_group` to exist with `""` on the old rows. Use the same approach as the other `addColumnIfMissing` tests, if `server/db.test.ts` has them.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run server/career-groups.test.ts`
Expected: FAIL. `careerGroup` is `undefined`, and the 41-character save answers 200.

- [ ] **Step 3: Make the storage, API and edit-history changes** listed under Files. The refusal must happen before any write, so a refused save changes nothing.

- [ ] **Step 4: Run the tests and the typecheck**

Run: `pnpm vitest run server/career-groups.test.ts core/role-edits.test.ts core/work-map.test.ts server/role-edits.test.ts && pnpm typecheck`
Expected: all PASS, and `tsc` reports no errors.

- [ ] **Step 5: Write the backup tests** in `server/portability-records.test.ts`, using its `install()` helper.
  - "carries a role's group": install A adds a role with `careerGroup: "Technical"`. Back it up, restore it into install B, and expect B's role to have `careerGroup` `"Technical"`.
  - "restores an older backup without groups": in install A, back up after removing the group from the archive's rows. The simplest way is to build the archive and then remove `career_group` from each `work_history` row in its JSON before restoring. Read `server/portability.ts` around lines 144 and 401 to see the archive's shape. Restore into B and expect success, with the role's `careerGroup` `""`.

- [ ] **Step 6: Run them**

Run: `pnpm vitest run server/portability-records.test.ts server/portability-coverage.test.ts`
Expected: PASS. If the older-backup case fails, fix the restore so a missing column takes the column's default, and run them again.

- [ ] **Step 7: Commit**

```bash
git add server/db.ts core/work-map.ts server/work-map.ts core/role-edits.ts server/role-edits.ts server/career-groups.test.ts server/portability-records.test.ts
git add -u   # the fixtures tsc flagged
git commit -m "Roles keep a group: saved, changed, undone, and carried in backups. A save that leaves the group out keeps it."
```

### Task 3: The Group field in role settings and Career History's add form

**Files:**
- Create: `web/src/GroupInput.tsx`, with its CSS beside the `.pch-place` rules in the stylesheet that holds them.
- Create: `web/src/use-career-groups.ts`
- Modify: `web/src/RoleSettings.tsx`
  - `roleDraft` (line 158) gains `careerGroup: role.careerGroup`.
  - A `SettingsRow` titled "Group", right after the Kind row (line ~456), holds `GroupInput`.
  - The PUT body (line 400) sends `careerGroup: draft.careerGroup.trim()`.
- Modify: `web/src/CareerHistoryCard.tsx`. `RoleDraftDialog` (line ~670) gets a group state, `GroupInput` after its Title field, and `careerGroup` in `prepareWorkMapRoleDraft` (line 702).
- Test: `web/src/GroupInput.test.tsx`, and new cases in `web/src/RoleSettings.test.tsx`. Create `web/src/CareerHistoryCard.test.tsx` if no test covers `RoleDraftDialog`; check with `grep -rl "Add a title or an organization" web/src`.

**Interfaces:**
- Consumes: `careerGroupsInUse`, `careerGroupKey` and `CAREER_GROUP_MAX` from Task 1; `WorkMapRole.careerGroup` and the API from Task 2.
- Produces:
  - `useCareerGroups(): string[]`. It fetches `GET /api/work-map` once on mount and returns `careerGroupsInUse(roles)`; `[]` until loaded or on failure.
  - `GroupInput({ value, groups, onChange }: { value: string; groups: string[]; onChange: (value: string) => void })`.
    - Its label is "Group" (visible) and its `maxLength` is 40.
    - It follows `PlaceInput`'s combobox pattern (`CareerHistoryCard.tsx:628`): `role="combobox"`, and a `role="listbox"` labelled "Groups you use".
    - While the field has focus, the list shows the groups whose key starts with the typed key. It hides a group whose key equals the typed key. All groups show when the field is empty.
    - Choosing one calls `onChange` with its spelling.
    - The note under it reads "Roles in the same group share a lane on Home."

- [ ] **Step 1: Write the failing component tests** in `web/src/GroupInput.test.tsx`

```tsx
it("offers groups that start with what you type, once each", async () => {
  render(<Harness groups={["Care", "Technical"]} />); // holds value in state
  await user.type(screen.getByRole("combobox", { name: "Group" }), "te");
  expect(within(screen.getByRole("listbox", { name: "Groups you use" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["Technical"]);
});
it("puts a chosen group in the field", async () => {
  // type "c", click the "Care" option, expect the input's value to be "Care"
});
it("stops at 40 characters", () => {
  expect(screen.getByRole("combobox", { name: "Group" })).toHaveAttribute("maxLength", "40");
});
```

- [ ] **Step 2: Write the failing form tests.** These go in `web/src/RoleSettings.test.tsx`, following its existing setup, and in the add-form test.
  - Role settings: "adds a group": type "Technical" into Group, Save, and expect the PUT body to have `careerGroup: "Technical"`. "changes a group": the role starts with "Care", type over it, Save, and expect the new value. "clears a group": empty the field, Save, and expect `careerGroup: ""`.
  - Add form: fill Title "Caregiver" and Group "Care", save, and expect the POST body to have `careerGroup: "Care"`.

- [ ] **Step 3: Run them and see them fail**

Run: `pnpm vitest run web/src/GroupInput.test.tsx web/src/RoleSettings.test.tsx web/src/CareerHistoryCard.test.tsx`
Expected: FAIL, because `GroupInput` is missing and there's no Group field.

- [ ] **Step 4: Build `useCareerGroups` and `GroupInput`, and place `GroupInput` in both forms.**

- [ ] **Step 5: Run the tests and see them pass**

Run: the same command as Step 3.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/GroupInput.tsx web/src/GroupInput.test.tsx web/src/use-career-groups.ts web/src/RoleSettings.tsx web/src/RoleSettings.test.tsx web/src/CareerHistoryCard.tsx web/src/CareerHistoryCard.test.tsx web/src/*.css
git commit -m "Role settings and Career History's add form get a Group field that offers the groups you already use."
```

### Task 4: Group in duplicate review

**Files:**
- Modify: `web/src/DuplicateReview.tsx`
  - `ReviewDraft` (line 16) gains `careerGroup: string`.
  - `ReviewFields` (line ~1670) adds `"careerGroup"` to its `Pick`.
  - The draft-to-role function at line ~1680 copies it.
  - The editable copy's form (line ~1200) gets `GroupInput` after Place, with `onChangeDraft(draft.localId, { careerGroup })`.
  - Leave `careerHistoryIdentityKey` alone: a group doesn't make two roles different roles.
- Modify: `web/src/WorkMap.tsx`. Every place a `ReviewDraft` is built (line 612 and wherever `tsc` points next) copies `careerGroup` from the role it came from. The saves at lines 665 and 719 send it, because they send the draft.
- Test: the existing duplicate-review test file (`grep -rl "DuplicateReview" web/src --include=*.test.tsx`).

**Interfaces:**
- Consumes: `GroupInput` and `useCareerGroups` from Task 3; the API from Task 2.

- [ ] **Step 1: Write the failing tests**
  - "a copy keeps its group": a held copy of a role with `careerGroup: "Technical"`, when saved, sends a PUT whose body has `careerGroup: "Technical"`.
  - "a copy's group can be changed": change the copy's Group to "Care", save, and expect `careerGroup: "Care"` in the PUT.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run <that test file>`
Expected: FAIL, because `careerGroup` is missing from the PUT body.

- [ ] **Step 3: Make the changes listed under Files**, letting `pnpm typecheck` find every construction site.

- [ ] **Step 4: Run the tests, the typecheck and the whole suite**

Run: `pnpm typecheck && pnpm test`
Expected: no type errors. Every test passes: today's count, about 1128, plus this plan's new ones.

- [ ] **Step 5: Commit**

```bash
git add web/src/DuplicateReview.tsx web/src/WorkMap.tsx <the test file>
git commit -m "Duplicate review keeps a role's group, and lets you change it, like its other fields."
```

### Finish: check it in the running app

- [ ] Start a throwaway copy of Docier on its own data (see `docs/` or the dev notes; never the occupant's own `data/`). Add a role with Group "Technical", add another and pick "Technical" from the suggestions, rename one to "Care", clear it, and undo that from History. Make a backup, restore it into a second empty copy, and expect the groups to be there.
- [ ] Expected: each step behaves as above, with no console errors.
