# Career History Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Career History its own workspace page (an Overview with three views
plus a map), turn a job's page into a two-column workspace of cards under its
banner, and let a group be hidden from the published page.

**Architecture:**
- **`core/`:** counting, rename plans and the snapshot filter, each pure and tested.
- **`server/`:** adds two rename routes and one publication setting.
- **`web/`:** adds `CareerHistoryWorkspace`, shown by HomeCenter when history has no
  focused role, and extends `WorkspaceTimeline`. RoleView swaps its tabs for cards
  in Home's `.home-ws-body` grid.

**Tech Stack:** TypeScript, Hono + node:sqlite, React 19, vitest + jsdom
(`useRealApp` in `web/src/test/app-fetch.ts`).

**Spec:** `docs/superpowers/specs/2026-12-16-career-history-workspace-design.md`

## Global Constraints

- **Logic lives in `core/`**, not in routes or React screens.
- **CRUD stays together:** anything addable is readable, changeable and removable,
  with the same fields to add and change.
- **Layout:** Home's measures. Side column `var(--home-ws-side)` (330px), 12px gaps,
  white cards on `#f5f3f0`, 13–14px type. The columns stack under 900px of
  container width.
- **Clicking a role** anywhere on Career History opens its page, through the
  existing `onOpenRole` / `onSelectRole`.
- **No new role data.** Counts read the existing fields.
- **`hiddenGroups` holds `careerGroupKey` values.** It defaults to `[]`, and older
  saves read as `[]`.
- **Commits** are made as Sory Kaba with the no-reply address, carry the
  Co-Authored-By line, and name no other product.
- **Tests run one file at a time**, giving slow web tests `15_000`.

## Review Focus

1. **Group names that differ only in case or spacing** ("care", "Care "): moving,
   renaming and hiding treat them as one group. Pinned in Tasks 2 and 3.
2. **A role leaves a hidden group:** it shows on the published page again. Pinned
   in Task 3.
3. **A kind with no roles** (0 internships): the caption leaves that kind out
   instead of saying "0 internships". Pinned in Task 1.
4. **Renaming an organization to a name another organization already uses:** the
   two merge; nothing errors. Pinned in Task 2.
5. **A search result or glance asks for a tab that's now a card** (`focusRequest
   {kind:"tab", id:"colleagues"}`): that card is scrolled to and focused. Pinned in
   Task 6.

---

### Task 1: Overview counts in core

**Files:**
- Create: `core/career-overview.ts`, `core/career-overview.test.ts`

**Interfaces:**
- Produces:
  - `careerOverview(roles: WorkMapRole[], now?: Date): { tenure: string; jobs: number; internships: number; schools: number; organizations: number; cities: number }`
    - `tenure` and `cities` come from `presentCareerHistoryStats`.
    - `organizations` counts distinct names, trimmed and case-insensitive, ignoring "".
  - `overviewGroups(roles: WorkMapRole[]): Array<{ key: string; label: string; roleIds: string[] }>`
    - One entry per `careerGroupKey`, labelled as `laneLabelOf` labels it, in
      first-start order. Roles with no group come last, under key `""` and label
      "No group".
  - `overviewOrganizations(roles: WorkMapRole[]): Array<{ name: string; roleIds: string[]; start: string; end: string | null }>`
    - Grouped case-insensitively, keeping the first spelling.
    - `end` is `null` when any of its roles is current.

- [ ] **Step 1: Write the failing tests** in `core/career-overview.test.ts`.
  - "counts jobs, internships and schools": 2 jobs, 1 internship, 1 school gives
    `{jobs:2, internships:1, schools:1}`.
  - "counts each organization once": "Penn Medicine" and " penn medicine" give
    `organizations: 1`.
  - "groups roles by group, then the ones with none":
    `overviewGroups([{careerGroup:"Care"},{careerGroup:"care "},{careerGroup:""}])`
    has keys `["care", ""]`, and the first entry has 2 roleIds.
  - "an organization with a current role has no end": `end` is `null`.
- [ ] **Step 2:** Run `pnpm vitest run core/career-overview.test.ts`. Expected: FAIL,
  because the module is missing.
- [ ] **Step 3:** Implement the three functions in `core/career-overview.ts`.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit "Count what Career History's overview shows, in core".

### Task 2: Rename a group or an organization across roles

**Files:**
- Modify: `core/career-groups.ts` (add `planGroupRename`)
- Create: `core/organization-rename.ts`, `core/organization-rename.test.ts`
- Modify: `core/career-groups.test.ts` (or create it if missing), `server/app.ts`,
  `server/work-map.ts`
- Create: `server/role-renames.test.ts`

**Interfaces:**
- Produces:
  - `planGroupRename(roles: Array<{id:string;careerGroup:string}>, from: string, to: string): { ok: true; changes: Array<{id:string; careerGroup:string}> } | { ok: false; error: "name-required" | "same-name" | "name-taken" | "not-found" }`
    - Roles match `from` by `careerGroupKey`.
    - `to` is tidied with `prepareCareerGroup`.
    - It returns `name-taken` when another group already has `to`'s key, and
      `same-name` when the tidied `to` equals the current spelling.
    - A case-only change ("care" to "Care") is allowed.
  - `planOrganizationRename(roles: Array<{id:string;organization:string}>, from: string, to: string): { ok: true; changes: Array<{id:string; organization:string}> } | { ok: false; error: "name-required" | "same-name" | "not-found" }`
    - Matching is trimmed and case-insensitive. Renaming onto an existing name
      merges the two.
  - Routes, each returning `{ roles: WorkMapRole[] }` (all roles) on 200, or
    `{ error }` on 400 or 404:
    - `POST /api/work-map/groups/rename` with body `{from, to}`
    - `POST /api/work-map/organizations/rename` with body `{from, to}`
  - Each route applies the change in one transaction and records the field edit on
    each role, as `updateWorkMapRole` does.
  - The group route also renames a matching key in the publication settings'
    `hiddenGroups` (Task 3 adds the field; until then the route leaves the settings
    alone).

- [ ] **Step 1: Write the failing core tests.**
  - `planGroupRename`:
    - renames every role in the group, matching "care" and "Care ";
    - refuses a name another group has (`name-taken`);
    - allows a case-only change;
    - refuses an empty name (`name-required`).
  - `planOrganizationRename`:
    - renames across roles;
    - merges into an existing name;
    - refuses an unknown `from` (`not-found`).
- [ ] **Step 2:** Run both core test files. Expected: FAIL.
- [ ] **Step 3:** Implement the plans.
- [ ] **Step 4:** Run them again. Expected: PASS.
- [ ] **Step 5: Write the failing server tests** in `server/role-renames.test.ts`,
  using `career-groups.test.ts`'s `setup()` pattern.
  - "renames a group on all its roles": both roles read `careerGroup: "Nursing"`,
    and each has a new edit.
  - "renames an organization on all its roles".
  - "refuses a group name already in use": 400, with `{error:"name-taken"}`.
- [ ] **Step 6:** Run `pnpm vitest run server/role-renames.test.ts`. Expected: FAIL (404).
- [ ] **Step 7:** Add the routes in `server/app.ts` and the apply functions in
  `server/work-map.ts`.
- [ ] **Step 8:** Run it again. Expected: PASS.
- [ ] **Step 9:** Commit "Rename a group or an organization on every role that has it".

### Task 3: Hide a group from the published page

**Files:**
- Modify: `core/work-map.ts` (the `WorkMapPublicationSettings.hiddenGroups?: string[]`
  type and the `buildWorkMapSnapshot` filter), `server/work-map.ts`
  (`readWorkMapSettings`, `saveWorkMapSettings`), and the group rename from Task 2
- Test: `server/hidden-groups.test.ts`

**Interfaces:**
- Consumes: `careerGroupKey` and `planGroupRename` from Task 2.
- Produces:
  - Settings now carry `hiddenGroups: string[]`. On save, each entry is mapped
    through `careerGroupKey`, non-text and empty values are dropped, and
    duplicates are removed.
  - `buildWorkMapSnapshot` drops roles where
    `hiddenGroups.includes(careerGroupKey(role.careerGroup))`. Roles with no group
    are never dropped.

- [ ] **Step 1: Write the failing tests.**
  - "a hidden group's roles are left off the page": publish with
    `hiddenGroups:["Food"]`; the snapshot from `/api/work-map/preview` (or the
    route `career-page.test.ts` uses) has no Line Cook role.
  - "a role moved out of a hidden group shows again": PUT the role with
    `careerGroup:""`; Line Cook is back.
  - "older settings read as no hidden groups": a row without the field gives
    `hiddenGroups: []`.
  - "renaming a hidden group keeps it hidden": rename Food to Kitchen;
    `hiddenGroups` is `["kitchen"]`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run it, `server/career-page.test.ts` and
  `server/map-settings.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit "Let a group stay off the published page".

### Task 4: Timeline: dim by kind, drag to regroup, and the page eye

**Files:**
- Modify: `web/src/WorkspaceTimeline.tsx`, `web/src/home-workspace.css`
- Test: `web/src/WorkspaceTimeline.test.tsx`

**Interfaces:**
- Produces new optional props on `WorkspaceTimeline`. Home passes none of them, so
  Home is unchanged.
  - `dimmed?: (role: WorkMapRole) => boolean`: matching bars get `is-dimmed`.
  - `onMoveToGroup?: (roleId: string, group: string) => void`: bars become
    `draggable`.
    - Dropping on a group lane calls it with that lane's label.
    - Dropping on the Work or School lane calls it with `""`.
    - Dropping on the bar's own lane does nothing.
  - `hiddenOnPage?: string[]` (group keys) and
    `onTogglePage?: (groupKey: string) => void`:
    - Each group lane gets a button labelled "Hide <label> from your page" or
      "Show <label> on your page", with `aria-pressed` when the group is hidden.
    - A hidden lane gets `is-off-page`.

- [ ] **Step 1: Write the failing tests.**
  - "dims bars the filter leaves out".
  - "drops a bar on another group's lane": fire `dragStart` on the bar, then
    `dragOver` and `drop` on the lane. `onMoveToGroup` is called with
    `("r1","Care")`.
  - "the eye hides a group from your page": clicking it calls `onTogglePage("food")`.
  - "Home's timeline has no eye": rendered without the props, there is no
    "from your page" button.
- [ ] **Step 2:** Run `pnpm vitest run web/src/WorkspaceTimeline.test.tsx`.
  Expected: FAIL.
- [ ] **Step 3:** Implement. The lane element carries `data-lane-key` and
  `data-lane-group`. Drag uses native HTML5 events with `dataTransfer` holding the
  role id.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit "Timeline can dim by kind, regroup by dragging, and hide a group from your page".

### Task 5: Career History's own page

**Files:**
- Create: `web/src/CareerHistoryWorkspace.tsx`, `web/src/career-history-workspace.css`
- Modify: `web/src/HomeCenter.tsx`
- Test: `web/src/CareerHistoryWorkspace.test.tsx`

**Interfaces:**
- Consumes: Task 1's functions, Task 2's routes, Task 3's settings field, Task 4's
  props, `homeNextSteps`, and `CareerMap`.
- Produces:
  - `CareerHistoryWorkspace({ roles, now, settings, onOpenRole: (id: string) => void, onOpenMap: () => void, onRolesChanged: () => void })`.
  - HomeCenter renders it in place of `HomeWorkspace` when `roleView && !focus &&
    roles.length > 0`.
  - Layout: `.home-ws-body` with `.home-ws-main` (the Overview card and the finish
    line) and `.home-ws-side` (the Map card).
  - Caption text: `${tenure} working · ${jobs} jobs, ${internships} internships and
    ${schools} schools · ${organizations} organizations · ${cities} cities`.
    - It says "job", "internship" or "school" in the singular for 1.
    - Kinds with 0 roles are left out, and the list is joined with "," and "and".
    - The job, internship and school counts are `button`s with `aria-pressed`.
    - "Show all" appears while a filter is on.
  - The view switch is a `radiogroup` labelled "Overview view", holding
    Timeline, Groups and Organizations.
  - Groups view rows:
    - "Rename" turns into an input; Enter calls the group rename route.
    - "Hide from page" / "Show on page" saves the settings with the changed
      `hiddenGroups`, through `PUT /api/work-map/settings`, sending the current
      `updatedAt`.
    - Each role's "Move to" `select` lists the groups, "No group" and
      "New group…". Choosing a group PUTs the role with its basics and the new
      `careerGroup`. "New group…" asks for a name in an inline input.
  - Organizations view rows: "Rename" calls the organization rename route.
  - Finish line: "N things to finish in your record", with Show. Each step's label
    is a button that calls `onOpenRole(step.roleId)`.
  - Map card:
    - A "Map" heading and "N cities".
    - `CareerMap` with `onSelect={onOpenRole}`, the kind filter applied to its
      roles, and `viewKey="career-history"`.
    - An "Open the map" button that calls `onOpenMap`.

- [ ] **Step 1: Write the failing tests** with `useRealApp` and a seeded job,
  internship, school and two Care roles.
  - "shows the overview instead of Home on Career History": the "Overview" heading
    is there and there is no "Schedule" heading. 15_000.
  - "filters to jobs from the caption": pressing the jobs button dims the school
    bar and sets `aria-pressed`.
  - "leaves a kind with no roles out of the caption".
  - "renames a group from the Groups view": the roles read the new group after the
    refresh.
  - "moves a role to another group".
  - "hides a group from your page": the saved settings have `hiddenGroups`
    `["care"]`.
  - "renames an organization".
  - "opens a role from a things-to-finish line": `onOpenRole` is called with that
    role's id.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the component and the HomeCenter switch.
- [ ] **Step 4:** Run it, then `HomeWorkspace.test.tsx` and `HomeOne.test.tsx`.
  Expected: PASS, and Home is unchanged.
- [ ] **Step 5:** Commit "Career History gets its own page: an overview to work in, with the map beside it".

### Task 6: A job's page as a workspace

**Files:**
- Modify: `web/src/RoleView.tsx`, `web/src/role-view.css`, `web/src/RoleView.test.tsx`

**Interfaces:**
- Produces:
  - The banner, the names row and the glance stay as they are.
  - The tablist goes. In its place, a `.home-ws-body` holds:
    - **Main column:** sections headed "Achievements", "Description" and
      "Photos & events". The Description card holds today's Overview story and
      `RoleReflectionSection`.
    - **Side column:**
      - a "Map" section with `CareerMap` (`roles=[role]`, `selectedId=role.id`,
        `viewKey="role-view"`, about 160px tall);
      - "Colleagues" (`RolePeople`), "Documents" (`RoleDocuments`) and "Places"
        (`RolePlaces`);
      - for jobs, "Setup" and "Pay & benefits", each folded to a row with an
        "Open" button (`aria-expanded`). Pay keeps its lock icon labelled "Only
        you see this".
  - Each card is a `section` with `id={`${role.id}-card-${tab}`}` and
    `tabIndex={-1}`.
  - `openTab(id)` now scrolls that card into view and focuses it, unfolding Setup or
    Pay. Every caller stays the same.

- [ ] **Step 1: Rewrite the failing tests** in `RoleView.test.tsx`, replacing the
  arrow-key tab test.
  - "shows a job's parts together": the Achievements, Description, Photos & events,
    Colleagues, Documents and Places headings are all present at once, and there
    is no `tab` role.
  - "a request for a tab focuses its card": render with
    `focusRequest={{kind:"tab", id:"colleagues", nonce:1}}`; the document's active
    element is the Colleagues section.
  - "Pay opens in place and stays marked as yours alone".
  - Keep the two existing non-tab tests.
- [ ] **Step 2:** Run `pnpm vitest run web/src/RoleView.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run it, `RoleScrollbar.test.tsx`, and every test file that renders
  a role page (`grep -l "role-view\|Achievements" web/src/*.test.tsx`), one at a
  time. Expected: PASS. Fix the tests that clicked a tab to use the card's heading.
- [ ] **Step 5:** Commit "A job's page lays its parts out as cards beside its map".

### Task 7: Tour, typecheck, and a look in the app

**Files:**
- Modify (only if an anchor moved): `web/src/WelcomeTour.tsx` and its steps

- [ ] **Step 1:** `grep -n "career-history\|role-view-tabs" web/src/WelcomeTour*.tsx`.
  Fix any step that pointed at a removed element.
- [ ] **Step 2:** Run `pnpm -r typecheck` (or the repo's typecheck script).
  Expected: clean.
- [ ] **Step 3:** In the running dev app, open Career History with no role, then
  with a role, at 1280 × 800 and at full screen. Check the empty, one-role and
  many-role states (docs/audit.md).
- [ ] **Step 4:** Commit any fixes.
