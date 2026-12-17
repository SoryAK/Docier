# Activity as the feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Activity panel becomes the approved feed: one line per entry under folding day groups, what's new since the last visit, a reading pane, a resizable scroll box, and a header toolbar with search, Filter, order and mark-all-seen.

**Architecture:** Reading, filtering, ordering, grouping and "how long ago" stay in `core/career-activity.ts`. The occupant's choices (search open, kinds, job, order, folded days, box height, last visit) live in `web/src/activity-choices.ts` on top of localStorage. `ActivityCard` renders the feed inside its `HomePanel`; the same card serves Home and Career History.

**Tech Stack:** React 19, `@astryxdesign/core` DropdownMenu (checkbox and radio items), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-16-home-workspace-panels-design.md`, Part 3. Approved look: `web/prototypes/home-workspace/index.html` (round 5, its `.af` feed) and `web/prototypes/activity-feed/index.html` (round 3). Branch `feat/home-activity-feed`, stacked on `feat/home-schedule-header`.

## Global Constraints

- Rows: icon (colour by kind), job, summary, when. Day groups Now, Today, Yesterday, This week, Earlier; This week and Earlier start folded; while searching or filtering every day is open.
- New: entries recorded after the last visit get a gold dot; a "Seen before this" line marks where the old ones start (newest-first only); the foot and each day's heading count the new ones; ✓ marks all seen and is disabled when nothing is new.
- Header tools: ⌕ (search row on/off), Filter (badge = kinds + job picked), Newest/Oldest, ✓.
- Filter menu (kit DropdownMenu): *Show* — Shifts, Changes, Notes, Milestones, Achievements, each with its count; *Job* — All jobs, then each job. A line under the tools says what is filtered, with Clear.
- Reading pane: beside the list when the panel is 640px or wider, over it with ‹ Back when narrower. ↑/↓ move between entries, Escape closes. It shows the kind, the summary, job and when, a change's fields (was → now), and "Open <job>".
- Scroll box: one scroll area. The grip drags its height (140–900px), ↑/↓ on the grip nudge it, a double-click resets it to 340px.
- Foot: "N of M entries", "· K new", and "Back to the top" once scrolled.
- Remembered: search open, kinds, job, order, folded days, box height, the last visit.

## Review Focus

1. The first visit ever: nothing is "new", and nothing breaks without a stored last visit.
2. Oldest first: days and rows reverse, and no "Seen before this" line shows.
3. A filter or search that empties the list: the pane closes, the count reads "0 of M", and "Nothing matches." shows.
4. A selected entry that a new filter hides: the pane closes instead of showing an entry not in the list.
5. Garbage in any stored choice falls back to the default.

---

### Task 1: The feed in core

**Files:** Modify `core/career-activity.ts`, `core/career-activity.test.ts`

**Produces:**
- `type ActivityKindFilter = "shift" | "edit" | "note" | "milestone" | "achievement"`; options `kinds?: ActivityKindFilter[]` (replaces `lens`; empty = all, including Now; an event counts as a milestone) and `order?: "newest" | "oldest"`.
- `ActivityItem` gains `at: string` (when it happened, sortable; "" if unknown), `when: string` ("now", "5 min", "3 h", "yesterday", "4 d", or "Mar 2025" past a week), and `changes?: EditFieldChange[]`.
- `activityKindOf(item): ActivityKindFilter | null` (null for "now").
- `isNewActivity(item, lastVisit: string | null): boolean` — false for Now/shift items and when `lastVisit` is null.

- [ ] Tests: kinds filter (Changes + Notes together; Now hidden while filtering; event under Milestones); oldest order reverses days and rows; `when` for minutes, hours, yesterday, days, and past a week; `isNewActivity` with null, older and newer visits. Update the old lens tests to kinds.
- [ ] Run `pnpm vitest run core/career-activity.test.ts`: fails; implement; passes; commit.

### Task 2: The feed panel

**Files:** Create `web/src/activity-choices.ts`, `web/src/ActivityFeed.test.tsx`; Modify `web/src/ActivityCard.tsx`, `web/src/activity-card.css`, and Activity tests elsewhere that used the lenses or the job select.

- `useActivityChoices()` → `[choices, change]`, key `docier:activity`, shape `{ searchOpen, kinds, job, order, folded: ActivityDayName[], height }`, defaults `{ false, [], "", "newest", ["This week","Earlier"], 340 }`; garbage falls back field by field. Last visit: key `docier:activity-visit`; read once when the card mounts (that is "since last visit"), then set to now; ✓ sets the in-memory mark to now too.
- Rows are buttons in a `listbox`-free list: name `"<Kind> · <job> · <summary> · <when>"` plus ", new" when new. Clicking a row selects it and opens the pane.

- [ ] Tests (first, failing): toolbar search toggles the row and remembers it; Filter shows counts, picking Changes and Notes shows only those with the badge "2" and the "Showing …" line, Clear resets; order flips to Oldest and back; days: This week and Earlier start folded, a heading folds and stays folded after a remount; new since the last visit (seed a stored visit before an entry) shows the dot, "Seen before this", "1 new", and ✓ clears them; the pane opens on a row, ↓ moves to the next entry, Escape closes, "Open <job>" calls onOpen; the grip's keys change the height and double-click resets it, remembered.
- [ ] Run: fail. Implement. Run `pnpm vitest run web/src` and `pnpm exec tsc -p . --noEmit`: pass. Commit.

## Finishing

Full `pnpm test`, check in the dev app (Home and Career History, narrow and filled), a fresh whole-branch review, fix Important findings test-first, push `feat/home-activity-feed` and open its PR on `feat/home-schedule-header`.
