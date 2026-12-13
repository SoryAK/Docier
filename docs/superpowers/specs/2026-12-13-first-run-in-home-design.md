# First run as a page inside Home

**Why:** first run filled the whole window, so the app didn't look like the
desktop program it becomes once setup is done. Testers should see the same
window from the first second.

**Approaches (shown as mockups):** A, first run as a page inside Home (chosen); B,
the four steps listed in the side panel; C, first run as a card over Home. B changes
the panel's shape when setup ends. C is a dialog, which blocks the bar's window
buttons.

**Design:**
- First run uses Home's frame: the top bar, the side panel on the left, the step
  card in the main area at its normal size, and the status bar.
- The side panel's top row reads "Get started · N of 4" and is the current page.
  Home, Career History, My Network, My Docs, My Tools, Gallery and Canvas are shown
  dimmed and do nothing until first run is done (title: "Available once first run is
  done").
- The status bar shows the Relay as not published and Saved on this computer. Its
  Relay box isn't a button during first run, since there's nothing to publish.
- The progress line and the steps stay inside the card, as they are today.

**Left to the builder (my calls):** no account row at the foot of the panel during
first run; long steps scroll inside the main area.
