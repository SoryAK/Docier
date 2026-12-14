# Work shifts on the Home schedule card

Builds on [the Home schedule card](2026-12-14-home-schedule-design.md), on the same branch. It changes two of that design's non-goals:
- It adds one new kind of record, a posted shift.
- It adds one creation helper, "repeat weekly", that makes separate shifts. Nothing in Docier repeats on its own.

## Why

The occupant meant "schedule" in both senses: the job search, and the shifts they work. Someone working a job while looking for the next one plans around their shifts. For example, Tuesday's night shift sits beside Wednesday's interview. Home's Schedule card should show both, so clashes and free days can be seen at a glance.

Docier already keeps a role's **named shifts** (for example "Day 07:00–19:00" or "Night 19:00–07:00") and a free-text schedule note in the role's work setup (`core/role-work-setup.ts`). It doesn't know which days the occupant works which shift, so nothing can go on a calendar.

## Goals

- **Adding shifts:** the occupant adds the shifts they've been given, date by date. This is the posted-schedule model, the occupant's choice over a fixed weekly pattern or a rotation.
- **Filling in times:** a shift can start from one of the role's named shifts, which fills in the times, or use custom times.
- **Repeating:** "Repeat weekly until" adds the same shift on the same weekday each week up to a date. This covers the steady parts of a schedule.
- **Changing shifts:** every shift can be changed or removed on its own. Removing one that came from a repeat offers "Just this shift" or "This and the later ones".
- **On the card:** shifts show on the Schedule card's month, in Coming up and on a picked day, with their own colour and their times.

## Non-goals

- **No fixed weekly pattern and no rotation cycle.** Repeat weekly is a helper that writes separate shifts.
- **No shift list on the role page, the role settings or Opportunities.** The card is where shifts are added, changed and removed. The role's named shifts are still edited where they are today.
- **No hours totals, pay, overtime or clock-in.**
- **No import from employer apps or calendars, and no export.**
- **No conflict warnings.** Clashes are left for the occupant to see.
- **No change to the activity panel** (the standing instruction).
- **Not given to the assistant in this change.**

## Anti-goals

- **Shifts must not be shared.** The role's work setup can be shared on the public map with its share switch, but posted shifts never are. They don't go into the work setup, any publication, any projection or any snapshot.
- **Editing a named shift must not rewrite history.** Renaming or deleting a role's named shift leaves shifts already posted unchanged.
- **The card must not fill up with shifts.** Shifts count toward Coming up's first 4 like any other item, and "Show all N" opens the rest.

## Constraints

- **Layering:** logic lives in `core/`, routes in `server/app.ts`, storage in `server/` (AGENTS.md).
- **Add, read, change and remove stay together on the card.** The fields used to add a shift are the fields used to change it. "Repeat weekly until" is the exception: it isn't stored on a shift, and it only decides how many shifts are written. A shift made by a repeat is changed one at a time.
- **Backups:** a backup includes shifts and a restore brings them back (`server/portability.ts`).
- **Removing a role removes its shifts** (`server/work-map.ts`, the remove-role transaction).
- **Times are wall-clock local times** ("HH:MM", 24-hour) with no zone stored. A 19:00 shift is 19:00 wherever the occupant is. This matches how a role's named shifts are stored.

## Approaches

1. **A shift table (chosen).** Each posted shift is a row with its role, date, start, end, name, note and the repeat it came from. Finding a week's shifts is a plain query, each shift is its own record to change or remove, and privacy is simple because nothing that gets published reads this table.
2. **Inside the role's work setup.** Rejected. The work setup is one block of role details with a share switch onto the public map. It can't be searched by date, and it would grow week by week.
3. **As plan tasks.** Rejected. Tasks have a due day and "done", not start and end times. A shift isn't something you finish.

## The design

### Storage

A new table, `role_shifts`, in `server/db.ts`:

| Column | Meaning |
|---|---|
| `id` | text, primary key |
| `occupant_id` | the occupant |
| `role_id` | the `work_history` row it belongs to |
| `day` | `YYYY-MM-DD`, the day the shift starts |
| `start_time`, `end_time` | `HH:MM`. An end earlier than the start runs overnight. |
| `name` | optional label, e.g. "Night". Copied from the named shift, never linked to it. |
| `note` | optional |
| `series_id` | text or null. Shifts written by one "Repeat weekly until" share it. |
| `created_at` | when it was written |

Add an index on `(occupant_id, day)`.

**Backups:** `role_shifts` is added to `directTables` and to `restoreOrder` after `work_history` in `server/portability.ts`.

**Removing a role:** the remove-role transaction in `server/work-map.ts` deletes the role's shifts.

### Core (`core/role-shifts.ts`, new)

`prepareShift(input)` checks what the form sends and returns `{day, start, end, name, note}` or one of these errors:
- `shift-day-invalid`: not a real calendar date.
- `shift-time-invalid`: start or end isn't `HH:MM`, or start equals end.
- `shift-repeat-invalid`: "repeat until" is before the day, or more than 364 days after it.

Name and note are trimmed, with the same length limits as the work setup (200 and 2000 characters).

`weeklyDays(day, until)` returns the days `day`, `day + 7`, and so on up to `until` inclusive. It stays correct across month ends, year ends and daylight-saving changes, because it does calendar arithmetic on dates, not 24-hour steps.

`shiftLength(start, end)` gives the minutes, adding 24 hours when the shift runs overnight. The card uses it to write "19:00–07:00".

**Builder's call:** `shiftLength` exists for the overnight display. The card shows times, not lengths.

### Schedule (`core/home-schedule.ts`)

The feed (`ScheduleFeed`) gains a list of shifts, each with its role's title, organization and whether the role is current.

`ScheduleKind` gains `"shift"`. A shift becomes an item when its role is current. It appears with:
- `day`: the shift's day;
- `time`: its start;
- `title`: its name, or "Shift" when it has none;
- `detail`: the role's organization, or the role's title when there's no organization;
- `done`: false, and `open`: false.

The display time reads `start–end`, e.g. "19:00–07:00".

Shifts are never in Overdue. A past shift is simply in the past.

In Coming up and on a picked day, items on the same day keep today's order: items with no time (tasks, offer decisions) first, then timed items by time. A 07:00 shift therefore comes before a 10:00 interview.

### Routes (`server/app.ts`, storage in `server/role-shifts.ts`)

- **`GET /api/shifts`** returns `{shifts:[…], roles:[…]}` for the occupant.
  - `shifts` are ordered by day, then start time. Each carries `id`, `role_id`, `day`, `start`, `end`, `name`, `note`, `series_id`, `role_title`, `organization`, `role_current` and `series_size`, the number of shifts still stored in its series (1 when it has none).
  - `roles` lists every current role, and every role that has a stored shift. Each role carries `{id, title, organization, current, namedShifts:[{id, name, start, end}]}`, with the named shifts read from the role's work setup.
  - This one call gives the form everything it needs: the card makes no other fetch for roles.
- **`POST /api/roles/:id/shifts`** takes `{day, start, end, name, note, repeatUntil?}` and returns 201 `{shifts:[…]}`.
  - It writes one shift, or one per week through `repeatUntil`.
  - Repeated shifts share a new `series_id`.
  - If the role isn't the occupant's, the response is 404.
- **`PUT /api/shifts/:id`** takes `{roleId, day, start, end, name, note}` and returns `{shift}`.
  - It changes this shift only, and it keeps the shift's `series_id`.
  - The role can be changed to another of the occupant's roles. Changing the role takes the shift out of its series (`series_id` becomes null), so a series always belongs to one role.
- **`DELETE /api/shifts/:id?scope=one|following`** returns `{ok:true, removed:N}`.
  - `one` is the default.
  - `following` removes this shift and every shift in the same series whose day is the same or later.
  - On a shift with no series, `following` removes just that shift.
- **Errors:** an unknown shift returns 404. Errors use the existing `careerError` shape, with the codes above.

### Card (`web/src/ScheduleCard.tsx`)

- **Loading:** the card loads `/api/career-management` and `/api/shifts` together. If either fails, it shows "Could not load your schedule." as today.
- **The Add menu:** "＋ Add" always opens a menu.
  - **This release:** Shift, then Task.
  - **When Opportunities is back:** Shift, Interview, Offer decision, then Task.
  - It closes on Escape and returns focus to the button, as now.
- **Colour:** a shift's dot and marker are gold, **#9a7412**. The other kinds keep their colours.
- **Rows:** a shift row reads "19:00–07:00 · Night · Penn Medicine". Clicking it opens the shift form to change it.
- **Empty card:**
  - This release: "Nothing scheduled. Add a shift or a task with a due date."
  - When Opportunities is back: "Nothing scheduled. Add a shift, an interview, an offer decision or a task."
- **Day names in the grid:** the count of items on a day includes shifts.

### Shift form (`web/src/ScheduleForms.tsx`, one form for adding and changing)

It uses the shared `FormDialog` and save guard. Its title is "New shift" when adding and "Change shift" when changing.

**Fields, in order:**
1. **Role:** the occupant's current roles, labelled "Title · Organization". When adding, it is preset to the only current role if there is just one. When changing, the shift's role is listed even if it's no longer current.
2. **Shift:**
   - The chosen role's named shifts ("Night · 19:00–07:00"), then "Custom times".
   - Picking a named shift fills Start, End and Name. Changing Start or End afterwards is allowed.
   - When changing, the field opens on the named shift whose name and times match, or on Custom times.
3. **Name:** shown only for Custom times. Optional.
4. **Date:** a date input.
5. **Start and End:** time inputs. When End is earlier than Start, a hint under them reads "Ends the next day".
6. **Note:** optional.
7. **Repeat weekly until:** an optional date. It is shown only when adding. While set, a hint reads "Adds N shifts", using `weeklyDays`.

**Errors:**
- `shift-day-invalid` reads "Choose a date."
- `shift-time-invalid` reads "Choose a start and an end time that differ."
- `shift-repeat-invalid` reads "Repeat up to a year after the first shift."

**Removing:**
- A shift with no series uses the shared confirm: "Remove this shift?"
- A shift whose series still holds other shifts (`series_size` > 1) asks "Remove the Night shift on Tue 15 Dec?" with two buttons, "Just this shift" and "This and the later ones". Without a name, it reads "the shift".

**No current roles:**
- The form shows "Shifts belong to a role you're in now. Mark a role as current to add shifts." with only Close.
- When changing a shift whose role has since ended, the form works as usual.

### Which roles take shifts

- Any role marked current (`is_current = 1`) can take shifts, whatever its kind. A school role can have clinical or placement shifts.
- An end date alone doesn't make a role not current. The flag decides, as elsewhere on Home.
- `POST /api/roles/:id/shifts` refuses a role that isn't current with 404 `role-not-current`. A shift can still be moved onto any of the occupant's roles when it is changed, so an ended role's shift can be corrected.

### Shift rows

- A shift item is clickable like the others: `open: false` only affects how decided offers look.
- `parentId` is the shift's role. The card finds the full shift (role, times, note, series) in the feed by its id when the form opens, as it does for tasks.
- A shift without a name has the title "Shift"; the role's organization, or its title, stays in the detail.
- The Date can be in the past, so a shift already worked can be logged. "Adds N shifts" counts every week from Date through the repeat date, past or not.

## Left to the builder

- How the card combines the two responses into one feed. Keep the latest-request guard it already has in `reload()`, so a slow, older response never overwrites a newer one.
- The storage module's shape, following `server/career-management.ts`.
- The exact gold if #9a7412 fails 3:1 against the card's background as a marker. Keep it in the gold family.
- Test placement: core tests beside `core/role-shifts.ts` and `core/home-schedule.ts`, route tests in `server/`, and form and card tests beside the existing schedule tests.

## Calls made in this design (for the occupant to check)

1. Shifts show only for roles marked current. Shifts of a role that has ended stay stored but leave the card.
2. Repeating goes up to one year (364 days after the first shift).
3. Changing a shift from a repeat changes only that shift. There is no "change all later ones".
4. An overnight shift sits on the day it starts.
5. Times are stored as local wall-clock time, with no time zone.
6. Start equal to End is refused, so a 24-hour shift can't be entered. That's rare, and Custom times with 07:00–06:59 covers it.
7. Shifts aren't shown or edited anywhere but the Home card in this change.
8. Any current role can take shifts, school roles included, and the current flag decides which roles those are.
9. Moving a shift to another role takes it out of its repeat.
10. The form's roles and named shifts come back with the shifts in one call.
11. Past dates are allowed, so worked shifts can be logged.
