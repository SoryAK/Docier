# Schedule: one add form, events that span days, and click to read

Approved look: `web/prototypes/calendar-events/index.html` (round 4). Rounds and decisions: that folder's README.

## Why

- **Kinds stay few.** Adding to the calendar meant picking a kind first, and every new situation would grow that list. Instead, the list stays at three kinds, and what makes an entry specific (a training, a visit, a call) lives in its title and details.
- **Ranges.** Some things run for days, like two weeks of training, and the calendar should show them as they happen.

## Goals

- **One add form.** ＋ opens it with the title first, then **Event · Shift · Task**, with Event as the default.
  - **Event** (new): a title, a first and last day, All day or start and end times, an optional job, and notes.
  - **Shift**: as today (job, day, times, repeat weekly). Part 4's shift types go here.
  - **Task**: a title, a due date, and Done.
- **Interviews and offer decisions** are added and changed on their job application. Schedule shows them; reading one offers "Open the application".
- **Ranges show as they happen.** An event that spans days is one bar across the days in Month (continuing across weeks), sits in an "All day" strip in Week, and shades its days in Year.
- **A click reads.** A click on any item opens a card to read it: a colour mark, the title, its kind, when (a range gives its days), the job and the notes. ✎ Edit opens the form in place, with Delete and ✕ beside it. Cancel goes back to reading.
- **The header** holds Schedule, Today, Week/Month/Year and ＋.
  - The ‹ › arrows sit beside the period's name in the body.
  - Clicking the name opens a picker: type a year, then pick a month. In Year view, type or pick a year.
- **Coming up** has a fixed height of about four rows and scrolls inside itself.
  - Picking a day shows that day's items instead ("day 2 of 12" for a range), with ＋ Add and ✕.
  - ＋ in the header adds on the picked day.
- **In the side column,** Month shows busy days as thin coloured marks, and a range stays one line.
- **Show filter:** Events joins the Show filter.
- **Remembered:** the view stays remembered as today. A picked day starts fresh, as part 2 decided.

## Non-goals

- No new kinds beyond Event, Shift and Task in the form.
- No adding interviews or offers from the calendar.
- No drag to move or resize events, invitations, reminders, or repeating events (repeat stays a shift feature).

## Constraints

- Logic lives in `core/`: an event's days, lanes for bars across a week, range text, and the period picker's targets. React only renders.
- Create, read, update and delete stay together; the fields that add an event are the fields that change it.
- Events are stored by the server like the other records (SQLite), with an optional job. When a job that has events is removed, the confirmation asks: a box, unticked, reads "Also remove its N events from Schedule". Left unticked, the events stay and lose the job; ticked, they go with it. The box starts unticked each time, since it removes records.
- The top bar and sidebar are untouched.

## Approaches

- **New event record (chosen).** Events are stored on their own, with a first and last day.
- **Stretch tasks to have an end day.** Rejected: a task belongs to a plan and has no times.
- **Stretch shifts to span days.** Rejected: a shift is one day of work at a job, and its repeat and rest rules assume that.

## Left to the builder

- **Storage:** the table and API shape.
- **Range ordering:** how bars order within a week (the prototype puts ranges first, then the longest).
- **Picker keyboard:** keyboard details of the picker.
- **Build order:** whether this comes before part 4 (shift types). The shift tab is where part 4 lands.
