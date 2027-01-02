# Home panels and spacing (part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home's four cards become panels: rounded cards with one 8px gap everywhere, a header with fold, fill and close, and one scroll area each. Every choice is remembered, and closed panels come back from the View menu.

**Architecture:**
- A small state model in `core/home-panels.ts`: which panels are folded, closed and filled, and the operations on them.
- A store in `web/src/home-panels-store.ts` keeps that state in localStorage and shares it through `useSyncExternalStore`, so the top bar's View menu and Home see the same state.
- `HomePanel.tsx` draws the header and body. Each card renders itself inside it when Home passes `panel` controls.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, `@astryxdesign/core`, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md` (Part 1). Approved prototype: `web/prototypes/home-workspace/index.html`.

## Global Constraints

- The top bar keeps its design. Part 1 adds nothing to the bar except items in its existing View menu.
- The sidebar keeps its design.
- Next steps keep today's rows, ⋯ menu and set-aside footer.
- No new dependencies.
- The tour's anchors stay: `data-tour="overview"` on the timeline and `data-tour="schedule"` on Schedule.
- Management logic lives in `core/`, not in React screens.
- What the occupant chooses is remembered (AGENTS.md).
- One gap: `8px` between panels, between columns, around the workspace's edge and below the top bar.
- Panels: `10px` corners, a `1px solid #ececef` line, and the shadow `0 1px 2px rgb(13 52 94 / 5%)`.

## Ruling recorded here

- The spec puts ＋ (add a panel) in the top bar in part 5. Part 1 still needs a way to bring back a closed panel, and the bar's design must not change. So the existing View menu lists each closed panel ("Show Schedule") and "Reset Home's panels". Part 5 adds ＋ beside it.

## Review Focus

1. **A panel closed, then the page reloaded:** it stays closed, and View shows "Show <name>". Pinned in Task 3.
2. **Filling a panel, then pressing Escape while typing in a field inside it (Activity's search):** Escape should restore the layout only when focus is not in a text field. A search box keeps its own Escape. Pinned in Task 2.
3. **Every panel closed:** Home shows one line, "All of Home's panels are closed. Bring them back from View.", instead of a blank page. Pinned in Task 3.
4. **Storage unavailable or holding garbage:** the defaults are used and nothing throws. Pinned in Task 1 (`readHomePanels`) and Task 2 (the store's try/catch).
5. **A filled panel that is then closed:** the layout returns to normal, not to an empty filled area. Pinned in Task 1.

---

### Task 1: The panel state model in core

**Files:**
- Create: `core/home-panels.ts`
- Test: `core/home-panels.test.ts`

**Interfaces:**
- Produces:
  - `export type HomePanelId = "timeline" | "steps" | "schedule" | "activity";`
  - `export const HOME_PANELS: readonly HomePanelId[]` = `["timeline", "steps", "schedule", "activity"]` (display order)
  - `export const HOME_PANEL_NAMES: Record<HomePanelId, string>` = `{ timeline: "Timeline", steps: "Next steps", schedule: "Schedule", activity: "Activity" }`
  - `export type HomePanelsState = { folded: HomePanelId[]; closed: HomePanelId[]; filled: HomePanelId | null };`
  - `export const DEFAULT_HOME_PANELS: HomePanelsState` = `{ folded: [], closed: [], filled: null }`
  - `export function readHomePanels(raw: unknown): HomePanelsState`: keeps only known ids, no duplicates. Any other shape gives the default.
  - `export function toggleFold(state, id): HomePanelsState`
  - `export function fillPanel(state, id: HomePanelId | null): HomePanelsState`: filling a folded panel also unfolds it. `null` restores.
  - `export function closePanel(state, id): HomePanelsState`: also clears `filled` when it was that panel.
  - `export function showPanel(state, id): HomePanelsState`
  - `export function isChanged(state): boolean`: true when anything differs from the default.

- [ ] **Step 1: Write the failing tests** in `core/home-panels.test.ts`:
  - `readHomePanels("x")`, `readHomePanels(null)` and `readHomePanels({ folded: ["nope", 3] })` each equal `DEFAULT_HOME_PANELS`, except that the last keeps `folded: []`.
  - `readHomePanels({ folded: ["schedule", "schedule"], closed: ["activity"], filled: "timeline" })` equals `{ folded: ["schedule"], closed: ["activity"], filled: "timeline" }`.
  - `toggleFold` adds and then removes `"steps"`.
  - `fillPanel({ ...DEFAULT_HOME_PANELS, folded: ["activity"] }, "activity")` gives `{ folded: [], closed: [], filled: "activity" }`.
  - `closePanel({ ...DEFAULT_HOME_PANELS, filled: "schedule" }, "schedule")` gives `{ folded: [], closed: ["schedule"], filled: null }`.
  - `showPanel` removes the id from `closed`.
  - `isChanged(DEFAULT_HOME_PANELS)` is false. `isChanged` of a state with one fold is true.
- [ ] **Step 2: Run** `pnpm vitest run core/home-panels.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `core/home-panels.ts` with the signatures above. Every operation returns a new object and leaves its input unchanged.
- [ ] **Step 4: Run** `pnpm vitest run core/home-panels.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `core/home-panels.ts core/home-panels.test.ts`: "Home's panels can be folded, filled, closed and shown again, in core".

### Task 2: The store and the HomePanel component

**Files:**
- Create: `web/src/home-panels-store.ts`, `web/src/HomePanel.tsx`
- Modify: `web/src/home-workspace.css` (panel and spacing rules)
- Test: `web/src/HomePanel.test.tsx`

**Interfaces:**
- Consumes: Task 1's types and operations.
- Produces:
  - `useHomePanels(): [HomePanelsState, (change: (s: HomePanelsState) => HomePanelsState) => void]`, in `home-panels-store.ts`.
    - Storage key `"docier:home-panels"`.
    - Reads go through `readHomePanels`. Writes store JSON, or remove the key when `!isChanged`.
    - Both read and write sit in try/catch; without storage, state lives for the session.
    - Subscribers in the same window are notified on every change.
  - `export type PanelControls = { id: HomePanelId; folded: boolean; filled: boolean; onFold: () => void; onFill: () => void; onClose: () => void };`
  - `HomePanel(props: { title: string; titleId?: string; panel?: PanelControls; tools?: ReactNode; className?: string; tour?: string; ariaLabel?: string; children: ReactNode })`, which renders:
    - `<section className="home-panel ..." aria-label|aria-labelledby data-tour>`;
    - `<header className="home-panel-head">` holding: a fold button (`ChevronDown`, `aria-expanded={!folded}`, `aria-label={"Fold " + title}`, or `"Unfold " + title` when folded), `<h2 className="home-ws-title">`, `{tools}`, a fill button (`Maximize2` / `Minimize2`, `aria-label` "Fill the space" or "Restore", `aria-pressed={filled}`) and a close button (`X`, `aria-label={"Close " + title}`);
    - `<div className="home-panel-body">`, not rendered when folded.
  - Double-clicking the title calls `onFill`.
  - Without `panel`, only the title and tools render, so the cards keep working where they're used outside Home.

- [ ] **Step 1: Write the failing tests** in `web/src/HomePanel.test.tsx` (render `HomePanel` with controls from `useHomePanels` inside a tiny harness):
  - Clicking "Fold Schedule" hides the body text and sets `aria-expanded="false"`. Remounting the harness keeps it folded, because localStorage key `docier:home-panels` holds `{"folded":["schedule"],...}`.
  - Clicking "Fill the space" sets `aria-pressed="true"`. Pressing Escape on `document.body` restores it.
  - Pressing Escape while focus is in an `<input type="search">` inside the body does **not** restore.
  - Double-clicking the heading fills.
  - Clicking "Close Schedule" calls `onClose` once.
  - With `localStorage.setItem("docier:home-panels", "{bad")`, the harness renders unfolded.
- [ ] **Step 2: Run** `pnpm vitest run web/src/HomePanel.test.tsx`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** the store, `HomePanel`, and the CSS in `home-workspace.css`:
  - `.home-panel` uses the Global Constraints corner, line and shadow, a white background, and `display: flex; flex-direction: column; min-width: 0; min-height: 0`.
  - `.home-panel-head` is `display: flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 6px 0 4px; border-bottom: 1px solid #f0ebe2`, with no border when folded.
  - Its icon buttons are 24×24, `#6b6b72`, and turn `#f0f0f2` on hover.
  - `.home-panel-body` has `padding: 0.75rem 1rem; min-height: 0`.
  - The Escape handler is one `keydown` listener on `document`, added only while the panel is filled. It ignores events whose target is an `input`, `textarea`, `select` or `[contenteditable]`.
- [ ] **Step 4: Run** `pnpm vitest run web/src/HomePanel.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit**: "A panel frame for Home: fold, fill and close, remembered".

### Task 3: Home's cards become panels

**Files:**
- Modify:
  - `web/src/HomeWorkspace.tsx`
  - `web/src/WorkspaceTimeline.tsx`, `web/src/WorkspaceSteps.tsx`, `web/src/ScheduleCard.tsx`, `web/src/ActivityCard.tsx` (each takes `panel?: PanelControls` and renders inside `HomePanel`)
  - `web/src/home-workspace.css`, `web/src/activity-card.css`, `web/src/schedule-card.css`
- Test: `web/src/HomeWorkspace.test.tsx` (new `describe("Home's panels")`)

**Interfaces:**
- Consumes: `useHomePanels`, `HomePanel`, `PanelControls`, `HOME_PANEL_NAMES`.
- Produces: nothing new for later parts beyond the `panel` prop on the four cards.

- [ ] **Step 1: Write the failing tests** in `HomeWorkspace.test.tsx` (use the file's `twoJobs()` and `showHome()`):
  - Each of the regions "Career timeline", "Next steps", "Schedule" and "Activity" has buttons "Fold …", "Fill the space" and "Close …".
  - Closing Schedule removes the "Schedule" region. After `cleanup()` and `showHome()` again, it is still gone.
  - Closing all four shows "All of Home's panels are closed. Bring them back from View."
  - Filling Activity hides the other three regions. "Restore" brings them back.
  - `data-tour="overview"` is still on the timeline region and `data-tour="schedule"` on the Schedule region.
- [ ] **Step 2: Run** `pnpm vitest run web/src/HomeWorkspace.test.tsx`. Expected: the new tests FAIL, and the existing ones still pass.
- [ ] **Step 3: Implement.**
  - Each card swaps its outer `<section className="home-ws-card …">` and `<h2>` for `<HomePanel title=… tools=… panel=… tour=…>`, keeping its existing aria label and `className`. What sat in the card's header beside the title moves into `tools`: the Timeline's range control and lane toggles, Next steps' count and "Show all", and Schedule's hours and Add.
  - `HomeWorkspace` builds `PanelControls` for each id from `useHomePanels`. It leaves out closed panels and any column left empty.
  - When `filled` is set, it renders only that panel, as `.home-ws-filled` (full height of the workspace).
  - Spacing in `home-workspace.css`: `.home-workspace { padding: 8px; gap: 8px }` and `.home-ws-body, .home-ws-main, .home-ws-side { gap: 8px }`. `.home-ws-card`'s padding moves to `.home-panel-body`.
  - One scroll area: a filled panel's body is `flex: 1; overflow: auto`. Activity's body is `display: flex; flex-direction: column; overflow: hidden`, so only `.activity-list` scrolls.
- [ ] **Step 4: Run** `pnpm vitest run web/src` and `pnpm exec tsc -p . --noEmit`. Expected: PASS, with no type errors.
- [ ] **Step 5: Commit**: "Home's cards are panels with one gap, and fold, fill and close".

### Task 4: View brings closed panels back

**Files:**
- Modify: `web/src/HomeBar.tsx` (the `app:view` items only)
- Test: `web/src/HomeWorkspace.test.tsx`

**Interfaces:**
- Consumes: `useHomePanels`, `showPanel`, `isChanged`, `DEFAULT_HOME_PANELS`, `HOME_PANELS`, `HOME_PANEL_NAMES`.

- [ ] **Step 1: Write the failing test:** close Activity. Open the top bar's "View" menu, which shows "Show Activity". Clicking it brings the "Activity" region back. With nothing changed, View has no "Reset Home's panels". After folding a panel, it does, and clicking it unfolds the panel.
- [ ] **Step 2: Run** `pnpm vitest run web/src/HomeWorkspace.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement:** after the existing View items, add a separator, one `{ label: "Show " + HOME_PANEL_NAMES[id], run }` per closed panel in `HOME_PANELS` order, and `{ label: "Reset Home's panels", run }` when `isChanged(state)`. Add nothing when neither applies.
- [ ] **Step 4: Run** `pnpm vitest run web/src` and `pnpm exec tsc -p . --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit**: "View brings back Home's closed panels and resets them".

## Finishing

- Run `pnpm test` (whole suite) and `pnpm build`.
- Open Home in the browser pane at `http://127.0.0.1:5173` with the user's dev app, viewing only. Check:
  - the 8px gaps, including below the top bar;
  - fold, fill with Escape, and close with View;
  - that Activity scrolls once.
- Push the branch with the prototype rounds, and open a pull request stacked on `feat/career-history-workspace`.
