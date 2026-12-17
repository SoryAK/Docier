# Moving panels and layouts (part 5a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home's panels can be moved: drag one by its title to stack it with another as tabs, put it above or below another, make a new column, or keep it on a bottom strip. A gold outline shows where it lands. Every move can be undone from a note or with Ctrl+Z, and Home remembers the layout.

**Architecture:**
- `core/workspace-layout.ts` holds the layout model and every operation on it:
  - the model: columns of groups, a group being one panel or several as tabs, plus a bottom strip;
  - the operations: move, stack, split, new column, bottom, close, show, fold, fill and select a tab;
  - reading a stored layout, and turning part 1's stored state into a layout.
- `web/src/home-panels-store.ts` keeps Home's layout in localStorage and keeps an undo history.
- `HomeWorkspace.tsx` renders columns and groups from the layout. `HomePanel.tsx` gains tabs, a drag handle and a Move menu.
- A new `WorkspaceDrop.tsx` finds the drop target under the pointer and draws the gold outline.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, `@astryxdesign/core` (`DropdownMenu`), lucide-react. Dragging uses the browser's own drag and drop.

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md` (Part 5). Approved prototype: `web/prototypes/home-workspace/index.html` (round 5). Its `place()`, `clean()` and `commit()`/`undo()` are the behaviour to match.

## Part 5 in slices

Part 5 is large, so it lands as four pull requests, each stacked on the one before. This plan covers 5a. Each later slice gets its own plan when it starts.

| Slice | What | Branch |
|---|---|---|
| 5a | The layout model; move, stack, split, new column and bottom strip by drag and by a Move menu; undo note and Ctrl+Z; Home keeps its layout | `feat/workspace-layouts` |
| 5b | Resize columns and stacked panels by dragging the gap; Fit to content (the default) or Fill the column | next |
| 5c | The top bar's workspace controls: ＋ add a panel, the sidebar, bottom panel (Ctrl+J) and chat toggles, and the Layout menu (default, saved layouts, Reset) | next |
| 5d | Career History and a job's page use the same workspace, each with its own layout | next |

## Global Constraints

- No new dependencies. That rules out a docking library; the workspace is our own.
- The top bar keeps its design. 5a adds nothing to the bar. The View menu keeps "Show <panel>" for closed panels and "Reset Home's panels".
- The sidebar keeps its design.
- Next steps keep today's rows, ⋯ menu and set-aside footer.
- The tour's anchors stay on their panels (`data-tour="overview"`, `data-tour="schedule"` and the rest).
- Management logic lives in `core/`. React renders the layout and stores it.
- What the occupant chooses is remembered (AGENTS.md). Where Schedule has been stepped to is the one thing that starts fresh.
- One gap, `8px`, between panels, columns and the bottom strip.
- The drop outline is gold: `2px solid #cd9f5b` on `rgb(205 159 91 / 14%)`, with a dark label saying where the panel goes.

## Rulings recorded here

1. **The model follows the prototype:**
   - The layout is `{ columns: [{ id, groups }], bottom: group | null, filled: groupId | null }`.
   - A group is `{ id, tabs: PanelId[], active, folded }`.
   - Column widths and group sizes come in 5b.
2. **Folding is per group**, as in the prototype. Part 1 folded per panel, so a stored folded panel becomes its group folded.
3. **Part 1's stored state is read once.**
   - `docier:home-panels` (`{folded, closed, filled}`) becomes the default layout with the closed panels left out, the folds applied and the fill kept.
   - It is then written under the new key `docier:workspace:home`, and the old key is removed.
4. **A closed panel is any panel in no group.** "Show <panel>" puts it back where the default layout has it: the same column as its default, at the end. If that column is gone, it goes at the end of the last column.
5. **The default layout is today's Home:**
   - the main column holds Timeline, then Next steps;
   - the side column holds Schedule, then Activity;
   - there is no bottom strip.

   The prototype's Default hid Timeline in the bottom strip, but the app's Home shows it at the top today. Moving it is the occupant's choice.
6. **Next steps with nothing in it** still takes no room. A group whose only panel can't show is left out of the render, not out of the layout.
7. **Moving by keyboard:**
   - Each panel's header gets a grip button before its title, named "Move <panel>".
   - Dragging the grip or the title moves the panel. Clicking the grip, or pressing Enter on it, opens a Move menu (`DropdownMenu`) that lists the same targets a drag offers:
     - "Stack with <panel>";
     - "Above <panel>" and "Below <panel>";
     - "New column on the left" and "New column on the right";
     - "Bottom strip".

     This is "drag by keyboard where the kit allows".
8. **Tabs:**
   - In a group with several panels, the header shows a tab per panel (`role="tablist"`), and each tab has its own ✕.
   - Only the active panel's body and toolbar show. The others stay mounted and hidden, so what was typed in them survives.
9. **Undo:**
   - Every move, close, show, fold and fill goes on an undo history of the last 40 layouts.
   - A note ("Moved Schedule", "Closed Activity") shows for 4 seconds with Undo.
   - Ctrl+Z (⌘Z on Mac) undoes, unless focus is in a text field.
   - Folding shows no note, but it can still be undone.
   - The history lasts while Home is open.

## Review Focus

1. **Dragging a panel onto its own group, or a lone panel above or below itself:** nothing changes and nothing goes on the undo history. Pinned in Task 1 (`place` returns the same layout).
2. **The last panel of a column moved away:** the empty column goes, unless it is the only column. Pinned in Task 1 (`clean`).
3. **A stored layout naming a panel twice, an unknown panel, or no columns:**
   - an unknown panel is dropped;
   - a panel named twice keeps its first place;
   - no columns falls back to the default.

   Pinned in Task 1 (`readLayout`).
4. **Ctrl+Z while typing in Activity's search, or in a form:** the field's own undo runs and the layout stays. Pinned in Task 3.
5. **A filled panel that is moved into a stack, or closed:**
   - moved into a stack, the fill follows its group;
   - closed, the fill ends.

   Pinned in Task 1.

---

### Task 1: The layout model in core

**Files:**
- Create: `core/workspace-layout.ts`, `core/workspace-layout.test.ts`
- Modify: `core/home-panels.ts`, which keeps `HomePanelId`, `HOME_PANELS` and `HOME_PANEL_NAMES`; its state functions move to the layout
- Modify: `core/home-panels.test.ts`

**Interfaces (produces):**

```ts
export type PanelGroup<P extends string> = { id: string; tabs: P[]; active: P; folded: boolean };
export type WorkspaceLayout<P extends string> = { columns: { id: string; groups: PanelGroup<P>[] }[]; bottom: PanelGroup<P> | null; filled: string | null };
export type DropTarget =
  | { type: "tab"; group: string }
  | { type: "split"; group: string; where: "before" | "after" }
  | { type: "column"; index: number }
  | { type: "bottom" };
export function place<P extends string>(layout: WorkspaceLayout<P>, panel: P, target: DropTarget, makeId: () => string): WorkspaceLayout<P>;
export function closePanel<P>(layout, panel: P): WorkspaceLayout<P>;
export function showPanel<P>(layout, panel: P, defaults: WorkspaceLayout<P>, makeId): WorkspaceLayout<P>;
export function toggleFold<P>(layout, groupId: string): WorkspaceLayout<P>;
export function fillGroup<P>(layout, groupId: string | null): WorkspaceLayout<P>;
export function selectTab<P>(layout, groupId: string, panel: P): WorkspaceLayout<P>;
export function groupOf<P>(layout, panel: P): PanelGroup<P> | null;
export function openPanels<P>(layout): P[];
export function closedPanels<P>(layout, all: readonly P[]): P[];
export function moveTargets<P>(layout, panel: P): Array<{ target: DropTarget; label: string }>;  // label uses names
export function readLayout<P>(raw: unknown, all: readonly P[], defaults: WorkspaceLayout<P>): WorkspaceLayout<P>;
export function sameLayout<P>(a, b): boolean;
```

In `core/home-panels.ts`:

```ts
export const DEFAULT_HOME_LAYOUT: WorkspaceLayout<HomePanelId>; // ids "main", "side", "g-timeline", "g-steps", "g-schedule", "g-activity"
export function fromPanelsState(raw: unknown): WorkspaceLayout<HomePanelId> | null; // part 1's {folded, closed, filled}
```

- [ ] **Step 1: Write the failing tests** in `core/workspace-layout.test.ts`. Each `it` below is one test:
  - `place` "tab": Schedule onto Activity's group gives one group `["activity","schedule"]` with Schedule active and unfolded. Schedule's old group goes.
  - `place` "split" `after` Timeline: Activity becomes its own group after Timeline in the main column. The side column keeps Schedule.
  - `place` "column" at index 0: a new first column holding the panel. Index 2 puts it on the right.
  - `place` "bottom": puts the panel on the bottom strip, or stacks it there as a tab when the strip already has a group.
  - Nothing changes, and the same object is returned (`toBe`), for:
    - a lone panel split before or after its own group;
    - a panel dropped as a tab onto its own group, apart from making it active;
    - a panel on the bottom strip dropped on the bottom strip.
  - Moving the last panel out of a column removes the column. With one column left, it stays even when empty.
  - `closePanel`:
    - removes the panel, and its group if empty;
    - a tab's group keeps its other tabs and makes the first active;
    - closing the filled group ends the fill.
  - `fillGroup` then `place` "tab" onto another group: `filled` becomes the receiving group's id.
  - `showPanel`:
    - Schedule goes back to the end of the side column;
    - with the side column gone, it goes to the end of the last column;
    - an open panel is unchanged.
  - `toggleFold` and `selectTab` change only that group.
  - `moveTargets` for Schedule in the default layout, in this order:
    - "Stack with Timeline", "Above Timeline", "Below Timeline";
    - "Stack with Next steps", "Above Next steps", "Below Next steps";
    - "Stack with Activity", "Above Activity", "Below Activity";
    - "New column on the left", "New column on the right", "Bottom strip".

    Its own group isn't offered. It takes a `names` record.
  - `readLayout`:
    - garbage, `null` or no columns gives the defaults;
    - an unknown panel is dropped;
    - a panel named twice keeps its first place;
    - an `active` that isn't in the tabs becomes the first tab;
    - a `filled` id that names no group becomes null.
  - `fromPanelsState({ folded: ["schedule"], closed: ["timeline"], filled: "activity" })` gives the default layout:
    - without Timeline's group;
    - with Schedule's group folded;
    - `filled: "g-activity"`.

    `fromPanelsState` of garbage gives null.

- [ ] **Step 2: Run them and watch them fail**

Run: `pnpm exec vitest run core/workspace-layout.test.ts core/home-panels.test.ts`
Expected: FAIL, `place is not a function`.

- [ ] **Step 3: Implement** `core/workspace-layout.ts`. The operations return new objects and never change their input. They follow the prototype's `place()` and `clean()`: take the panel out, drop empty groups and empty columns (keeping at least one column), keep `active` among the tabs, and clear a `filled` that names no group. Then trim `core/home-panels.ts` to the panel names, `DEFAULT_HOME_LAYOUT` and `fromPanelsState`, and rewrite `core/home-panels.test.ts` for them.

- [ ] **Step 4: Run the tests and watch them pass.** Same command. Expected: PASS.

- [ ] **Step 5: Commit** `core/workspace-layout.ts`, its test, `core/home-panels.ts` and its test.

### Task 2: Home renders the layout, with tabs, a Move menu and dragging

**Files:**
- Modify: `web/src/home-panels-store.ts`:
  - key `docier:workspace:home`;
  - reads `docier:home-panels` once (ruling 3);
  - keeps an undo history;
  - `useHomeLayout()` returns `{ layout, change(fn, note?), undo, canUndo, note }`.
- Modify: `web/src/HomeWorkspace.tsx`: renders `layout.columns` and `layout.bottom`, one `HomePanel` per open panel. A group's hidden tabs are rendered hidden.
- Modify: `web/src/HomePanel.tsx`:
  - `PanelControls` gains `tabs?: { id; title; onSelect; onClose }[]`, `moveTargets: { label; run }[]` and `onDragStart(panel)`;
  - the grip button is a `DropdownMenu` trigger, `aria-label` "Move <title>";
  - the title and the grip are `draggable`.
- Create: `web/src/WorkspaceDrop.tsx`. While a drag is on, it lays drop zones over the workspace:
  - a group's header is "tab";
  - the top or bottom third of a group is "split";
  - the left or right 24px of the workspace, and the gap between columns, is "column";
  - a 28px strip along the bottom is "bottom".

  The zone under the pointer gets the gold outline and a label such as "Stack with Activity". Dropping calls `change(place(...), "Moved <panel>")`.
- Modify: `web/src/HomeBar.tsx`. The View menu's "Show <panel>" uses `closedPanels` and `showPanel`; Reset uses `DEFAULT_HOME_LAYOUT`.
- Modify: `web/src/home-workspace.css`:
  - columns are a flex row with an 8px gap;
  - the bottom strip goes under them;
  - styles for the drop outline and the tabs.
- Tests: `web/src/HomeWorkspace.test.tsx`, `web/src/HomePanel.test.tsx`, `web/src/HomeBar.test.tsx` (wherever the View menu is tested).

- [ ] **Step 1: Write the failing tests:**
  - "moves Schedule into a stack with Activity from its Move menu":
    - open "Move Schedule" and choose "Stack with Activity";
    - a tablist holds tabs "Activity" and "Schedule", with Schedule selected;
    - Schedule's toolbar shows, and Activity's body is hidden;
    - clicking the "Activity" tab shows Activity.
  - "puts Activity below Timeline": after the move, Timeline, Activity and Next steps are in one column. Check the order of the region names in that column.
  - "makes a new column, and keeps the layout after Home opens again": a new column on the left with Schedule. `cleanup()` and render again, and the layout is the same.
  - "drops a dragged panel where the outline shows":
    - `fireEvent.dragStart` on Schedule's title, then `dragOver` the Activity header zone;
    - a status shows "Stack with Activity";
    - `drop` gives the stack.
  - "reads Home's panels kept before layouts": set `docier:home-panels` to `{"closed":["timeline"],"folded":["schedule"]}`. There is no Timeline, Schedule is folded, and the old key is gone.
  - "View → Show Timeline puts it back where it was": it goes back at the end of the main column.

- [ ] **Step 2: Run them and watch them fail**

Run: `pnpm exec vitest run web/src/HomeWorkspace.test.tsx web/src/HomePanel.test.tsx --testTimeout=30000`
Expected: FAIL, no "Move Schedule" button.

- [ ] **Step 3: Implement** the store, the render, the grip and Move menu, the tabs, the drop zones and the View menu change. The existing part 1 tests for fold, fill, close, Escape and "All of Home's panels are closed" must keep passing, rewritten only where they read the old storage key.

- [ ] **Step 4: Run the Home tests and watch them pass.**

Run: `pnpm exec vitest run web/src/HomeWorkspace.test.tsx web/src/HomePanel.test.tsx web/src/HomeBar.test.tsx --testTimeout=30000`
Expected: PASS.

- [ ] **Step 5: Commit.**

### Task 3: Undo note and Ctrl+Z

**Files:**
- Modify: `web/src/HomeWorkspace.tsx`, which renders the note (`role="status"`, with the text and an "Undo" button). It shows for 4 seconds after a change that has a note.
- Modify: `web/src/home-panels-store.ts`, which already has the history from Task 2. Fold changes pass no note.
- Tests: `web/src/HomeWorkspace.test.tsx`.

- [ ] **Step 1: Write the failing tests:**
  - "shows Moved Schedule with Undo, and Undo puts it back": after the move, Undo is clicked, and Schedule is in the side column again with no tablist.
  - "Ctrl+Z undoes a close": close Activity, press Control+z on the page body, and Activity is back.
  - "Ctrl+Z in Activity's search box leaves the layout": move Schedule, type in Activity's search, press Control+z there, and the stack is still there.
  - "folding can be undone, without a note": fold Schedule, there is no status note, Ctrl+Z, and Schedule is unfolded.

- [ ] **Step 2: Run and watch them fail.** Same command as Task 2 Step 4. Expected: FAIL, no "Undo" button.

- [ ] **Step 3: Implement.** The Ctrl+Z listener goes on `window` and skips inputs, textareas, selects and contentEditable. A handled event is `preventDefault`ed.

- [ ] **Step 4: Run and watch them pass.** Expected: PASS.

- [ ] **Step 5: Commit.**

### Task 4: Check, review, push

- [ ] Run `pnpm exec tsc -p . --noEmit`. Expected: no output.
- [ ] Run the suite as chained pieces with `pnpm exec vitest run --shard=i/4` for i = 1..4, one after another. Expected: every piece exits 0. A piece that times out is rerun file by file.
- [ ] Run `pnpm build`. Expected: exit 0.
- [ ] Check in the browser on the test copy (127.0.0.1:5174):
  - drag Schedule onto Activity's title and see the gold outline, then the tabs;
  - drag it back to the side column;
  - make a new column;
  - put Timeline on the bottom strip;
  - press Ctrl+Z;
  - reload, and the layout stays.
- [ ] Run a fresh opus review of the branch. Fix the Important findings test-first.
- [ ] Push `feat/workspace-layouts` and open a PR on `feat/schedule-filter`.

## After the browser check and the review

**Rulings changed while building:**

- **Ruling 7, the grip.**
  - The grip sits in the 8px gap at the header's left edge and shows on hover and keyboard focus, so Schedule's toolbar keeps one line.
  - Only the title (or a tab) drags. The grip only opens the Move menu, because the kit opens a menu on a mouse press, and a drag from the grip left it open.
- **Ruling 8, tabs.** A stack's tabs have no ✕ of their own. The header's ✕ closes the shown tab, so no two buttons share a name.
  - Left, Right, Home and End move between tabs.
  - The keyboard follows the shown tab.
- **Columns.**
  - The main column stretches.
  - Each other column keeps the side width (360px) but gives some back when the row runs short, down to 240px.
  - Sizes you drag yourself come in 5b.

**Fixed after the review, each test-first:**

- a filled panel in a side column took only 360px;
- a filled panel on the bottom strip didn't fill;
- dragging by the grip left the Move menu open;
- keyboard users couldn't switch tabs;
- a drop at a lone panel's own column edge counted as a move;
- a dragged panel typed its id into a search box it was dropped on.

**Deferred minors:**

- A panel moved into another group remounts, so what was typed in it is lost (Activity's search, for one).
- A filled Activity may scroll its panel body as well as its list.
- The note's Undo does nothing once another window has changed the layout.
- Stored columns with the same id aren't renamed.
- Migration:
  - it reads storage on every snapshot;
  - a failed write still removes the old key;
  - a later write of the old key by an old build would be read again after Reset.
- On narrow widths the main column keeps a 360px basis.
- A folded group has no above or below zones.
- "Show" from View while a panel fills shows nothing new.
- The Move menu offers Next steps while it is empty and hidden.
