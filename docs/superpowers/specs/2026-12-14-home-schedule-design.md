# Home schedule card

## Why

Home now shows where the occupant has been: the role they're in, a timeline by group, next steps. It doesn't show what's coming. The occupant wants an active schedule on Home, as its own card on the right where the role card is, so Home also answers "what's next this week and this month".

Docier already stores dated things for a job search: interviews, offer decision deadlines and tasks with due dates. The server has routes for them, but no screen adds them, so today they only exist if something other than the occupant writes them. The schedule card is where they become visible and where the occupant adds, changes and removes them.

## Goals

- Home's right column holds two cards: a **Schedule** card on top and the existing role card under it.
- The Schedule card shows a month with busy days marked, and a "Coming up" list of the next items.
- From the card the occupant can add, change and remove an **interview**, an **offer decision**, and a **task with a due date**.
- The Opportunities page shows the same items and opens the same forms.

## Non-goals

- No new kind of record. Only interviews, offers and plan tasks, the kinds Docier already has (occupant's choice: "existing kinds only for now").
- No outside calendar. Google Calendar is read-only and assistant-only today. Showing its events on the card is a later step.
- No change to the activity panel (occupant: "don't make changes to the activity panel just yet"). When it opens, the right column is squeezed as the role panel is today, and on a narrow window the cards drop below the timeline as they do now.
- No reminders, notifications or recurring items.
- No change to application stages or the offer's status (offers stay "considering", as the server sets them).

## Anti-goals

- An empty card that looks broken. With nothing scheduled, the card still shows the month and says how to add something.
- A second set of forms. Each kind has one form, used on Home and on Opportunities, for adding and for changing (AGENTS.md: the fields used to add a record are the fields used to change it).
- Anything that can be added from the card but not changed or removed from it.
- The timeline getting narrower because of the card. The right column keeps its current width (the role panel's).

## Constraints

- Management logic in `core/`. Turning interviews, offers and tasks into schedule items, sorting them, grouping by day and marking busy days all live in `core/` and are tested there.
- Existing reading and checking stays the one reading: `prepareInterview`, `prepareOffer` and `preparePlan` in `core/career-management.ts`. Any new task reading lives beside them.
- Data comes from `GET /api/career-management` (`server/career-management.ts:38`), which already returns `applications`, `interviews`, `offers` and `plans` with their `tasks`. Rows are snake_case (`scheduled_at`, `decision_due_at`, `due_on`).
- Existing routes: `POST /api/applications/:id/interviews`, `PUT`/`DELETE /api/interviews/:id`, `POST /api/applications/:id/offers`, `PUT`/`DELETE /api/offers/:id`, `POST`/`PUT`/`DELETE /api/plans`.
- **Tasks have no routes of their own.** Changing a plan's tasks today replaces every task (`server/career-management.ts:583-585`), which gives each one a new id and resets its status to `todo`. Changing one task from the card must not do that, so tasks get their own routes: add one to a plan, change one, remove one.
- Backups: `career_tasks`, `interviews` and `offers` are already in export and restore. No new table or column.
- The welcome tour's Home anchors stay where they are. Releases review the tour (AGENTS.md); this change adds no tour step.
- Design kit `@astryxdesign/core`, lucide icons, Docier's colors and the Geist font. No new dependencies.

## Approaches

1. **Add, change and remove from the card** *(chosen)*. "＋ Add" offers Interview, Offer decision and Task. Clicking an item opens the same form, filled in, with Save and Remove. Opportunities shows the same items and opens the same forms. Everything works from Home.
2. The card only shows dates, and adding and changing happen on Opportunities. A simpler card, but adding anything means leaving Home, and it still needs the same forms built on Opportunities.
3. Like 1 but without offers. One fewer form, but offer deadlines are some of the dates that matter most.

## The design

### This release: tasks now (occupant's choice)

Opportunities is one of the areas left out of the January release (`core/release-areas.ts`): it's out of the sidebar, and a link to it opens Home. Interviews and offers belong to an application, and applications start only on Opportunities. So while `isHiddenArea("opportunities")` is true:

- "＋ Add" on the card opens the Task form directly, with no menu.
- The empty card reads "Nothing scheduled. Add a task with a due date."
- Interviews and offers already stored (by a restore, say) still show on the card. Clicking one opens its form, where it can be changed or removed (builder's call, so nothing on the card is read-only).
- The interview and offer forms, the "＋ Add" menu, and the Opportunities page changes are all built and tested now. They come on by themselves when Opportunities is taken off the hidden list. The card decides with one flag, derived from `isHiddenArea("opportunities")`, so tests can turn it on.

Everything below describes the full design, as it is once Opportunities is back.

### Layout

- Home's right column (where `RoleInspector` sits) becomes a column of two cards, with a gap between them, on the page background.
- **Schedule** is on top, and the role card is under it, unchanged in content.
- The column scrolls if both don't fit. The Schedule card doesn't grow past its content.
- At the narrow width where the role panel drops below the main column today, both cards drop below it in the same order.

### Schedule card

- **Header:** "Schedule", the month and year with previous and next buttons, and a "＋ Add" button.
- **Month grid:** weeks start on Sunday, and days outside the month are dimmed. Today is filled navy. Each day with items shows up to three small dots, one per kind present: interview navy-blue, offer decision rust, task olive.
- **Picking a day:** clicking a day selects it, and the list below shows that day's items under the heading "{Weekday} {day}". Clicking it again, or "Coming up", goes back to the coming-up list.
- **Coming up:** after any Overdue group, items from today on, soonest first, grouped by day ("Today · Mon 14", "Tue 15"). At most 4 show, then "Show all N", which expands the list in place.
- **An item row:** a time ("10:00") or "Due" for things without a time, a colored mark for its kind, a title and a second line.
  - Interview: "Interview · {organization}" over "{opportunity title} · {kind, when not 'interview'}".
  - Offer decision: "Offer decision · {organization}" over the offer's summary.
  - Task: the task's title over "Task · {plan title}".
- **Overdue (occupant's choice):** Coming up starts with an "Overdue" group, its heading in rust, listing tasks not done and offer decisions still open whose date is before today, oldest first. It is left out when nothing is overdue. Past interviews are never overdue. Overdue items count toward the 4 shown before "Show all N".
- **Other past items:** done tasks and past interviews don't show in Coming up. All past items still show when you pick a past day, and their dots stay on the grid.
- **Empty card:** the month grid, and "Nothing scheduled. Add an interview, an offer decision or a task."
- The card is a labelled region ("Schedule"), the grid is keyboard-reachable, and each day has an accessible name with its item count ("Tuesday, December 15, 1 item").

### What counts as an item

- **Interview:** every interview, dated by `scheduled_at`.
- **Offer decision:** an offer with a `decision_due_at`, whose application isn't `accepted`, `declined`, `withdrawn` or `rejected`. Offers without a date don't show.
- **Task:** a task with a `due_on` whose status isn't `done`, in a plan whose status isn't `completed`. Tasks without a date don't show. A done task still shows on its own day when you pick that day.

### Dates and times

- An interview's `scheduled_at` is entered as a local date and time, and stored as `YYYY-MM-DDTHH:mm` with no time zone. The occupant reads it on the same computer.
- Offer `decision_due_at` and task `due_on` are dates, stored as `YYYY-MM-DD`.
- Reading is lenient (builder-check call): seconds and a `Z` or offset are accepted and converted to local time, and a date-only interview counts as untimed ("Due"-style, shown without a time). A stored value that still doesn't parse shows in the item's form, where it can be fixed, but doesn't appear on the grid or in Coming up.
- The server keeps accepting what it accepts today: no new date rejections in `prepareInterview` or `prepareOffer`. `prepareTask` accepts the same as `preparePlan` does for a task's `dueOn`.
- "Today" is the computer's local date.

### Forms (one per kind, on Home and Opportunities)

Each opens as a dialog. Adding opens it empty; clicking an item opens it filled in, with Remove.

- **Interview:**
  - Application: a picker listing the occupant's applications as "{opportunity title} · {organization}", excluding those that are `withdrawn`, `rejected` or `declined`. It's fixed when changing an interview, since the server doesn't move an interview between applications.
  - Kind: Phone screen, Interview, Panel or Final, plus Other, which takes free text. Stored in `kind`.
  - Date and time: required.
  - Notes: optional.
- **Offer decision:**
  - Application: the same picker, fixed when changing.
  - Summary: required.
  - Decide by: a date, optional in the server. An offer without one doesn't appear on the card, and the form says so.
- **Task:**
  - Title: required.
  - Due date: optional. The form notes that a task without a date won't appear on the schedule.
  - Plan: a picker of plans that aren't completed. Its last option is "New plan…", which shows a plan title field. Saving creates that plan (with the default horizon, as Opportunities does) and then the task.
  - Done: a checkbox, shown only when changing a task. It sets the status to `done`, or back to `todo`.
- **With no applications:** the Interview and Offer forms show "Start an application on Opportunities first" with a link that opens Opportunities, instead of the picker.
- **Removing:** confirms with the item's title ("Remove the interview with Jefferson Health?"), using the same confirm pattern as the rest of Home.
- **After saving or removing:** the card and Opportunities reload `GET /api/career-management`.

### Task routes (new)

- `POST /api/plans/:id/tasks` with `{title, dueOn}` adds one task with status `todo`, and returns it.
- `PUT /api/tasks/:id` with `{title, dueOn, status}` changes one task. A field left out keeps its value. Status must be `todo`, `doing` or `done`.
- `DELETE /api/tasks/:id` removes one task.
- Each checks that the task's plan belongs to the occupant (404 otherwise), and reads input through one `prepareTask` in `core/career-management.ts`, shared by adding and changing.
- Changing a plan's tasks through `PUT /api/plans/:id` keeps working as it does.

### Opportunities page

- Each application row lists its interviews and offer decisions under it, each opening the same form. An "Add interview" and an "Add offer" action sits on the row, opening the form with that application already picked.
- Each plan lists its tasks, each opening the same task form, with an "Add task" action that has the plan already picked.

## Left to the builder

- The exact component split, and where the forms live in `web/src/` (they're shared by Home and Opportunities).
- How Home loads career management data (alongside its current loads, or within the card).
- "New plan…" saves in two steps (plan, then task). If the task fails, the new plan stays, and the form shows the error so the occupant can retry against it.
- A stored interview kind outside the presets opens as Other with its text. Unchecking Done on a task sets it to `todo`.
- Exact spacing and type sizes, within the existing Home look (`.superpowers/brainstorm/1131-1797257861/content/home-schedule-card.html` is the reference mock: "Schedule above the role", activity closed).
- Test fixtures and how existing server tests are extended.
