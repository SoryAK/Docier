# Home Top Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home loses its title row; Add and Requests become circles in the top bar that open into labelled menu buttons; Import moves to an Upload icon in the avatar row; Add is also in search and on a shortcut.

**Architecture:** One new bar control, `BarPillMenu`, carries the circle-to-pill behaviour and its menu, and is used twice in `HomeBar` (Add, Requests). `Home.tsx` owns the actions (start an add, open a Requests tab, open the resume import, open restore) and hands them to `HomeBar`, `AccountMenu` and `HomeSearch`. `WorkspaceHeader` is deleted.

**Tech Stack:** React 19, Vite, vitest + jsdom + Testing Library, lucide-react icons, plain CSS in `web/src/*.css`.

**Spec:** `docs/superpowers/specs/2026-12-15-home-topbar-design.md`

**Branch:** `feat/home-topbar`, cut from `feat/home-calendar-menu` at 1646be7 (which holds the spec).

## Global Constraints

- Circles are 22px inside a 30px hit area. Add: white fill, the bar's border colour, navy "+". Requests: navy fill, white "Rq".
- Both widen **to the right**, in the row (no absolute positioning), so a widening Add pushes Requests along.
- Widening waits 150ms after the pointer enters and holds 150ms after it leaves. Keyboard focus widens at once. Open menu ⇒ stays wide.
- Below 768px wide (the bar's existing narrow breakpoint) both stay circles.
- Accessible names: "Add", "Requests", or "Requests, N waiting on you". Tooltips say the same.
- Add menu items, in order: Job, Internship, School. Each calls the existing add path (`CareerHistorySectionKey` `"job" | "internship" | "school"`): Career History opens with that kind's add form — the same form used to change a role.
- Requests menu items, in order: New request, Sent, Received, History → `RequestsTab` `"new" | "sent" | "received" | "history"`.
- The waiting count shows on the circle and inside the pill ("Rq Requests 2 ▾"); over 9 shows "9+".
- Import: lucide `Upload` icon beside the settings gear, tooltip and menu heading "Import".
- Logic stays out of routes; nothing here needs `core/` changes.
- Commit as Sory Kaba with the GitHub no-reply address; plain-sentence messages; never commit `.superpowers/` or `.claude/`.
- Run each test file on its own (`pnpm vitest run <file>`); this machine is slow.

## Rulings made while planning (the spec allowed these calls)

- **Import menu has two items, not three.** Home's resume import (`ResumeImport`) already loads saved roles and compares each resume against them, then applies updates (`/api/resumes/apply`). "Update from a newer resume" would open the same window, so it is folded into "Read a resume…", whose menu line says "Adds new roles and updates saved ones". Items: **Read a resume…**, **Restore a backup…**.
- **Shortcut is Alt+N (⌥N on Mac), not Ctrl N.** In the browser build Ctrl N opens a new browser window and a page cannot take it. Match on `event.code === "KeyN"` with `altKey` and no Ctrl/Meta/Shift, so ⌥N's typed character on Mac does not matter. Skipped when focus is in a text field or a dialog is open.
- **Home keeps a hidden page title.** The visible h1 "Home" goes with the row, but the page keeps an h1 "Home" for screen readers (the project's existing visually-hidden class, or `.sr-only` if none exists).

## Review Focus

1. A pointer sweeping across the bar toward search must not open Add or push Requests (enter then leave within 150ms ⇒ never wide).
2. Escape in either menu closes it and returns focus to its circle; a click outside closes it.
3. The waiting badge must survive the pill: 0 waiting ⇒ no badge and name "Requests"; 3 waiting ⇒ "3" visible and name "Requests, 3 waiting on you".
4. Alt+N typed while editing a text field must not open the Add menu.
5. Home with no roles still shows its "Read a resume" start choice with no header above it.

Each line has its test in the task that owns the code.

---

### Task 1: `BarPillMenu`, the circle that opens into a menu button

**Files:**
- Create: `web/src/BarPillMenu.tsx`, `web/src/bar-pill-menu.css`
- Test: `web/src/BarPillMenu.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export type BarPillItem = { label: string; hint?: string; run: () => void };
  export function BarPillMenu(props: {
    name: string;              // accessible name and tooltip, e.g. "Add" or "Requests, 2 waiting on you"
    mark: ReactNode;           // what the circle shows: "+" or "Rq"
    label: string;             // text added in the pill: "Add" / "Requests"
    tone: "plain" | "navy";
    badge?: number;            // shown when > 0; "9+" above 9
    heading?: string;          // optional menu heading
    items: BarPillItem[];
    openRequest?: number;      // each increase opens the menu and focuses its first item
  }): JSX.Element
  ```
- Markup: a wrapper `span.bar-pill` with `data-wide="true|false"`, `data-tone`; a `button` with `aria-haspopup="menu"`, `aria-expanded`; when open, a `div role="menu" aria-label={label}` of `button role="menuitem"`s.

- [ ] **Step 1: Write the failing tests** in `BarPillMenu.test.tsx` (render the component alone; `vi.useFakeTimers()` for timing tests):
  - `"is a circle at rest and widens 150ms after the pointer arrives"`: hover the button; at 149ms `data-wide` is `"false"`; at 150ms `"true"`.
  - `"does not widen when the pointer only passes over"`: pointer enter, advance 100ms, pointer leave, advance 500ms ⇒ `data-wide` stayed `"false"` throughout.
  - `"holds wide for 150ms after the pointer leaves"`.
  - `"widens at once on keyboard focus"`: `fireEvent.focus` on the button ⇒ `"true"` with no timer advance.
  - `"opens its menu on click and runs an item"`: click ⇒ `getByRole("menu", { name: "Add" })`, items in order; click "School" ⇒ its `run` called once, menu gone.
  - `"stays wide while its menu is open"`: open, pointer leave, advance 500ms ⇒ `"true"`.
  - `"closes on Escape and returns focus to the circle"` and `"closes on a click outside"`.
  - `"moves through items with the arrow keys"`: ArrowDown from the first item focuses the second; ArrowUp from the first wraps to the last.
  - `"shows a badge"`: `badge={0}` ⇒ no badge text; `badge={3}` ⇒ "3"; `badge={12}` ⇒ "9+".
  - `"opens when openRequest goes up"`: rerender with `openRequest` 0 → 1 ⇒ menu open, first item focused.
  - `"names the button and gives it a tooltip"`: `getByRole("button", { name: "Requests, 2 waiting on you" })` has `title` equal to the same.

- [ ] **Step 2: Run** `pnpm vitest run web/src/BarPillMenu.test.tsx`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `BarPillMenu`.** Hover timing with one `setTimeout` ref cleared on each enter/leave; `wide = hovered || focused || open`. The CSS widens by letting the label and caret take space (`max-width` transition on the label span from 0), not by a fixed width, so the pill grows in the row. Touch: a tap is a click, so it opens straight away; do not open on `pointerenter` when `pointerType === "touch"`. Under `@media (max-width: 767px)` the label and caret stay hidden. Colours from existing tokens in `home.css` (navy, bar border, focus ring); 22px circle inside a 30px button box.

- [ ] **Step 4: Run** the same file. Expected: all pass.

- [ ] **Step 5: Commit** `web/src/BarPillMenu.tsx web/src/bar-pill-menu.css web/src/BarPillMenu.test.tsx` — "The bar has a circle button that opens into a labelled menu button on hover or focus."

### Task 2: Add and Requests in the top bar; Home loses its title row

**Files:**
- Modify: `web/src/HomeBar.tsx` (render both `BarPillMenu`s after the search, where `RequestsButton` is at line ~606), `web/src/Home.tsx` (pass `onAdd`), `web/src/HomeWorkspace.tsx` (drop `WorkspaceHeader`, add hidden h1), `web/src/home-workspace.css` (drop `.home-ws-titlebar*` rules)
- Delete: `web/src/WorkspaceHeader.tsx`; `RequestsButton` from `web/src/AccountMenu.tsx` once unused
- Test: `web/src/HomeWorkspace.test.tsx`, `web/src/HomeBar.test.tsx` (create if missing), `web/src/WindowBar.test.tsx` (update any Requests button queries)

**Interfaces:**
- Consumes: `BarPillMenu` (Task 1); `useRequestsWaiting(): number` from `./Requests`.
- Produces: `HomeBar` props `onAdd?: (kind: CareerHistorySectionKey) => void` and `addRequest?: number` (passed to the Add menu's `openRequest`). In `Home.tsx`, a function `startAdd(kind: CareerHistorySectionKey): void` holding today's non-import branch of `onStart` (clear focus role, go to history, `setAddRequest(...)`), used by `onStart`, `HomeBar` and (Task 4) `HomeSearch`.

- [ ] **Step 1: Write the failing tests.**
  - `HomeWorkspace.test.tsx`: delete "shows Home's facts…", "names no role with two current roles", "adds a role from the header", "closes the Add role list…", "leaves out jobs when there are only schools". Replace "keeps a page title" with `"has no title row but keeps a page title"`: `queryByRole("banner", { name: "Home" })` is null, `queryByText("2 jobs")` is null, and exactly one h1 named "Home" exists. Add `"still offers Read a resume on an empty Home"`: no roles ⇒ button "Read a resume" present.
  - Real-app test (in `HomeWorkspace.test.tsx`, using `useRealApp`): `"adds a school from the top bar"`: click button "Add", menuitem "School" ⇒ `findByRole("dialog", { name: "New education" })`.
  - `"opens Requests on the tab picked"`: click button `/^Requests/`, menuitem "History" ⇒ the Requests dialog's "History" tab is selected.
  - `"shows how many requests wait"`: with one received pending request seeded through `send(...)` (follow the seeding used by existing Requests tests), button name is "Requests, 1 waiting on you" and "1" is visible.
  - `"puts Add before Requests"`: in the banner, the Add button precedes the Requests button in document order.

- [ ] **Step 2: Run** `pnpm vitest run web/src/HomeWorkspace.test.tsx`. Expected: the new tests FAIL (no "Add" button; title row still present).

- [ ] **Step 3: Implement.** Add menu: `name="Add"`, `mark="+"`, `label="Add"`, `tone="plain"`, items Job/Internship/School → `onAdd(kind)`. Requests menu: `name` per Global Constraints, `mark="Rq"`, `label="Requests"`, `tone="navy"`, `badge={waiting}`, items → `onRequests(tab)`. Render Add only when `onAdd` is given, Requests only when `onRequests` is. Remove `WorkspaceHeader` and its CSS; remove `RequestsButton` if nothing else imports it.

- [ ] **Step 4: Run** `HomeWorkspace.test.tsx`, then `WindowBar.test.tsx`, each on its own, then `pnpm -r typecheck` (or the repo's typecheck script). Expected: all pass, typecheck clean.

- [ ] **Step 5: Commit** — "Home drops its title row; Add and Requests sit in the top bar as circles that open into labelled menus."

### Task 3: Import in the avatar row

**Files:**
- Modify: `web/src/AccountMenu.tsx` (new Upload button and menu between the chip and the gear, hidden when `slim`), `web/src/Home.tsx` (pass `onImport={() => setImportOpen(true)}`), the account CSS in `web/src/home.css`
- Test: `web/src/HomeWorkspace.test.tsx` (real app)

**Interfaces:**
- Produces: `AccountMenu` prop `onImport?: () => void`. The button is rendered only when `onImport` is given.

- [ ] **Step 1: Write the failing tests:**
  - `"imports from the avatar row"`: button "Import" (title "Import") opens a menu named "Import" with items "Read a resume…" (with hint "Adds new roles and updates saved ones") and "Restore a backup…", in that order. "Read a resume…" ⇒ the resume import dialog opens (use the dialog name the existing ResumeImport tests use). "Restore a backup…" ⇒ the restore dialog opens.
  - `"closes the Import menu on Escape, back on its button"`.

- [ ] **Step 2: Run** the file. Expected: FAIL, no "Import" button.

- [ ] **Step 3: Implement** with lucide `Upload` (size 17, strokeWidth 1.5, like the gear) and the account menu's existing menu styling (`home-user-item`), opening upward like the account menu. Reuse `BarPillMenu`'s keyboard behaviour only if it fits without new props; otherwise mirror the account menu's.

- [ ] **Step 4: Run** the file. Expected: pass.

- [ ] **Step 5: Commit** — "Import moves to an Upload icon in the avatar row, with reading a resume and restoring a backup."

### Task 4: Add from search and from Alt+N

**Files:**
- Modify: `web/src/HomeSearch.tsx` (an "Add" group; prop `onAdd`), `web/src/Home.tsx` (wire `onAdd={startAdd}`; extend the Ctrl K keydown effect with Alt+N bumping `addRequest`)
- Test: `web/src/HomeSearch.test.tsx`, `web/src/HomeWorkspace.test.tsx`

**Interfaces:**
- Consumes: `startAdd` and `addRequest` from Task 2.
- Produces: `HomeSearch` prop `onAdd: (kind: CareerHistorySectionKey) => void`; palette values `"add:job" | "add:internship" | "add:school"`.

- [ ] **Step 1: Write the failing tests:**
  - `HomeSearch.test.tsx` `"offers adding a role"`: typing "add" lists "Add a job", "Add an internship", "Add a school" under group "Add"; choosing "Add a school" calls `onAdd("school")` and closes. They also show in the empty-query list after Places.
  - `HomeWorkspace.test.tsx` `"Alt+N opens the Add menu"`: `fireEvent.keyDown(document, { key: "n", code: "KeyN", altKey: true })` ⇒ menu "Add" open, focus on "Job".
  - `"Alt+N leaves typing alone"`: focus a text input on the page (e.g. open search and focus its box, or any form field), fire the same key ⇒ no menu "Add".
  - `"Ctrl+N is not taken"`: `{ key: "n", code: "KeyN", ctrlKey: true }` ⇒ no menu "Add", and `defaultPrevented` is false.

- [ ] **Step 2: Run** each file on its own. Expected: new tests FAIL.

- [ ] **Step 3: Implement.** In `HomeSearch`, add a `kind === "add"` branch in the choose handler; entries have `auxiliaryData.group = "Add"` and a haystack including "add new" plus the kind. Alt+N guard: skip when `event.target` is an input, textarea, select or contentEditable, or a dialog is open.

- [ ] **Step 4: Run** both files. Expected: pass.

- [ ] **Step 5: Commit** — "Search and Alt+N open adding a job, internship or school."

### Task 5: Check it in the running app

- [ ] Start `batch1-server` and `batch1-web-5173` (`.claude/launch.json`) from the scratch worktree after moving it to this branch's head; open Home at 1440px and at 700px.
- [ ] Confirm: no title row; Add then Requests after search; each widens right after a short pause and not on a quick sweep; Requests pushes along when Add widens; menus open and act; Requests badge shows when something waits; circles only at 700px; Upload icon in the avatar row opens its menu; Alt+N opens Add.
- [ ] Note anything off as a finding for the final review; no commit unless a fix is needed (fixes go test-first in the owning task's test file).
