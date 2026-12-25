# Home top bar: Add, Requests and Import

Short design. Approved pieces come from the mockups reviewed on 2026-12-15.

## Why

The Home title row ("Home · 6 jobs · 14y 7m working · 1 school", Import
resume, Add role ▾) takes a full row above the cards. The occupant wants that
space back, and the two actions in it moved to places that are there on
every page.

## Goals

- Home starts with its cards. The title row is gone: no "Home" label, no
  job count, no working time, no school count.
- Add sits in the window's top bar as a round "+" that opens into "+ Add ▾".
- Requests in the top bar gets the same opening behaviour and a dark blue fill.
- Import becomes an Upload icon in the avatar row at the bottom of the side
  menu, with a menu of what can be brought in.

## Non-goals

- The cards keep their own add buttons. The Schedule card's "+ Add" (shifts,
  interviews, offers, tasks) stays as it is.
- No change to the Requests window, its tabs or its Relay warning.
- No new import abilities. The Import menu only offers flows that already work.

## Anti-goals

- Anything in the bar that jumps, flickers or covers another control while
  the mouse passes over it.
- A menu item that does nothing, or a second form for adding a role that
  differs from the one used to change it.

## Approaches considered

1. **Add as a labelled "+ Add ▾" button.** Clear, but about 80px of bar.
2. **Add as a round "+" icon.** Smallest, but the meaning rests on a tooltip.
3. **Add inside the Career menu.** No new button, but hard to find.

Picked: 1 and 2 together. A circle at rest that opens into the labelled
button on hover or keyboard focus. Its place in the bar may change later; the
search command and shortcut (below) keep it reachable wherever it ends up.

## The design

### Top bar (`HomeBar`)

Order after the search: `[+]` Add, then `[Rq]` Requests.

- Both are 22px circles inside a 30px hit area, the size Requests is today.
- Add: plain style (white fill, the bar's border colour, navy "+").
- Requests: navy fill, white "Rq".
- On hover or keyboard focus each widens **to the right** into a pill:
  "+ Add ▾" and "Rq Requests ▾". The pill grows in the row, so a widening Add
  slides Requests along rather than covering it.
- Widening waits about 150ms after the pointer arrives and stays about 150ms
  after it leaves, so sweeping across the bar does not open them. Keyboard
  focus opens at once. The pill stays wide while its menu is open.
- Touch: no hover. A tap opens the menu straight away.
- Narrow windows: both stay circles.
- Each has a tooltip and an accessible name ("Add", "Requests" or
  "Requests, N waiting on you").

**Add menu:** Job, Internship, School. Each does what "Add role ▾" does today
(`onStart(kind)`): opens Career History with that kind's add form, the same
form used to change a role.

**Requests menu:** New request, Sent, Received, History. Each opens the
Requests window on that tab. The waiting count stays visible: a badge on the
circle, and inside the pill when open ("Rq Requests 2 ▾").

### Avatar row (`AccountMenu`)

An Upload icon button sits beside the settings gear, tooltip and menu heading
"Import". Its menu:

- **Read a resume…** opens the resume import (today's "Import resume").
- **Update from a newer resume…** compares a resume against saved roles and
  applies the chosen changes. That compare view is reachable only during
  first-run setup today; this item reuses it. If it cannot be offered from
  Home without new compare logic, the item is left out of this change.
- **Restore a backup…** opens the existing restore window.

### Search and shortcut

- Search (Ctrl K) gains "Add a job", "Add an internship" and "Add a school",
  doing the same as the Add menu.
- A keyboard shortcut opens the Add menu. Proposed: Ctrl N, unless something
  in the app or the desktop window already uses it.

### Home (`HomeWorkspace`, `WorkspaceHeader`)

- `WorkspaceHeader` is removed, with its facts list and buttons.
- Home keeps one level-one heading, "Home", hidden from sight but still read
  by screen readers, so heading navigation and the page's title stay.
- Home with no roles keeps its "Read a resume" start choice; check it reads
  well without a header above it.

## Left to the builder

- Exact colours come from the existing tokens for navy, the bar border and
  focus rings.
- Whether the two menus are Astryx `DropdownMenu` or the bar's own menu
  pattern: match the bar's existing menus.
- Tests replace the `WorkspaceHeader` ones and cover each menu item's action,
  the waiting badge in both states, keyboard opening, and search commands,
  and keep the check that Home has exactly one "Home" heading.
