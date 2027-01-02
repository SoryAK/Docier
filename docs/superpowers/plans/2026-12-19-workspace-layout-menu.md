# Home part 5c: the Layout menu and the bottom strip toggle — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The top bar gains two things on Home: a toggle for the bottom strip (also Ctrl+J), and a Layout menu. The menu holds Home's default and your saved layouts, Save this layout as…, Manage saved layouts…, Reset, Fit or Fill, and Add a panel.

**Architecture:**
- Saved layouts and the bottom strip's open state are rules in `core/`: `core/workspace-saved.ts` (new), and `core/workspace-layout.ts`.
- The web keeps saved layouts in their own store (`web/src/home-layouts-store.ts`), beside the layout store.
- The bar's new controls are one component, `web/src/HomeLayoutMenu.tsx`, which the bar shows on Home only.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, `@astryxdesign/core` (`DropdownMenu`, `Dialog`, `AlertDialog`, `TextInput`), lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md`, Part 5. Approved prototype: `web/prototypes/home-workspace/index.html` (its title bar, `#layout-menu`, `#add-menu` and `useLayout()`). Stacked on `feat/workspace-resizing` (5b, #262). Branch `feat/workspace-chrome`.

## The occupant's ruling (2026-12-19)

Today's bar already has a sidebar button, a chat button and an Add circle, so 5c adds **only what is new**: the bottom-strip toggle and the Layout menu. "Add a panel" goes in the Layout menu, not on a second ＋. Nothing else in the bar changes.

## Global Constraints

- No new dependencies.
- The top bar and the sidebar keep their design. The two new controls sit after Requests, in the bar's own button style.
- Management logic lives in `core/`.
- What the occupant chooses is remembered: the bottom strip open or hidden, the saved layouts, and the layout in use.
- Create, read, update and delete stay together:
  - a saved layout is added with a name;
  - it is changed with the same name field, or by replacing what it holds with the layout on screen;
  - it is removed after a confirmation;
  - all of this is in one place, Manage saved layouts.
- View keeps its items (Show <panel>, Fit or Fill, Reset), because the window menus mirror what the bar can do.

## Rulings

1. **The bottom strip hides, and keeps what's on it.**
   - `WorkspaceLayout.bottomHidden?: true`.
   - `toggleBottom(layout)` flips it, and does nothing when no panel is on the strip.
   - Hiding the strip ends a fill that was on it.
   - Moving a panel onto the strip shows the strip.
   - A hidden strip's panels aren't "closed", so they don't appear in Show or Add a panel. The toggle brings them back.
2. **Ctrl+J** toggles the strip on Home, except while typing in a field, like Ctrl+Z. With nothing on the strip, it shows a note: "Nothing is on the bottom strip yet. Move a panel there from its grip." That note has no Undo.
3. **Saved layouts** are kept per page under `docier:workspace:home:saved` as `[{ id, name, layout }]`.
   - A name is trimmed, required, and at most 60 characters.
   - It must differ, ignoring case, from the other saved names and from "Default".
4. **The menu's label names the layout on screen:**
   - "Layout: Default" when it is the default;
   - "Layout: <name>" when it is exactly a saved one;
   - "Layout: Custom" otherwise.

   It is worked out from the layout, so nothing extra is stored.
5. **Using a layout** (Default or a saved one) is one undoable change, with the note "Layout: <name>". Reset is the same as picking Default.
6. **Saved-layout edits are not on the layout's Undo:**
   - Save, rename and replace each show a note without Undo;
   - Remove asks first.
7. **Add a panel** lists the closed panels ("Add Activity"), using `showPanel`. With none closed it shows a disabled "Every panel is open".

## Review Focus

- A saved layout that names a panel Home no longer has, or is broken JSON: it's read safely, and the rest of the list survives.
- Two windows saving at once: the list re-reads storage before each write, so neither save is lost.
- Ctrl+J in a text field or a search box: it is left alone.
- A hidden strip whose panel fills Home: the fill ends, and Home doesn't go blank.
- The name dialog: Enter saves, Escape cancels, and an error stays beside the field.

---

### Task 1: Core — the bottom strip's toggle, and saved layouts

**Files:**
- Modify: `core/workspace-layout.ts`, `core/workspace-layout.test.ts`
- Create: `core/workspace-saved.ts`, `core/workspace-saved.test.ts`

**Interfaces:**
- `toggleBottom<P>(layout): WorkspaceLayout<P>`. `readLayout`, `sameLayout`, `copy` and `clean` handle `bottomHidden`: `clean` drops it when there is no strip.
- `place(..., { type: "bottom" })` clears `bottomHidden`.
- `type SavedLayout<P> = { id: string; name: string; layout: WorkspaceLayout<P> }`.
- `readSaved(raw: unknown, all, defaults): SavedLayout<P>[]`.
- `checkName(list, name, exceptId?): { ok: true; name: string } | { ok: false; error: "name-required" | "name-too-long" | "name-taken" }`.
- `addSaved(list, name, layout, makeId)`, `renameSaved(list, id, name)` and `replaceSaved(list, id, layout)` each return `{ ok: true; list } | { ok: false; error }`.
- `removeSaved(list, id): SavedLayout<P>[]`.
- `layoutName(list, layout, defaults): { kind: "default" } | { kind: "saved"; id: string; name: string } | { kind: "custom" }`.

- [ ] Write failing tests for each rule in Rulings 1, 3 and 4, plus the Review Focus's broken-JSON and unknown-panel cases.
- [ ] Run `pnpm exec vitest run core/workspace-layout.test.ts core/workspace-saved.test.ts`. Expected: the new tests fail.
- [ ] Implement.
- [ ] Run again. Expected: pass.
- [ ] Commit.

### Task 2: The bar's bottom toggle and Layout menu

**Files:**
- Create:
  - `web/src/home-layouts-store.ts`: `useSavedLayouts()` returns `{ list, save(name), rename(id, name), replace(id), remove(id) }`. Each re-reads storage before writing.
  - `web/src/HomeLayoutMenu.tsx`: the bottom toggle, the Layout menu, the name dialog and the Manage dialog.
- Modify:
  - `web/src/home-panels-store.ts`: `LayoutNote.undo?: false`, and `say(text)` for a note with no change.
  - `web/src/HomeWorkspace.tsx`: Ctrl+J, a hidden strip, and the bottom drop zone while the strip is hidden.
  - `web/src/HomeBar.tsx`: render `<HomeLayoutMenu />` after Requests when `layoutControls` is true.
  - `web/src/Home.tsx`: pass `layoutControls` on Home.
  - CSS in `web/src/home-workspace.css`.
- Test: `web/src/HomeLayoutMenu.test.tsx` (new).

The toggle:
- is a button labelled "Hide the bottom strip" or "Show the bottom strip", with `aria-pressed` while the strip shows;
- has the title "Bottom strip (Ctrl+J)" and lucide's `PanelBottom` icon.

The Layout button reads "Layout: <name>" with a ChevronDown.

- [ ] Write failing tests:
  1. On Home, the bar has "Show the bottom strip" and a "Layout: Default" button. Other pages don't.
  2. The toggle with nothing on the strip shows the note, and nothing is stored.
  3. Moving Activity to the bottom strip, then the toggle, hides it: the region is gone and `bottomHidden` is stored. Ctrl+J shows it again. Ctrl+J inside the Activity search box does nothing.
  4. "Save this layout as…" with "Planning" lists "Planning" in the menu, and the label reads "Layout: Planning". Moving a panel then reads "Layout: Custom". Picking "Planning" brings it back, and Ctrl+Z takes that back.
  5. An empty name shows "Give the layout a name."; "default" shows "Default is Home's own layout. Pick another name."; a taken name shows "You already have a layout called Planning."
  6. Manage saved layouts:
     - renaming Planning to "Week" relabels it;
     - Replace stores the layout on screen;
     - Remove asks "Remove Week?", and Remove takes it off the list.
  7. Add a panel lists "Add Activity" after Activity is closed, and it brings Activity back.
  8. Reset Home to its default appears only when the layout isn't the default.
- [ ] Run. Expected: fail.
- [ ] Implement.
- [ ] Run this file, Home's tests and HomePanel's tests. Expected: pass.
- [ ] Run `pnpm exec tsc -p . --noEmit`. Expected: no output.
- [ ] Commit.

### Then

- Check in the browser test copy: the toggle, Ctrl+J, saving, using, managing and removing layouts, and a reload.
- Fresh review; fix Important findings test-first.
- Run the suite in four chained pieces, and the build.
- Push, and open a pull request on `feat/workspace-resizing`.

## After building, the browser check and the review

Rulings made in building:

- **"Default" as a name gets its own reason.** The plan said `name-taken`; the code says `name-default`, shown as "Default is Home's own layout. Pick another name.", because "You already have a layout called Default" would be untrue.
- **A taken name is named as it was saved.** Saving "planning" beside "Planning" says "You already have a layout called Planning."
- **The Manage dialog closes with Done**, so its button doesn't share a name with the dialog's own close button.
- **Saving starts in the Name field**, and Enter saves (found in the browser check: focus first landed on the dialog's title).
- **The empty-Home message keeps "Bring them back from View."** View still brings panels back; a strip that is only hidden says "Home's panels are on the hidden bottom strip. Show it with Ctrl+J."

Fixed after the review (Important):

- The controls showed on Home while no panels were on screen (no roles yet, a role open, or the map), where they changed a layout nobody could see and their notes never showed. They now show only while Home's panels are on screen.
- Ctrl+J and Ctrl+Z acted on the layout behind an open dialog or menu. Both now wait while a dialog is open or the key comes from a menu. The real browser showed it; jsdom's dialog doesn't pass the keys on, so the test fires them at the page directly.

Deferred minors:

- The toggle reads "Hide the bottom strip" when the strip holds only an empty Next steps that hides itself.
- A layout saved while on Default never shows as current: the label stays "Layout: Default". Two identical saved layouts always show the first one's name.
- Enter in an unchanged name still "renames" it, with the note "Renamed Planning to Planning".
- In Manage, a rename error stays until the next rename; Replace on a layout removed in another window fails without a message.
- If storage refuses a write, the saved list lives in memory only until the next edit re-reads storage.
- The toggle has both a changing name and aria-pressed; the name error isn't tied to its field; focus after Remove or Replace may fall to the dialog itself.
