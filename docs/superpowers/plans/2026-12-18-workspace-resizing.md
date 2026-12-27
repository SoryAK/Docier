# Home part 5b: resizing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Columns, stacked panels and the bottom strip resize by dragging the gap beside them. "Fit to content" (the default) or "Fill the column" decides how panels share a column's height.

**Architecture:**
- Sizes live in the layout model in `core/workspace-layout.ts`, beside columns, groups and folds.
- React measures the page when a drag starts, previews each move without saving, and saves once on release as one undoable change.
- The keyboard moves a gap in steps, and the steps on one gap merge into one undo.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library. Pointer events for dragging; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md` (Part 5: "Columns and stacked panels resize by dragging the gap between them. In 'Fit to content' (the default), a panel takes only the room its content needs."). Approved prototype: `web/prototypes/home-workspace/index.html`: its gutters, `flexOf()` and the pointerdown resize handler.

Stacked on `feat/workspace-layouts` (5a, #261). Branch `feat/workspace-resizing`.

## Global Constraints

- No new dependencies.
- One gap, `8px`. A resize handle sits in that gap and takes no room of its own.
- Gold on hover and while dragging, as the drop outline: `#cd9f5b`.
- The top bar and the sidebar keep their design. The fit choice goes in View, beside "Reset Home's panels", until 5c's Layout menu.
- Management logic in `core/`.
- What the occupant chooses is remembered: sizes and the fit choice are part of the stored layout. Reset clears them.
- Create, read, update and delete stay together: a size can be set (drag or keys), seen (the panel's size, and `aria-valuenow`), changed, and removed (double-click or Enter on the gap returns it to fitting its content).

## Rulings

1. **Model.** These fields are optional, so every 5a layout reads as it was:
   - `LayoutColumn.width?: number` (px);
   - `PanelGroup.size?: number` (px height: a column panel in Fit, or the bottom strip);
   - `PanelGroup.grow?: number` (a panel's share of the column in Fill);
   - `WorkspaceLayout.fill?: true` (Fill the column; absent means Fit to content).
2. **Column gaps follow the prototype.** The gap changes the column beside it that isn't the wide one. Its width is clamped so both columns keep at least 240px: `[240, left + right − 240]`, measured when the drag starts. The wide column never gets a width.
3. **Panel heights in Fit to content.**
   - Home scrolls as a page, where the prototype had a fixed column, so the gap below a panel sets that panel's height alone (at least 80px), and the panels under it move down.
   - Every column panel has a gap below it, the last one included. Its body scrolls inside the height.
   - A folded panel has no height gap.
   - This changes the prototype, which shared the two heights.
4. **Fill the column.**
   - The columns take the workspace's height.
   - Each panel takes a share (`grow`, default 1), and the gap between two panels moves share between them, each keeping at least 80px.
   - The last panel in a column has no gap below it.
5. **Bottom strip:** a gap above it sets its height, 80–460px, as in the prototype.
6. **Undo.**
   - One drag is one change, with the note "Resized".
   - Arrow keys on a gap move it 16px (64px with Shift). Presses on the same gap merge into one undo while nothing else changes in between.
   - Double-click or Enter returns that size to its default, with the note "Resized".
7. **Moving a panel.**
   - A panel moved into a new group starts with no size.
   - Stacking onto a group keeps that group's size.
   - A new column has no width.
8. **Narrow windows.** Under 900px the columns stack, as today. There, column widths are ignored and column gaps are hidden; heights still apply.
9. **The fit choice is in View** as one item that names what it would switch to: "Fill each column" while fitting content, "Fit panels to their content" while filling.

## Review Focus

- A stored width wider than the window now: the column must shrink, not push Home sideways.
- A drag that ends outside the window, or is cancelled (`pointercancel`): nothing is saved, and the preview goes.
- A sized panel moved by drag or Move menu: no stale height follows it to the new place.
- A filled panel (5a's maximise) with sizes stored: the fill still takes the whole space, and the gaps hide.
- Keyboard: a gap is focusable with `role="separator"`, names what it resizes, and reports its value.

---

### Task 1: Sizes in the layout model

**Files:**
- Modify: `core/workspace-layout.ts`
- Test: `core/workspace-layout.test.ts`

**Interfaces:**
- Produces:
  - `SIZES = { columnMin: 240, panelMin: 80, bottomMin: 80, bottomMax: 460 }`;
  - `resizeColumns(layout, leftId: string, rightId: string, wideId: string | undefined, measured: { left: number; right: number }, dx: number): WorkspaceLayout`;
  - `resizePanel(layout, groupId: string, height: number)` (Fit);
  - `shareColumn(layout, aId: string, bId: string, measured: { a: number; b: number }, dy: number)` (Fill);
  - `resizeBottom(layout, height: number)`;
  - `clearSize(layout, target: { column: string } | { group: string })`;
  - `setFill(layout, fill: boolean)`.
- Each returns the same layout when nothing changes. `readLayout` reads and bounds the new fields; `sameLayout` compares them; `copy` copies them.

- [ ] Write failing tests:
  - `resizeColumns` widens the side column when its left gap moves left, and clamps to 240 and to the pair minus 240;
  - when the right column is the wide one, the left column gets the width;
  - `resizePanel` sets the size and won't go under 80;
  - `shareColumn` moves share and keeps both at least 80px;
  - `resizeBottom` clamps to 80–460;
  - `clearSize` removes the width or the size and the share;
  - `setFill(false)` on a Fit layout returns the same layout;
  - `place` into a new group drops the size, and stacking keeps the target's size;
  - `readLayout` drops a width under 240, a NaN size, a share of 0 or less, and a `fill` that isn't `true`;
  - `sameLayout` tells sizes apart.
- [ ] Run `pnpm exec vitest run core/workspace-layout.test.ts`. Expected: the new tests fail.
- [ ] Implement.
- [ ] Run again. Expected: all pass.
- [ ] Commit.

### Task 2: Undo merges key steps on one gap

**Files:**
- Modify: `web/src/home-panels-store.ts`
- Test: `web/src/HomeWorkspace.test.tsx`

**Interfaces:**
- Produces: `change(fn, note?, merge?: string)`. When `merge` equals the last history entry's `merge`, and the stored layout is still that entry's `after`, the entry's `after` is replaced, not pushed.

- [ ] Test (in Task 3's describe, through the UI): three ArrowRight presses on a column gap, then one Ctrl+Z, restore the starting width.
- [ ] Implement with Task 3, then commit.

### Task 3: Gaps you drag, the fit choice, and the styles

**Files:**
- Create: `web/src/WorkspaceResize.tsx` (`ResizeGap`)
- Modify:
  - `web/src/HomeWorkspace.tsx`: render the gaps; preview while dragging; apply width, height and share; fill class;
  - `web/src/HomeBar.tsx`: the fit item in View;
  - `web/src/home-workspace.css`.
- Test: `web/src/HomeWorkspace.test.tsx`, new describe "Resizing Home's panels".

**Interfaces:**
- `ResizeGap` props:
  - `axis: "x" | "y"`;
  - `label: string`;
  - `value: number`, `min: number`, `max: number`;
  - `onDrag(delta: number): void`;
  - `onDrop(delta: number): void`;
  - `onCancel(): void`;
  - `onStep(delta: number): void`;
  - `onReset(): void`;
  - `className`.
- It renders `div[role=separator][tabindex=0]` with `aria-orientation` (`vertical` for x), `aria-valuenow`, `aria-valuemin` and `aria-valuemax`.
- Gap labels:
  - "Resize <column's first panel> column";
  - "Resize <panel>";
  - "Resize the bottom strip".

- [ ] Write failing tests:
  1. The default layout shows a column gap named "Resize Timeline column", and gaps under Timeline and Schedule.
  2. Pressing ArrowLeft on the column gap stores Schedule's column 16px wider (`docier:workspace:home` `columns[1].width`) and shows "Resized".
  3. Three ArrowRight presses, then Ctrl+Z: the width is back where it started (Task 2).
  4. Enter on a sized panel's gap clears its size.
  5. A pointer drag (pointerdown, pointermove, pointerup on the gap) saves once, and the panel's group gets `style.height`.
  6. `pointercancel` saves nothing.
  7. View → "Fill each column" stores `fill: true` and adds `is-fill` to `.home-ws-cols`; the item then reads "Fit panels to their content".
  8. In Fill, the last panel in a column has no gap below it.
  9. A filled panel hides every gap.
- [ ] Run. Expected: fail.
- [ ] Implement:
  - A column gap sits inside each column but the last, at `right: -8px`.
  - A panel gap sits inside the group at `bottom: -8px`.
  - The bottom strip's gap sits inside it at `top: -8px`.
  - Widths go through `--ws-col-width` with `flex: 0 1 var(--ws-col-width)`, and are ignored in the narrow `@container` rule.
  - Heights go through `height` on the group, with the visible panel set to `flex: 1` and its body to `overflow: auto`.
  - Fill copies 5a's `is-filled` chain: columns stretch, and groups are `flex: var(--ws-grow, 1) 1 0` with `min-height: 80px`.
  - The preview is local state, `preview ?? layout`, rendered while dragging.
- [ ] Run Home's tests and HomePanel's tests. Expected: pass.
- [ ] Run `pnpm exec tsc -p . --noEmit`. Expected: no output.
- [ ] Commit.

### Then

- Check in the browser test copy (5174): drag each kind of gap, try the keys, switch Fill and back, reload and see sizes kept, and narrow the window.
- Fresh review; fix Important findings test-first.
- Run the suite in four chained pieces, and the build.
- Push and open a pull request on `feat/workspace-layouts`.

## After the browser check and the review

**Changed rulings:**

- **Ruling 8 (narrow windows).** Under 900px with Fill on, each panel fits its content instead. A stacked column has no height to share, so panels had collapsed to 80px. Fill's gaps hide there.
- **Ruling 2 (column gaps).**
  - The main column keeps `min-width: 240px`, so a stored side width the row can't give no longer squeezes it.
  - The gap measures the width on the page first and falls back to the stored width only when nothing is drawn.

**Fixes, each test-first:**

- A gap reports the size on the page once it is drawn, and again on focus. Before, it reported 0.
- A change to the layout during a drag (Undo, another window, a closed panel) ends the drag, so its preview can't hide that change.
- Enter or double-click clears only the size the page uses: the height in Fit, the share in Fill.

**Deferred minors:**

- In Fill, panels on either side of a folded one can't trade height, because there is no gap across the folded one.
- On a narrow window with Fill on, heights set in Fit don't show. Fit is what the occupant switched away from.
