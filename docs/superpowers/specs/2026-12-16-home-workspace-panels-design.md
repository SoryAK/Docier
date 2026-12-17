# Home workspace: panels, toolbars and the Activity feed

Approved by prototype: `web/prototypes/home-workspace/index.html` (round 5) and
`web/prototypes/activity-feed/index.html` (round 3). The README beside each says
what every round tried and what was decided.

## Why

Home's cards are fixed in two columns and sized by the page, not by what they hold.
Stacked cards scroll inside each other, Activity is a list of pills, and the
occupant can't arrange Home the way they work. The prototype makes Home a
workspace the occupant shapes and that remembers how they left it.

## Goals

- Home's panels are rounded cards with one gap (8px) on every side and between them.
- Each panel's header line is its toolbar.
- Activity becomes the approved feed.
- Schedule gains a Year view, and its header carries ‹ Today ›, the view and Add.
- A shift can name a new shift type, which its job keeps.
- The occupant can move, stack, split, resize, fold, fill, close and bring back panels. Each page keeps its own layout.

## Non-goals and things that stay

- **The top bar keeps its design.** The only additions are the workspace controls on its right: ＋ (add a panel), the sidebar, bottom panel and chat toggles, and the Layout menu.
- **The sidebar (Home, Career History, My Network, Tools…) keeps its design.** Only the gap beside it changes.
- **Next steps keep today's rows**: tiles, reasons, the ⋯ menu and the set-aside footer.
- The welcome tour's anchors (`data-tour="schedule"` and the rest) stay on their panels.
- No new dependencies. Use the design kit (`@astryxdesign/core`): `DropdownMenu` and `Selector` for every dropdown, `Popover` for menus that hold settings.

## Anti-goals

- A dashboard of boxes. If Home reads as tiles with numbers, it has failed.
- Two scroll bars in one panel.
- A choice the occupant made (layout, view, folds, filters, order) that is lost on the next visit. The one exception: where Schedule has been stepped to starts at today on each visit. A calendar that opened on an old month would read as if that were now.

## Approaches

1. **Five parts, each its own change, in the order below.** Each part works on its own and can be reviewed and merged by itself. *Chosen:* Home stays usable after every part, and the riskiest part (dragging panels) comes last, on top of panels that already look and behave right.
2. **One change for everything.** Fewer merges, but one very large review, and nothing usable lands until all of it is done.
3. **Dragging first.** It's the part the occupant likes most, but it would be built on today's cards and then reworked when they become panels.

## Part 1: panels and spacing

- A `Panel` component in `web/src`: a header (fold chevron, title, the panel's own toolbar, □ fill, ✕ close) and one body.
  - Only the body scrolls, and only when the panel is shorter than its content. A panel that holds its own list (Activity) never scrolls around it.
- Home's panels are Next steps, Timeline, Schedule and Activity. They are rounded cards: 10px corners, a 1px line, and the soft shadow the app's cards use today.
- One gap, 8px, between panels, between columns, below the top bar, beside the sidebar and at the window's edges.
- Fold, fill (□, or a double-click on the title; Escape restores) and close (✕) work per panel.
  - A closed panel comes back from ＋ in the top bar.
  - All three are remembered.

## Part 2: Schedule's header

- The header holds the title, then **‹ Today ›** as one small control, the view, and **＋**.
- **View: Week, Month or Year**, in a kit `DropdownMenu`. The pick is remembered as how Schedule opens.
  - Year is new: twelve small months with shift days marked. Clicking a month's name opens it in Month view.
- **‹ ›** step a week, month or year, depending on the view. **Today** returns to the current period, and is disabled there.
- **＋** opens today's Add menu (Shift, Interview, Offer decision, Task) in its new place. Interview and Offer decision still show only while applying (`canAddApplicationItems`).
- What's already there stays: the next item, the Show filter and the hours this week.

## Part 3: Activity as the feed

The approved Activity feed design, inside the Activity panel:

- **Rows:** one line per entry (icon, job, summary, when) under sticky day groups that fold: Now, Today, Yesterday, This week, Earlier. This week and Earlier start folded.
- **Since last visit:** a "Seen before this" line, and a count of new entries.
- **Reading pane:** beside the list when the panel is wide (640px or more), over it with Back when narrow. ↑/↓ step through entries, and Escape closes the pane.
- **Scroll box:** the list sits in a box whose height the occupant drags. Double-click resets it.
- **Header toolbar:** ⌕ opens a search row, **Filter** (with a count badge), **Newest / Oldest**, and ✓ mark all seen.
  - The filter menu has *Show* (shifts, changes, notes, milestones, achievements) and *Job*.

Search being open, the filters, the order, the folds, the box's height and the last visit are all remembered. Reading entries and grouping them by day stays in `core/career-activity.ts`.

## Part 4: shift types from the shift form

- A job's shift types are the named shifts its work setup already keeps (`RoleShift` in `core/role-work-setup.ts`, set in role settings).
- The shift form's Shift list shows that job's types, then "＋ New shift type…".
- A new type has a name, a start and an end, and a "Keep it in <job>'s shift types" box, ticked by default. When kept, it is saved to the job's work setup through the API that role settings uses.
- A job with no types opens straight to that box, with a line saying so.
- The picked type can be changed ("Change …", the same fields) or removed ("Remove it"). These are the same records role settings shows.

## Part 5: moving panels and layouts

- **Drag a panel by its title:**
  - onto another panel's title to stack them as tabs;
  - above or below a panel to split;
  - onto a column's edge for a new column;
  - onto the bottom strip.
  
  A gold outline shows where it will land.
- Columns and stacked panels resize by dragging the gap between them. In "Fit to content" (the default), a panel takes only the room its content needs.
- Each page (Home, Career History, a job's page) keeps its own layout. The Layout menu offers the default, saved layouts and Reset.
- Undo: a toast after each change, and Ctrl+Z.
- The top bar gains ＋ (add a panel), the toggles for the sidebar, bottom panel (Ctrl+J) and chat, and the Layout menu. Nothing else in the bar changes.
- The layout model (columns, groups, tabs, sizes, folds) and its operations (move, stack, split, close, restore) live in `core/`. React renders them and stores the result per page.

## Remembering

Home's choices are stored per occupant the way Home's views are stored today, and fall back to the defaults when nothing is saved. Reset restores the default layout.

## Builder's calls

- Each part is a branch and pull request stacked on the one before it.
- Each part's prototype rounds are pushed with the part that integrates them.
- Tests: `core/` gets unit tests for the layout model and the Year view's months. Each part gets React tests for what the occupant does (fold, fill, view, step, add, filter, search, drag by keyboard where the kit allows).
