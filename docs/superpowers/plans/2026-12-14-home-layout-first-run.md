# Home layout and first run (batch 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Home a slim title row instead of the current-role header, make the role panel foldable, have the activity panel slide over the right column, keep Home fresh, and teach the empty Home and the tour about the schedule.

**Architecture:** These are mostly web changes. `web/src/WorkspaceHeader.tsx` becomes a slim title row. `web/src/RoleInspector.tsx` gains a fold. A CSS rule makes the activity column overlay `.home-ws-side` on split screens. `HomeCenter` reloads roles when Home comes back into view or the window becomes visible again, and passes a refresh signal to `ScheduleCard`, which holds the reload while one of its forms is open. The tour's steps change in `core/first-run.ts`.

**Tech Stack:** React, Vite, vitest with jsdom (real app through `useRealApp`), lucide-react, plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-14-home-improvements-design.md`, sections "Batch 1" and "Calls made after the builder check".

## Global Constraints

- Use pnpm. Run tests with `pnpm vitest run <file>`. Typecheck with `pnpm typecheck`.
- Logic belongs in `core/`. Screens don't decide which steps or facts show.
- Commits are plain sentences, by path:
  - `git -c user.name="Sory Kaba" -c user.email="131464999+SoryAK@users.noreply.github.com" commit -m "<sentence>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>`
  - Never commit `.superpowers/`.
- Don't name other products in code comments, commits or docs.
- Web tests use the real app (`useRealApp`, `send`). Click segmented-control radios with `fireEvent.click`, not `userEvent`.
- Exact copy:
  - Start copy: "Add the jobs and schools you've had. Each one becomes part of your story, your map and, for the job you're in now, your schedule."
  - Tour step 1 body: "A timeline of your groups, what to add next, and the role you pick."
  - New tour step: id `schedule`, title "Your schedule", body "Shifts for the jobs you're in now, tasks and what's due. Add one from ＋ Add."
- Role-panel fold key: `docier:home-role-folded`, value "1" when folded.
- Respect `prefers-reduced-motion` for any new motion.

## Review Focus

1. **Two current roles:** the title row names no role and shows nothing extra (no "and 1 more current").
2. **Schools only:** the title row's facts leave out "0 jobs", as today's header does.
3. **Window refocus while the shift form is open:** the form keeps what you typed, and the schedule reloads after it closes.
4. **Folded role panel, then a role picked on the timeline:** the panel unfolds to show the new role.
5. **Tour when Home draws no Schedule card:** the `schedule` step is dropped, not shown pointing at nothing. A schools-only or ended-roles-only Home still draws the card, so the step stays there.

---

### Task 1: Slim title row in place of the current-role header

**Files:**
- Modify: `web/src/WorkspaceHeader.tsx`, `web/src/HomeWorkspace.tsx`, `web/src/home-workspace.css`
- Modify: `core/home-workspace.ts`, `core/index.ts`, `core/home-workspace.test.ts` (remove `nowLine`, which nothing else uses)
- Test: `web/src/HomeWorkspace.test.tsx`

**Interfaces:**
- Produces: `WorkspaceHeader({ roles, now, onStart })`. The `onOpenRole` prop is gone.
  - It renders `<header className="home-ws-titlebar" aria-label="Home">`.
  - Inside: an `<h1>` "Home" (it replaces the sr-only h1 in `HomeWorkspace`), then the facts list (`aria-label="Career facts"`), then the actions.
  - The header carries no `data-tour`.

- [ ] **Step 1: Rewrite the header tests.** In `HomeWorkspace.test.tsx`, replace every `findByRole("region", { name: "Current role" | "Last role" })` with `findByRole("banner", { name: "Home" })`. Use `getByRole("banner", { name: "Home" })` where the header is already on screen. The rewritten tests:
  - "shows Home's facts and names no role": `within(header).getByText("2 jobs")`. `queryByText("Now")` and `queryByText("Registered Nurse · Penn Medicine")` are null.
  - "names no role with two current roles": post a third role, `{ company: "CodeBridge", title: "Volunteer Web Tutor", startDate: "2021-01-01", isCurrent: true }`. Within the header, `queryByText(/more current/)` is null.
  - "keeps a page title": `getByRole("heading", { level: 1, name: "Home" })` exists, and only one level-1 heading named Home exists.
  - "leaves out jobs when there are only schools": header has "1 school" and `queryByText(/jobs?$/)` is null.
  - "adds a role from the header" and "closes the Add role list…": unchanged apart from the lookup.
- [ ] **Step 2:** Run `pnpm vitest run web/src/HomeWorkspace.test.tsx`. Expected: FAIL, no banner named Home.
- [ ] **Step 3: Rebuild `WorkspaceHeader`** as above.
  - Keep the Add role menu code as it is.
  - Facts are the same four rules as today. Render them as quiet inline text separated by " · ".
  - Delete the "now" block and `nowLine` from core, with its tests.
  - In `HomeWorkspace`, drop the sr-only h1 and the `onOpenRole` prop on the header.
  - CSS: `.home-ws-titlebar` is a single flex row with the h1 at the size of `.home-ws-title`. Facts in `#5a6472` at 12px. Actions pushed right with `margin-left:auto`. It wraps on narrow widths. No card background.
- [ ] **Step 4:** Run `pnpm vitest run web/src/HomeWorkspace.test.tsx core/home-workspace.test.ts`, then `pnpm typecheck`. Expected: PASS, no type errors.
- [ ] **Step 5:** Commit: "Home opens with a slim title row of facts and actions instead of naming your current role."

### Task 2: Role panel folds to one line

**Files:**
- Modify: `web/src/RoleInspector.tsx`, `web/src/HomeWorkspace.tsx`, `web/src/home-workspace.css`
- Test: `web/src/HomeWorkspace.test.tsx`

**Interfaces:**
- Produces: `RoleInspector` gains `folded: boolean` and `onFold: (folded: boolean) => void`. `HomeWorkspace` owns the state: it reads and writes `docier:home-role-folded` and sets folded to false whenever a role is picked on the timeline.

- [ ] **Step 1: Write the tests.**
  - "folds the role panel to one line and keeps it folded": click the button "Fold role panel" (`aria-expanded="true"`).
    - The panel's h2 is still there; "Dates" and "Open in Career History" are gone.
    - The button's `aria-expanded` is now "false" and its name is "Unfold role panel".
    - `localStorage.getItem("docier:home-role-folded")` is "1".
    - Cleanup, then render Home again: still folded.
  - "unfolds when another role is picked": fold, click the "Nursing Assistant" bar, and the panel shows "Dates" again with the h2 "Nursing Assistant".
- [ ] **Step 2:** Run the file. Expected: FAIL, no button "Fold role panel".
- [ ] **Step 3: Implement.**
  - The fold button sits in the inspector's top row next to the kicker: a ChevronDown that rotates -90deg when folded, the same pattern as `.sched-fold-icon`.
  - Folded, the panel renders only the kicker row and the h2 title, organization included. No highlights, place, map or footer.
  - `aria-controls` points at the body's id only while open.
- [ ] **Step 4:** Run the file and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: "The role panel on Home folds to its title, and stays folded on this computer until you pick another role."

### Task 3: Activity panel slides over the right column

**Files:**
- Modify: `web/src/home-center.css` (or `assistant-panel.css`, wherever `.home-sheet.is-right-open .home-story-layout` is laid out)

**Interfaces:** CSS only. Nothing produced for other tasks.

Today, at 1440 px with the assistant panel open, the panel takes a 384 px column (`.home-story-recent`). `.home-ws-main` shrinks from 776 to 722 px and `.home-ws-side` drops below it.

- [ ] **Step 1: Write the rule.** It applies at the split-screen width (`min-width: 801px`) when the layout holds the workspace (`.home-story-layout:has(> .home-workspace)`) and the right panel is open:
  - The layout reserves no column for `.home-story-recent`. Use `position: relative` on the layout.
  - `.home-story-recent` is absolutely positioned at the right, top to bottom, over `.home-ws-side`, with `z-index` above the cards, the panel's own background, and a left shadow `-8px 0 24px rgba(0,0,0,.08)`.
  - The workspace keeps the width and two columns it has with the panel closed.
  - Other pages and narrower widths are unchanged.
- [ ] **Step 2: Check in the browser.** This is the test for this task, since jsdom has no layout.
  - Preview at 1440×900 on the sample server. Measure `.home-ws-main` and `.home-ws-side` with the panel closed, then open.
  - Expected: same left and width both times, with `.home-story-recent` covering `.home-ws-side`.
  - At 700 px wide, the behaviour is the same as before the change.
  - Career History with the panel open is unchanged.
  - Reset the viewport afterwards.
- [ ] **Step 3:** Run `pnpm vitest run web/src` with `--maxWorkers=2`. Expected: PASS, with no CSS-driven test changes.
- [ ] **Step 4:** Commit: "On a wide screen the activity panel slides over Home's right column instead of squeezing the timeline."

### Task 4: Home reloads when it comes back

**Files:**
- Modify: `web/src/HomeCenter.tsx`, `web/src/HomeWorkspace.tsx`, `web/src/ScheduleCard.tsx`
- Test: `web/src/HomeWorkspace.test.tsx`, `web/src/ScheduleShifts.test.tsx`

**Interfaces:**
- Produces: `ScheduleCard` gains `refreshKey?: number`. A change triggers `reload()`. While any of its forms or dialogs is open, the reload is held and runs once the form closes.
- `HomeWorkspace` passes `refreshKey` through.
- `HomeCenter` keeps a `fresh` counter. On each bump it refetches `/api/work-map` (no `loaded` reset, no clearing of `roles`) and sets `now` to `new Date()`. It bumps when:
  - `document` fires `visibilitychange` with `visibilityState === "visible"`;
  - `window` fires `focus`;
  - Home's workspace comes back into view: `pageContent` goes from non-null to null while `!roleView`, or `roleView` goes from true to false.
- Ruling: the spec's "small Home context" busy flag is not needed. Only `ScheduleCard`'s forms can be disturbed by a reload, because role forms live outside Home's cards. So `ScheduleCard` holds its own reload. Cost if wrong: a later card with forms must add the same hold.

- [ ] **Step 1: Write the tests.**
  - `HomeWorkspace.test.tsx`, "shows a role added elsewhere when the window comes back": render Home, post a new role with `send("POST", "/api/work-map/roles", { kind: "job", title: "Travel Nurse", organization: "Cooper", startDate: "2010-01", endDate: "2011-01" })`, then `document.dispatchEvent(new Event("visibilitychange"))` (with `visibilityState` "visible", as jsdom has). The new role's bar appears on the timeline.
  - `ScheduleShifts.test.tsx`, "keeps an open shift form when the window comes back, and reloads after":
    - Open the add-shift form (pick a current role) and type a note or time into one of its text fields.
    - Post a task due today with `send`, then `window.dispatchEvent(new Event("focus"))`.
    - The form still shows what was typed and the task isn't listed yet.
    - Cancel the form, and the task appears in Coming up.
- [ ] **Step 2:** Run both files. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** as in Interfaces. Remove the listeners on unmount. Several bumps while held collapse into one reload.
- [ ] **Step 4:** Run both files and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: "Home picks up changes made elsewhere when you come back to it, without disturbing a form you have open."

### Task 5: The empty Home mentions the schedule

**Files:**
- Modify: `web/src/HomeCenter.tsx` (start copy and `StartPreview`), `web/src/home-center.css`
- Test: `web/src/HomeEmpty.test.tsx`

- [ ] **Step 1: Write the test** "says the job you're in now gets a schedule": the "Start your story" region contains the exact start copy from Global Constraints.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Change the copy.
  - In `StartPreview`, add a `home-center-ghost-schedule` block beside the map. Style it like the ghost cards: a header bar and one gold (`#9a7412`) shift bar. It's `aria-hidden` like the rest of the art.
  - The figcaption becomes "Your timeline, map and schedule fill in here as you add jobs."
- [ ] **Step 4:** Run the file. Expected: PASS.
- [ ] **Step 5:** Commit: "The empty Home says the job you're in now gets a schedule, and its preview shows one."

### Task 6: The tour points at the timeline and the schedule

**Files:**
- Modify: `core/first-run.ts`, `core/first-run.test.ts`, `web/src/WelcomeTour.tsx` (`ANCHORS`), `web/src/ScheduleCard.tsx` (add `data-tour="schedule"` on its section)
- Test: `core/first-run.test.ts`, and the WelcomeTour web test if one checks step counts

**Interfaces:** `TourAnchor` gains `"schedule"`.

- [ ] **Step 1: Write the tests.** In `core/first-run.test.ts`:
  - The full tour's ids are `["overview", "schedule", "history", "network", "share"]`.
  - The overview step's body is the exact step 1 copy.
  - The schedule step is `{ anchors: ["schedule"], title: "Your schedule", body: <exact copy> }` with no `fallback`.
  - `pickAnchors(schedule, new Set())` is null, so the step is dropped when the card isn't on screen.
  - The short tour is unchanged.
- [ ] **Step 2:** Run `pnpm vitest run core/first-run.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add `"schedule"` to the type and to `ANCHORS` in `WelcomeTour.tsx`, then the step and the anchor on the card.
- [ ] **Step 4:** Run `pnpm vitest run core/first-run.test.ts web/src/WelcomeTour` (any matching files) and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: "The welcome tour shows Home's timeline first, then your schedule."

### After the last task

- Run `pnpm vitest run --maxWorkers=2` and `pnpm typecheck`. Expected: all pass.
- Check in the browser on the sample server:
  - the title row;
  - the fold;
  - the panel overlay at 1440 px;
  - refocus reload;
  - the empty Home, using a fresh sample;
  - the tour from the menu.
