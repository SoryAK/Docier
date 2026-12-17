# Calendar events: one add form, and events that span days

Schedule's add flow, reworked so the list of kinds stays small and an event can run across days (two weeks of training, say).

## Rounds

1. **`01-add-form-and-ranges.html`.**
   - **The form.** ＋ or a click on a day opens one small form: the title first, then **Event · Shift · Task**.
     - **Event** (new) has a first and last day, All day or start and end times, an optional job, and notes.
     - **Shift** keeps a job, a day, the job's shift types (where part 4's "＋ New shift type…" goes) and Repeat weekly.
     - **Task** has a title, a due date and Done.
   - **Where it shows.** An event that spans days is one bar: across the weeks in Month, in an All day strip in Week, and as shaded days in Year.
   - **Interviews and offer decisions** are added from their job application. On the calendar they only show, with "Open the application".
   - **Change and delete.** A click on any item opens the same form to change it, with Delete.

## Decided so far

- The list of kinds stays at Event, Shift and Task. What makes an entry specific (a training, a visit, a call) is its title and details, not a new kind.
- Interviews and offer decisions stay with the application, which they move along.
