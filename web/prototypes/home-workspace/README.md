# Home workspace

Home's cards were taller than their content, so two stacked ones already
scrolled. This design makes Home one flexible workspace: panels that take only
the room they need and that the occupant can resize, move, fold, and keep that
way. It works the way a code editor's panels do.

Every choice is remembered (the project rule in `AGENTS.md`), and a reset
brings back the default.

| Round | File | What it tried | Decided |
| --- | --- | --- | --- |
| 1 | `01-seamless-panels.html` | See the list below. | Waiting for review. |

What round 1 tried:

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

The file opens on its own in a browser. Choices are kept in the browser's
storage; "Forget my choices" clears them.
