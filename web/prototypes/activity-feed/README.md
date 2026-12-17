# Activity feed

A redesign of Activity (and the History behind it), as a feed instead of a
card. You should see much more at a glance, read any entry without losing
your place, and tell at once what is new.

The approved design is `index.html` (round 3).

| Round | File | What it tried | Decided |
| --- | --- | --- | --- |
| 1 | `01-feed.html` | See round 1 below. | One-line entries and the reading pane are better. The stacked pills are not: filters belong behind one filter button. |
| 2 | `02-filter-menu.html` | See round 2 below. | Filter button kept, with the job choice inside its menu. The panel should not be a fixed, page-filling size: bring back the scrolling box from the card in the app. |
| 3 | `03-scroll-box.html` | See round 3 below. | **Approved.** Saved as `index.html`. |

## Round 1

- **One line per entry:**
  - an icon and colour for the kind (shift, change, note, milestone, achievement);
  - the job, a short summary, and how long ago.
- **Days with sticky headings:** each heading shows its count and how many are new.
  - This week and Earlier start folded.
  - Click a heading to fold or unfold it, and that is remembered.
  - While you search or filter, every day opens.
- **Chips that combine:** pick Changes and Notes together, for example. Search and "All jobs" sit above the chips, and Clear resets them.
- **A reading pane:** clicking an entry opens it beside the list when the panel is wide, or over the list in the Home column (Back returns to the list).
  - ↑ and ↓ move between entries, and Escape closes the pane.
  - The pane shows what changed (was → now) and actions such as Open the job, Undo this change, Edit and Delete.
- **New since your last visit:** a gold dot on new entries, a "Seen before this" line, a count in the header, and ✓ to mark all as seen.

The chips, job, search, folded days, the open entry and the width are
remembered. "Pretend I left and came back" and "Forget my choices" are
prototype controls only.

## Round 2

Round 1, with the pills replaced by one **Filter** button beside the search box:

- It opens a menu with a **Show** list (Shifts, Changes, Notes, Milestones, Achievements) and a **Job** list. Both have counts, the kinds tick together, and you pick one job.
- The button shows how many filters are on.
- A plain line under the search says what is filtered ("Showing Changes, Notes · Giants Direct") with Clear, so nothing is hidden by surprise.
- The menu closes with Done, Escape, or a click outside. What you pick is remembered.

## Round 3

Round 2, with the list back in a scrolling box like the Activity card in the app:

- The panel is only as tall as its content. The entries scroll inside a bordered box with a thin scroll bar that turns gold on hover.
- Drag the grip on the box's bottom edge to make the list taller or shorter. Double-click the grip for the usual size, or use ↑ and ↓ on it. The height is remembered.
- Under the box: how many entries show ("14 of 14 entries"), and "Back to the top" once you have scrolled down.

Each file opens on its own in a browser.
