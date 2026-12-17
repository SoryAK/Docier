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

2. **`02-period-picker.html`.** Liked round 1. The ‹ › arrows move out of the header and sit beside the period's name ("‹ December 2026 ›"), so the header keeps room for "Schedule" with only Today, Week/Month/Year and ＋.
   - **Go to a month.** Clicking the name opens a picker: type a year (or step it with ‹ ›), then pick a month. Week view lands on the week that holds the 1st.
   - **Go to a year.** In Year view, the same picker types or picks a year.

## Decided so far

- The list of kinds stays at Event, Shift and Task. What makes an entry specific (a training, a visit, a call) is its title and details, not a new kind.
- Interviews and offer decisions stay with the application, which they move along.
- Round 1's form and ranges are liked.
- Stepping arrows belong beside the period, not in the header.
- A period can be jumped to directly, without clicking through.
