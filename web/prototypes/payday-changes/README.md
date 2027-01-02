# Payday changes

The "Change this payday…" screen from the pay schedules design ("Changing a
payday"). The occupant asked that it not be crammed: it opens with one
question, "What happened?", and shows only the fields that answer needs.
"How many paydays" appears only for a different rate (and, folded, for not
paid), and optional fields such as why or the amount stay folded until wanted.
Every round uses the same sample month (December 2026, Penn Medicine biweekly,
Registered Nurse and Unit Clerk), starts with Registered Nurse's Dec 24 payday
open, and has an existing change on Dec 10 to try ✎ Edit and Remove this
change. Each file opens on its own in a browser; "Start over" resets it.

## Rounds

1. **`1.html`: a small dialog, one question first.** The opened payday sits
   beside the month. Change this payday… opens a small dialog whose first step
   is a short list of six answers as large rows; picking one swaps to that
   answer's few fields, with "‹ What happened?" to go back. It is the
   calmest screen, one thing at a time, but the dialog hides the month, so
   the new mark is only seen after saving, and changing the answer takes a
   step back.

2. **`2.html`: the opened payday grows in place.** A payday opens as a card
   beside its day on the month, and Change this payday… grows that same card:
   the answers as a row of chips, the picked answer's fields beneath. No
   dialog and no steps, so switching answers is one click and the month stays
   in view, but six chips are more to read at once, and the card gets tall
   for a different rate.

3. **`3.html`: a side sheet that unfolds a step at a time.** A sheet comes in
   from the right and the page makes room for it, so the month and Coming up
   stay visible and a saved change shows its mark at once (for example
   "Payday · Registered Nurse · Not paid" in both). The payday is summarised on
   top; "What happened?" is a list that folds to one line once answered (with
   Change), and fields unfold one at a time (a different rate asks the rate,
   then how many paydays). It has the most room and context, at the cost of a
   larger surface for what is often a one-field change.

Revised 2026-12-19, before any pick: the occupant decided paydays show no
estimate for now, since the hours actually worked can't be known yet. All
three rounds dropped the estimate from the opened payday, the dialog's header,
the amount fields and the rate preview. A payday now reads as that job's
payday, with the days it pays for.

Decision (2026-12-19): round 2. The opened payday grows in place, with the
answers to "What happened?" as chips and only that answer's fields beneath.
`index.html` is that round; `2.html` stays as it was shown.
