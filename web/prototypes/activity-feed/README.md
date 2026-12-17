# Activity feed

A redesign of Activity (and the History behind it), as a feed instead of a
card. You should see much more at a glance, read any entry without losing
your place, and tell at once what is new.

| Round | File | What it tried | Decided |
| --- | --- | --- | --- |
| 1 | `01-feed.html` | See round 1 below. | One-line entries and the reading pane are better. The stacked pills are not: filters belong behind one filter button. |
| 2 | `02-filter-menu.html` | See round 2 below. | Waiting for review. |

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

Each file opens on its own in a browser.
