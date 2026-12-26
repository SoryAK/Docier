# Home workspace

Home's cards were taller than their content, so two stacked ones already
scrolled. This design makes Home one flexible workspace: panels that take only
the room they need and that the occupant can resize, move, fold, and keep that
way. It works the way a code editor's panels do.

Every choice is remembered (the project rule in `AGENTS.md`), and a reset
brings back the default.

| Round | File | What it tried | Decided |
| --- | --- | --- | --- |
| 1 | `01-seamless-panels.html` | See round 1 below. | Seamless look kept over soft cards; dragging kept. Activity lost its own design, so it comes back. |
| 2 | `02-drag-anywhere.html` | See round 2 below. | Dragging kept. Activity should not scroll twice, and stacked panels need a little room between them (both fixed in this round). |
| 3 | `03-with-activity-feed.html` | See round 3 below. | Liked much better. Next: each panel's header line can carry its own controls, starting with Schedule's. |
| 4 | `04-panel-toolbars.html` | See round 4 below. | Toolbar kept. Activity's header should get useful controls too. |
| 5 | `05-activity-toolbar.html` | See round 5 below. | **Approved** (2026-12-16) and kept as `index.html`. Next: build it into the app. |

## Round 1

What it tried:

- **Look:** Home as seamless panels with thin dividers and one background. A switch compares it with soft cards.
- **Schedule:** compact (the next shift, the week and the next items) and expands to the month in place.
- **Timeline:** hidden on Home. It opens as a bottom panel from the title bar or with Ctrl+J.
- **Panels:**
  - drag an edge to resize;
  - drag a header to move a panel to the other column;
  - fold a panel to its header, which then shows a one-line summary.
- **Layout menu:**
  - Default, Planning and Catching up, plus layouts you save yourself;
  - a reset to the default;
  - Comfortable or Compact density;
  - what to show: sidebar, timeline, chat.
- **Status bar:** shows the density and the layout.

## Round 2

Round 1 plus seven ideas, all in one file to try:

- **Activity keeps its own design:** the Recent / Changes / Notes / Milestones switch, the search box with "All jobs", and the boxed list grouped by day. What you pick there is remembered.
- **Drop anywhere:**
  - on the left or right edge, or between columns, for a new column;
  - above or below a panel to split;
  - on the bottom strip to keep it along the bottom.
- **Tabs:** drop a panel on another panel's name to stack them as tabs.
- **Fill the space:** double-click a panel's name, or use □, and Escape puts it back.
- **Close and add:** ✕ closes a panel, and + in the title bar lists the closed ones to bring back.
- **Fit to content:** a panel is as tall as what it holds. When a column runs out of room, the last panel scrolls. A dragged size is kept. "Fill the column" is the other choice.
- **Undo:** each move, resize, close or add shows an Undo note; Ctrl+Z works too.
- **Every page works the same:** Home, Career History and a job's page each keep their own layout and their own saved layouts.

## Round 3

Round 2 with the approved Activity feed (`../activity-feed/index.html`) in place of the old Activity card, to see the two designs together:

- The feed works as in its own prototype:
  - one line per entry;
  - days that fold;
  - the Filter button with a menu of kinds and jobs;
  - the list's own scrolling box, which you can drag taller or shorter;
  - "new since your last visit".
- **The reading pane fits where the panel is:**
  - in a narrow column it slides over the list, with Back;
  - when the panel is wide, for example with "fill the space", it opens beside the list.
- The filter menu floats above the workspace, so a short panel never cuts it off.
- **Each page keeps its own Activity choices:** filters, search, folded days, the open entry and the list's height.

## Round 4

Round 3, with Schedule's header line turned into its toolbar. The old expand button is gone:

- **View: Week, Month or Year.** The one you pick is how Schedule opens from then on.
  - **Week:** the day strip and that week's shifts.
  - **Month:** the calendar with a dot on each day with a shift, and a count of shifts.
  - **Year:** twelve small months with shift days marked; click a month's name to open it.
- **‹ ›** step back and forward a week, month or year, and **Today** comes back.
  - Where you stepped to starts fresh at today on each visit. This is on purpose: a calendar that opened on an old month would read as if that were now.
- **Click a day** to list that day and after.
- **+** adds a shift: job, day, Night / Day / Evening (which fills the times) or Other, and start and end.
  - The calendar jumps to the new shift.
  - A shift you added shows ✎ to change it in the same form, and ✕ to remove it.

## Round 5

Round 4, with Activity's controls moved up into its header line, next to Schedule's:

- **⌕** opens a search row above the list (and closes it again). Escape in the box clears the search and closes the row.
- The **Filter** icon opens the same menu as before. A count on the icon shows how many filters are on, and the "Showing …" line stays under the header.
- **Newest / Oldest** flips the order of days and entries. The "Seen before this" line only shows when reading newest first.
- **✓** marks everything as seen, and greys out when nothing is new.
- When search is closed and nothing is filtered, the list starts right under the header.
- **One gap everywhere:** every split between panels is the same 8px gap. That covers the sidebar, columns, stacked panels, the bottom panel and chat. Before, only stacked panels had it and the rest had a thin line.
- **Rounded cards:** every panel is a card with 10px corners on the page colour. The workspace keeps the same 8px on every side, so no card sits against the top bar, the sidebar or the window's edge. This replaces the seamless look and the "Compare" button.
- **Tighter Schedule toolbar:** ‹ Today › now sit together as one small bordered control, instead of three loose buttons where Today ran into the arrows.
- **Rounded dropdowns:** Schedule's view picker and the shift form's Job and Shift fields open a rounded menu, like the design kit's Selector (12px corners, 6px options), not the browser's square list. The other menus use the same 12px corners. In the app these are the kit's `Selector` and `DropdownMenu`.
- **One scroll area in Activity:** the panel no longer scrolls around the feed. If the panel is shorter than the feed, the feed shrinks to fit and only its list scrolls.
- **＋ asks what to add**, as the app does: Shift, Interview, Offer decision or Task. Interview and offer decision show while the occupant is applying for jobs. Round 4 had wired ＋ straight to the shift form; that was a shortcut, not a decision. Each kind has one form to add and change it, and ✎ / ✕ in the agenda.
- **New shift types:** shift types belong to a job. In the add-a-shift form, the Shift list ends with "＋ New shift type…", which asks for a name and times and keeps the type for that job (a box you can untick). A job with no types yet (Giants Direct) opens straight to that, with a line saying so. The picked type can be changed ("Change …", same fields) or removed ("Remove it").
- **Next steps rows as in the app today:** top-aligned rows with a 28px rounded tile (blue, or gold for current and story) and a thin line between. A first try gave each step its own rounded row; that wasn't what was asked, so it was undone.

The search row being open, the order, and the filters are remembered.

## When this is built into the app

- **The top bar stays as it is in the app today.** The only additions are the workspace controls on its right: ＋ (add a panel), the sidebar, bottom panel and chat toggles, and the Layout menu. The prototype's top bar is a stand-in, not a redesign.
- **The sidebar (Home, Career History, My Network, Tools…) keeps the app's current design.** Only the gap beside it follows this prototype.
- **Next steps keep the app's current rows.**
- What changes is the area of panels: rounded cards with the same gap on every side, dragging and stacking, the Schedule and Activity toolbars, and layouts per page.

Each file opens on its own in a browser. Choices are kept in the browser's
storage; "Forget my choices" clears them.
