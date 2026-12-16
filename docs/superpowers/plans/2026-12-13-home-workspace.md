# Home Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Home's overview of same-weight boxes with a workspace. A header strip names the role you're in now. A timeline with a toolbar draws one lane per career group. Next steps become rows with a reason each. A detail panel on the right shows the role you pick.

**Architecture:** The facts, the lane layout, the default role and the next steps (with their reasons) move into `core/`. Four new web components draw them: `WorkspaceHeader`, `WorkspaceTimeline`, `WorkspaceSteps` and `RoleInspector`. `HomeWorkspace` composes the four, and it replaces the story branch of `HomeCenter.tsx`. The Map stage, the role view, the empty first-day start and the assistant column stay as they are. The public preview (`CareerPreviewCenter.tsx`) keeps using `StoryTimeline` and `storyFeed`, which stay in `HomeCenter.tsx`.

**Tech Stack:** TypeScript, React, `@astryxdesign/core`, lucide-react icons, vitest (jsdom, `useRealApp` from `web/src/test/app-fetch.ts`). pnpm.

**Spec:** `docs/superpowers/specs/2026-12-13-home-workspace-design.md`, section "Change 2: Home as a workspace". Groups (Change 1) are in `main`: `WorkMapRole.careerGroup` and `core/career-groups.ts` (`careerGroupKey`, `careerGroupsInUse`).

## Global Constraints

- Management logic lives in `core/` (AGENTS.md). Lane packing, ranges, ordering and colours, the default role, the header facts and the next-step reasons are all `core/`.
- No new dependencies. Use the existing colours: navy `#0d345e`, navy-2 `#2d5e91`, tan `#ead8b4`, gold `#a78b71`, work area `#f5f3f0`. Use the Geist font.
- Type scale: body text 13 px, section titles 14 px, the header's role 15 px. Numbers use `font-variant-numeric: tabular-nums`.
- Sections sit on raised white surfaces with a soft shadow, on the tinted work area, not in outlined boxes.
- Selecting a role on Home is Home's own. It never calls `onSelectRole` or sets `focusJobId`. It's kept in memory and resets on reload.
- The detail panel only reads. Its "+ Add", "Edit" and "Open in Career History" open the role in Career History.
- Keep the welcome tour's anchors: `data-tour="overview"` on the header strip and the timeline, `data-tour="map"` on the panel's Place section, and `data-tour="start"` unchanged on the empty state.
- Keep these working: `HomeOne.test.tsx`'s Next steps behaviour and labels, the region named "Career timeline", "Show all N" / "Show fewer", and "Put X on the map" placing roles in one click.
- Commits are made as Sory Kaba with the no-reply address. Messages are plain sentences ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, and name no other product.

## Review Focus

1. **Roles with no start date** must not break the timeline. They are left out of the lanes and counted in the "N roles without dates" pill. Pinned in Task 1 (`undated`) and Task 3.
2. **No current role**: the header reads "Last: …" and the panel opens on the most recently ended role. **Several current roles**: the most recently started one, plus "and N more current". Pinned in Task 1 (`nowLine`).
3. **A narrow center** (a small window, or the assistant column open): the panel moves under the timeline and nothing overflows sideways. Pinned in Task 5's running-app check at 1024 × 640, and by the container query.
4. **Hiding every lane, or a range with no roles in it**, shows "No roles in this view.", not an empty box. Pinned in Task 3.
5. **Keyboard**: Tab reaches the timeline, the arrow keys move between bars, Enter selects. The panel's buttons have names. Pinned in Task 3 and Task 4.

---

### Task 1: The workspace's facts and timeline layout, in core

**Files:**
- Create: `core/home-workspace.ts`, and export its names from `core/index.ts`.
- Test: `core/home-workspace.test.ts`

**Interfaces:**
- Consumes: `WorkMapRole`, `careerGroupKey`, `presentCareerHistoryStats`, `careerMonth`.
- Produces:
  - `workspaceFacts(roles: WorkMapRole[], now?: Date): { jobs: number; schools: number; tenure: string; places: number }`
    - `jobs` counts `kind === "job"` and `schools` counts `kind === "school"`.
    - `tenure` is `presentCareerHistoryStats(roles).tenure`.
    - `places` counts roles with a location that has finite latitude and longitude.
  - `roleHasMapPlace(role: Pick<WorkMapRole, "locations">): boolean`. This is the place test. It moves here from `HomeCenter.tsx`, which imports it from now on.
  - `nowLine(roles: WorkMapRole[]): { role: WorkMapRole; current: boolean; moreCurrent: number } | null`
    - With current roles, it's the one with the latest `startDate`, and `moreCurrent` is the count of the others.
    - With none, it's the role with the latest `endDate` (falling back to `startDate`), with `current: false`.
    - `null` when there are no roles.
  - `defaultInspectorRoleId(roles: WorkMapRole[]): string | null`, which is `nowLine(roles)?.role.id ?? null`.
  - `type TimelineRange = "5y" | "10y" | "all"`.
  - `type TimelineLane = { key: string; label: string; kind: "group" | "work" | "school"; color: string; rows: TimelineBar[][] }`.
  - `type TimelineBar = { roleId: string; start: number; end: number; current: boolean; school: boolean }`. `start` and `end` are month indexes, `year * 12 + month0`.
  - `workspaceTimeline(roles: WorkMapRole[], options: { now: Date; range: TimelineRange; hidden?: string[] }): { lanes: TimelineLane[]; allLanes: Array<{ key: string; label: string; color: string }>; first: number; last: number; undated: string[] }`.

**Rules for `workspaceTimeline`:**
- A role whose `startDate` gives no month goes in `undated` (its id) and gets no bar.
- `end` is the current month for current roles, and otherwise the end month or else the start month. An end before the start becomes the start.
- **Lane key.** `"group:" + careerGroupKey(role.careerGroup)` when the role has a group (`laneKeyOf(role)`). Otherwise `"work"` for job and internship, and `"school"` for school.
- **Lane label.** The group's spelling on its most recently started role (as `careerGroupsInUse` spells it), or else "Work" or "School".
- **Lane order.** Group lanes first, latest `max(end)` first, with ties broken by label A to Z. Then Work, then School.
- **Lane colour.** Group lanes take the palette `["#0d345e", "#ead8b4", "#8fa98a", "#64748b", "#7c5a7a"]` in lane order, repeating. Work is `#2d5e91` and School is `#a78b71`. `allLanes` lists every lane, in order, with its colour, whatever is hidden.
- **Hidden.** `hidden` lists lane keys left out of `lanes`. Colours don't shift when a lane is hidden, because they come from `allLanes` order.
- **Range window.** `"5y"` starts at the current month minus 59, and `"10y"` at the current month minus 119. `"all"` starts in January of the earliest bar's year. A bar that ends before the window is dropped. A bar that starts before it is clipped to the window's start.
- **Bounds.** `first` is the window's start. `last` is the larger of the current month and the latest end, plus 1.
- **Packing.** Inside a lane, bars sorted by start go into the first row whose last bar ends before this one starts, or else a new row.

- [ ] **Step 1: Write the failing tests** in `core/home-workspace.test.ts`. Use a `role(over: Partial<WorkMapRole>)` fixture in the style of `core/role-history.test.ts`, and `now = new Date(2026, 11, 1)`.

```ts
it("counts jobs, schools and places", () => {
  expect(workspaceFacts([role({ kind: "job" }), role({ kind: "school" }), role({ kind: "internship", locations: [placed] })]))
    .toMatchObject({ jobs: 1, schools: 1, places: 1 });
});
it("names the latest-started current role, and how many others are current", () => {
  const line = nowLine([role({ id: "a", isCurrent: true, startDate: "2021-05-01" }), role({ id: "b", isCurrent: true, startDate: "2016-01-01" })]);
  expect(line).toMatchObject({ role: { id: "a" }, current: true, moreCurrent: 1 });
});
it("falls back to the last role ended when none is current", () => {
  expect(nowLine([role({ id: "old", endDate: "2019-01-01" }), role({ id: "late", endDate: "2023-06-01" })])).toMatchObject({ role: { id: "late" }, current: false });
  expect(nowLine([])).toBeNull();
});
it("puts each group in its own lane, newest activity first, then Work, then School", () => {
  const t = workspaceTimeline([
    role({ id: "care", careerGroup: "Care", startDate: "2014-01-01", endDate: "2017-01-01" }),
    role({ id: "tech", careerGroup: "Technical", startDate: "2021-05-01", isCurrent: true }),
    role({ id: "tech2", careerGroup: "technical", startDate: "2019-01-01", endDate: "2021-01-01" }),
    role({ id: "free", startDate: "2012-01-01", endDate: "2013-01-01" }),
    role({ id: "uni", kind: "school", startDate: "2010-09-01", endDate: "2012-06-01" }),
  ], { now, range: "all" });
  expect(t.lanes.map((lane) => [lane.label, lane.kind])).toEqual([["Technical", "group"], ["Care", "group"], ["Work", "work"], ["School", "school"]]);
  expect(t.lanes[0].color).toBe("#0d345e");
  expect(t.lanes[3].color).toBe("#a78b71");
});
it("packs overlapping roles of one lane into rows", () => {
  const t = workspaceTimeline([
    role({ id: "a", startDate: "2020-01-01", endDate: "2022-01-01" }),
    role({ id: "b", startDate: "2021-01-01", endDate: "2021-06-01" }),
    role({ id: "c", startDate: "2022-06-01", endDate: "2023-01-01" }),
  ], { now, range: "all" });
  expect(t.lanes[0].rows.map((row) => row.map((bar) => bar.roleId))).toEqual([["a", "c"], ["b"]]);
});
it("keeps roles without a start date out of the lanes", () => {
  const t = workspaceTimeline([role({ id: "x", startDate: "" }), role({ id: "y", startDate: "2020-01-01" })], { now, range: "all" });
  expect(t.undated).toEqual(["x"]);
  expect(t.lanes.flatMap((lane) => lane.rows.flat()).map((bar) => bar.roleId)).toEqual(["y"]);
});
it("shows the last five years, clipping roles that began earlier", () => {
  const t = workspaceTimeline([role({ id: "old", startDate: "2010-01-01", endDate: "2012-01-01" }), role({ id: "long", startDate: "2015-01-01", isCurrent: true })], { now, range: "5y" });
  expect(t.first).toBe(2026 * 12 + 11 - 59);
  expect(t.lanes.flatMap((lane) => lane.rows.flat()).map((bar) => [bar.roleId, bar.start])).toEqual([["long", t.first]]);
});
it("leaves hidden lanes out without changing the others' colours", () => {
  const roles = [role({ id: "a", careerGroup: "Care", startDate: "2020-01-01", isCurrent: true }), role({ id: "b", careerGroup: "Tech", startDate: "2019-01-01", endDate: "2020-01-01" })];
  const shown = workspaceTimeline(roles, { now, range: "all", hidden: [laneKeyOf(roles[0]!)] });
  expect(shown.lanes.map((lane) => [lane.label, lane.color])).toEqual([["Tech", "#ead8b4"]]);
  expect(shown.allLanes).toHaveLength(2);
});
```

- [ ] **Step 2: Run the tests and see them fail.** Run `pnpm vitest run core/home-workspace.test.ts`. Expected: FAIL, because the module isn't found.
- [ ] **Step 3: Implement `core/home-workspace.ts`** with the signatures and rules above. Move `roleHasPlace` out of `HomeCenter.tsx` as `roleHasMapPlace`, and import it there.
- [ ] **Step 4: Run the tests and the typecheck.** Run `pnpm vitest run core/home-workspace.test.ts && pnpm typecheck`. Expected: PASS, with no type errors.
- [ ] **Step 5: Commit.** Message: "Home's facts and timeline lanes, by the groups you name, are worked out in one place."

### Task 2: Next steps with a reason each, in core

**Files:**
- Create: `core/home-next-steps.ts`, and export it from `core/index.ts`.
- Modify: `web/src/HomeCenter.tsx`. `storyMissing` and its `StoryGap` type move out. `storyFeed` calls `homeNextSteps` for `missing`, so the public preview is unchanged.
- Test: `core/home-next-steps.test.ts`, and the existing `web/src/HomeOne.test.tsx`, unchanged, as the regression check.

**Interfaces:**
- Consumes: `rolesToConfirmCurrent`, `rolesToPlace`, `roleCoverPhoto`, and `roleHasMapPlace` from Task 1.
- Produces:
  - `type HomeNextStepKind = "current" | "story" | "map" | "workplace" | "skills" | "photo" | "milestones"`.
  - `type HomeNextStep = { kind: HomeNextStepKind; label: string; reason: string; roleId: string; place?: boolean }`.
  - `homeNextSteps(roles: WorkMapRole[], unknownPlaces?: string[]): HomeNextStep[]`. The labels, order and `place` flag are today's `storyMissing` exactly. `unknownPlaceKey` moves with it.

**The reason line, as fixed copy** ("Month Year" is `formatMonthYear` of the first role's start; "one" is when exactly one role lacks it):
- current: "Marked as ongoing since {Month Year}."
- story, one: "Nothing written yet about what you did there." Several: "Nothing written yet about what you did in these roles."
- map, one: "Its place is written down, so one click finds it." Several: "Their places are written down, so one click finds them."
- workplace: "Without a workplace it isn't on your map." (one) / "Without a workplace they aren't on your map." (several)
- skills: "No skills listed yet."
- photo: "No photo yet."
- milestones: "No milestones yet, like a promotion or a first project."

- [ ] **Step 1: Write the failing tests.** Cover each kind's label and reason, one and several. "Marked as ongoing since March 2016." for a role started 2016-03 that `rolesToConfirmCurrent` picks up (use the fixture that the existing `rolesToConfirmCurrent` test uses). An `unknownPlaces` key turns "map" into "workplace".
- [ ] **Step 2: Run them and see them fail.** Run `pnpm vitest run core/home-next-steps.test.ts`. Expected: FAIL.
- [ ] **Step 3: Move the logic and add the reasons.** `HomeCenter.tsx` imports `homeNextSteps` and `unknownPlaceKey` from core.
- [ ] **Step 4: Run the tests.** Run `pnpm vitest run core/home-next-steps.test.ts web/src/HomeOne.test.tsx web/src/CareerPreviewCenter.test.tsx && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: "Each next step on Home says why it's there."

### Task 3: The timeline with its toolbar

**Files:**
- Create: `web/src/WorkspaceTimeline.tsx` and `web/src/home-workspace.css` (the stylesheet for Tasks 3 to 5).
- Test: `web/src/WorkspaceTimeline.test.tsx`

**Interfaces:**
- Consumes: `workspaceTimeline`, `TimelineRange` and `TimelineLane` from Task 1.
- Produces: `WorkspaceTimeline({ roles, now, selectedId, onSelect }: { roles: WorkMapRole[]; now: Date; selectedId: string | null; onSelect: (id: string) => void })`.

**What it draws:**
- `<section aria-label="Career timeline" data-tour="overview">`, a raised surface.
- **Toolbar**, left to right:
  - The title "Timeline" (an `h2`).
  - A `SegmentedControl` labelled "Range" with *5 years* · *10 years* · *All*, defaulting to All.
  - One toggle button per lane in `allLanes`: `aria-pressed`, a colour swatch, and the lane's label. Pressing it hides or shows the lane.
  - When `undated` isn't empty, a warning pill button "{N} role(s) without dates" that calls `onSelect(undated[0])`.
- **Lanes:**
  - A lane label column (120 px) beside its rows, which are 22 px tall.
  - Bars are absolutely positioned, by percentage of `last - first`.
  - Each bar shows the organization, or the title, or "Role". Its title and `aria-label` are "Title · Organization · {formatHistoryPeriod}".
  - Current bars fade at the right end.
  - A school bar has a dashed outline in its lane colour, on a white fill.
  - The selected bar has a 2 px navy ring and `aria-current="true"`.
- **Now line:** a dashed orange (`#d97706`) vertical line at the current month, labelled "Now".
- **Axis:** about 6 year marks, as `StoryTimeline` spaces them.
- **Nothing to show:** when no bar is visible, the text "No roles in this view."
- **Keyboard:** the bars are a roving-tabindex group. Only the selected bar, or else the first, has `tabIndex=0`. ArrowRight and ArrowDown move to the next bar in time order, ArrowLeft and ArrowUp to the previous one. Enter and Space call `onSelect`. Clicking calls `onSelect`.

- [ ] **Step 1: Write the failing tests:**
  - "draws a lane per group with the roles in it": render with three grouped roles, then expect lane labels and bars named by `aria-label`.
  - "selects a role on click and with the keyboard": click a bar and expect `onSelect(id)`. Focus a bar, press ArrowRight then Enter, and expect `onSelect` with the next role's id.
  - "hides a lane with its toggle": press the "Care" toggle and expect Care's bar to be gone.
  - "narrows to five years": choose "5 years" and expect a 2010 role's bar to be gone.
  - "says when nothing is in view": hide every lane, and expect "No roles in this view."
  - "offers the roles without dates": with one undated role, expect "1 role without dates", and a click calls `onSelect` with its id.
- [ ] **Step 2: Run them and see them fail.** Run `pnpm vitest run web/src/WorkspaceTimeline.test.tsx`. Expected: FAIL, because the module isn't found.
- [ ] **Step 3: Build the component and its CSS.**
- [ ] **Step 4: Run the tests.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** Message: "Home's timeline draws a lane for each of your groups, with a range, lane toggles and a pill for roles without dates."

### Task 4: The detail panel, and opening a role at a section

**Files:**
- Create: `web/src/RoleInspector.tsx`
- Modify:
  - `web/src/RoleView.tsx`: `RoleFocusRequest.kind` gains `"settings"`, whose `id` is a `RoleSettingsPanel`. The focus effect at line ~110 opens settings on that panel.
  - `core/role-search.ts`: `RoleSearchTarget` gains `{ tab: "overview" | "achievements" }` and `{ settings: "basics" }`.
  - `web/src/Home.tsx`: `openSearchRole` maps `{ settings }` to `{ kind: "settings", id, nonce }`. `HomeCenter` gets a new prop, `onOpenRole={(id, target) => openSearchRole(id, target)}`.
- Test: `web/src/RoleInspector.test.tsx`, plus a case in an existing RoleView test that a `"settings"` request opens role settings on Basics.

**Interfaces:**
- Consumes: `roleHasMapPlace` (Task 1), `formatHistoryPeriod`, `tenureMonths`, `formatTenureMonths`, `CareerMap`.
- Produces: `RoleInspector({ role, laneLabel, settings, onOpen, onOpenMap }: { role: WorkMapRole; laneLabel: string; settings: MapSettings | null; onOpen: (target?: RoleSearchTarget) => void; onOpenMap: () => void })`. `onOpen()` with no target opens the role in Career History. `onOpenMap` opens Home's full Map stage (`chooseStage("map")` in `HomeCenter`).

**What it draws** (`<aside aria-label="Selected role">`, about 330 px wide, a raised surface):
- A small label: the lane label, then " · Job", " · Internship" or " · School".
- The title as an `h2` (or else the organization, or else "Role"), with the organization under it.
- A definition list:
  - Dates: `formatHistoryPeriod`.
  - Length: `formatTenureMonths(tenureMonths(...))`, with " and counting" added when current. The row is left out when the length is empty.
  - Place: `locationLabel`, or else the first location's address, or else "Not set".
- **Highlights** (an `h3`): up to 3 achievements. If there are none, "No highlights yet. What did you do here that you're proud of?" A "+ Add" button calls `onOpen({ tab: "achievements" })`.
- **Place** (an `h3`, with `data-tour="map"` on the section):
  - With a map place: a 140 px `CareerMap` with `roles={[role]}`, `fitMode="pin"`, `viewKey="home-inspector"` and `fitKey={role.id}`, plus an "Edit" button and an "Open map" button (`onOpenMap`). Without one: "This role has no place yet." and a "+ Add" button. Both call `onOpen({ tab: "overview" })`.
- **Footer:** "Open in Career History" (`onOpen()`) and an icon button "Edit role" (`onOpen({ settings: "basics" })`).

- [ ] **Step 1: Write the failing tests:**
  - "shows the role's dates, length and place".
  - "invites highlights when there are none, and opens the role at Achievements" (expect `onOpen` with `{ tab: "achievements" }`).
  - "offers a place when there is none" (expect "This role has no place yet." and `onOpen` with `{ tab: "overview" }`).
  - "opens the role and its settings" (expect `onOpen()` and `onOpen({ settings: "basics" })`).
  - "opens the full map from Place" (a role with a map place, so "Open map" calls `onOpenMap`).
  - In the RoleView test: "a settings request opens role settings on Basics".
- [ ] **Step 2: Run them and see them fail.** Run `pnpm vitest run web/src/RoleInspector.test.tsx web/src/RoleView.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Build `RoleInspector` and the open-at-section plumbing.**
- [ ] **Step 4: Run the tests and the typecheck.** Same command, then `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: "A panel shows the role you pick, and opens it in Career History where you add to it."

### Task 5: Home as a workspace

**Files:**
- Create:
  - `web/src/HomeWorkspace.tsx`, which composes the parts.
  - `web/src/WorkspaceHeader.tsx`.
  - `web/src/WorkspaceSteps.tsx`, today's `NextSteps` moved out and drawn as rows.
- Modify:
  - `web/src/HomeCenter.tsx`: the `story.roles > 0` branch renders `<HomeWorkspace … />`. The stat articles, the Highlights card, the map card and `NextSteps` go. The `onStart` type gains `"internship"`.
  - `web/src/Home.tsx`: `addRequest`'s kind becomes `CareerHistorySectionKey`.
  - `core/first-run.ts`: the overview step's text.
  - `web/src/home-workspace.css`.
- Test: `web/src/HomeWorkspace.test.tsx`. Update `HomeOne.test.tsx` only where a name has changed: none is planned, since the "Next steps" and "Career timeline" regions and the step buttons keep their names.

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: `HomeWorkspace({ roles, now, settings, onStart, onOpenRole, onOpenMap, onPlaced })`.

**Layout and behaviour:**
- **Header** (`data-tour="overview"`, one row, white):
  - "Now" as a small label, then "Title · Organization" at 15 px.
  - With `moreCurrent > 0`, a link button "and N more current" that calls `onOpenRole` with no target, for the first other current role. With `nowLine.current === false`, the label reads "Last" instead of "Now".
  - Pills from `workspaceFacts`: "{jobs} jobs", "{tenure} working", "{places} places", "{schools} schools". A pill whose count is 0 is left out, except jobs.
  - On the right: "Import resume" (`onStart("import")`), and "Add role" (primary), which opens a menu of Job, Internship and School that calls `onStart(kind)`.
- **Body:** a two-column grid, the main column and the 330 px inspector.
  - The main column holds `WorkspaceTimeline` then `WorkspaceSteps`.
  - `selectedId` is state in `HomeWorkspace`, starting at `defaultInspectorRoleId(roles)`. It goes back to the default if the selected role disappears.
- **Steps:** `WorkspaceSteps` keeps `NextSteps`'s behaviour, labels, "Show all N" / "Show fewer", the place lookup and its status note. Each row is `<li>` holding a 28 px icon tile (the kind's lucide icon), the label, the reason under it in grey, and the step's action on the right. The action is the same button `NextSteps` had, so its accessible name is the label.
- **Narrow:** `.home-workspace { container-type: inline-size }`. `@container (max-width: 900px)` puts the inspector under the main column, at full width.
- **Tour:** the overview step's body becomes "The role you're in now, a timeline of your groups, what to add next, and the role you pick." Run `core/first-run.test.ts` after the change.

- [ ] **Step 1: Write the failing tests** in `web/src/HomeWorkspace.test.tsx`, rendering `Home` as `HomeOne.test.tsx` does:
  - "names the current role in the header": expect "Now" and "Registered Nurse · Penn Medicine".
  - "opens on the current role and switches when a bar is picked": the panel's `h2` shows the current role, then clicking another bar changes it. `window.location.hash` stays at Home.
  - "each next step says why": expect "No skills listed yet." in the Next steps region.
  - "adds a role from the header": "Add role", then "School", opens the "New school" dialog.
- [ ] **Step 2: Run them and see them fail.** Run `pnpm vitest run web/src/HomeWorkspace.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Build the header, the steps and the workspace, and swap them into `HomeCenter`.** Remove the CSS for the dropped stat, highlights and map card rules from `home-center.css`, but only where nothing else uses them (`grep` each class before deleting it).
- [ ] **Step 4: Run the tests and the whole suite.** Run `pnpm typecheck && pnpm test`. Expected: no type errors, and every test passes. If timeouts show up while the machine is busy, re-run the failing files alone before judging them.
- [ ] **Step 5: Commit.** Message: "Home becomes a workspace: the role you're in, your timeline by group, next steps with reasons, and a panel for the role you pick."

### Finish: check it in the running app

- [ ] Run a throwaway copy of Docier on its own data, with five or more roles across two groups, an ungrouped job, a school and an undated role. Check it at 1024 × 640, at 1280 × 800 and full size, with the assistant column open and closed:
  - The panel moves under the timeline when the window is narrow.
  - Nothing scrolls sideways.
  - The tour's first step highlights the header and the timeline.
  - The empty first-day start still shows for an empty career.
  - There are no console errors.
