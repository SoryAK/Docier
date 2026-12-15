# Home improvements: layout, your week, next steps

Date: 2026-12-14. Branch `feat/home-improvements`, stacked on `feat/home-schedule` (#245), which is stacked on `feat/home-workspace-view` (#244).

## Why

Home is now a workspace: a timeline, next steps, the role you pick and a Schedule card with shifts. Using it showed four gaps:

- The page spends room on things you already know. The header repeats your current role all the time, the role panel can't be put away, and the activity panel takes space from the Schedule.
- It doesn't answer "what's my week like?" at a glance.
- Next steps only send you somewhere else, and you can't put one aside.
- It goes stale after changes made elsewhere, and a first-day occupant can't tell it will hold a schedule.

The occupant picked each change from mockups, in four groups.

## Goals

Build all eleven picks below in three batches. Each batch ships as its own PR, and each leaves Home working.

## Non-goals

- No new kinds of schedule item. Shifts, tasks, applications and interviews stay as they are.
- No notifications or reminders outside the app.
- No sync between computers beyond the backups that already exist.
- No change to Career History screens, except where a next step's dialog saves into a role.

## Anti-goals

- Don't move management logic into React. Shift timing, rest gaps and which steps show live in `core/`.
- Don't add a setting nobody asked for. The rest minimum is the only new stored preference; folding the role panel is a local view choice, like the Coming up fold.
- Nothing an occupant sets aside may be lost. A step that's set aside can always be brought back.

## Approaches considered

1. **One PR for everything.** Simplest to track, but too big to review, and the layout change would block the rest.
2. **One PR per pick (eleven).** Easy to review, but many picks touch the same files (the Schedule card, the shift form, Home's layout), so they'd conflict constantly.
3. **Three batches by area (chosen).** Each batch shares files and core logic inside itself and very little with the others: layout and first run (Home's frame and the tour), your week (Schedule card plus shift-time logic), next steps (the steps card plus one new table).

Picked by the occupant: three batches, starting now on a branch stacked on #245.

## Batch 1: layout and first run

**1 · Activity panel slides over the right column (pick A).** On split screens, opening the assistant or Updates panel on Home covers the right column (Schedule and role panel) instead of squeezing the page. The timeline and next steps keep their width. Closing it reveals the right column unchanged. Other pages keep today's behaviour.

**2 · Role panel folds to one line (pick A).**
- The role panel's head gets a fold button, like the Coming up fold: a chevron with `aria-expanded`.
- Folded, it shows one line, the role's title and organization.
- The fold is kept on this computer in localStorage (`docier:home-role-folded`, "1" when folded).
- Picking a different role on the timeline unfolds it, since you asked to see it.

**3 · No current-role header (pick B, "Home without the current role header").**
- `WorkspaceHeader` becomes a slim title row with three parts:
  - "Home" on the left;
  - the facts after it as quiet text, e.g. "6 jobs · 14y 7m working · 1 school" (the facts `workspaceFacts` gives today);
  - **Import resume** and **＋ Add role ▾** on the right, the same actions as today.
- The "now" line naming your current role(s) goes away. With two current roles, nothing extra shows.

**4 · Home stays fresh (pick A).**
- Home's cards reload their data quietly in two cases:
  - Home comes back into view (from another page in the app);
  - the window becomes visible again (`visibilitychange` to visible, or `focus`).
- No spinner and no flash: what's shown stays until the new data arrives.
- A reload never closes or resets an open form or dialog (shift form, step dialog, role inspector edits); it waits until that's closed.

**10 · First-day Home (pick B).**
- The "Start your story" copy becomes: "Add the jobs and schools you've had. Each one becomes part of your story, your map and, for the job you're in now, your schedule."
- The `StartPreview` picture gains a small Schedule card with one gold shift bar, placed where the right column sits.
- No placeholder box.

**11 · Welcome tour (pick A).**
- The full-Home step "Your career at a glance" points at the timeline (the `overview` anchor moves from the header to the timeline only). Its body becomes: "A timeline of your groups, what to add next, and the role you pick."
- A new step comes right after it:
  - Title: "Your schedule".
  - Body: "Shifts for the jobs you're in now, tasks and what's due. Add one from ＋ Add."
  - It points at the Schedule card through a new anchor, `schedule`.
  - The Schedule card shows for everyone with roles, so the step stays. Like other steps, it is skipped only when its anchor is not drawn (e.g. on a phone). The tour closes the activity panel first, so the card is never covered.
- The full tour goes from 4 steps to 5. The first-run (empty) tour is unchanged.

## Batch 2: your week

All timing runs in wall-clock minutes, the same way the overlap logic in `core/home-schedule.ts` does, so overnight shifts and DST behave the same.

**5 · "Next" line (pick A).**
- At the top of the Schedule card, under its header, one gold line shows the next current-role shift starting within 7 days. Example: "Next: Night, tomorrow 19:00–07:00 · Penn Medicine · in 28 h".
- Day words:
  - "today", "tomorrow", or the weekday name within the week;
  - a short date after that ("Mon 21 Dec").
- "In …" shows minutes under an hour, hours under 48 h, and days after that.
- During a shift it reads "Now: Night until 07:00 · Penn Medicine".
- Hidden when nothing qualifies. Clicking the line opens that shift.
- Logic: `nextShift(feed, now)` in core.

**6 · Week view (pick A).**
- A **Week / Month** segmented control on the Schedule card. Month is today's calendar, unchanged. The choice is kept in localStorage (`docier:schedule-view`).
- Week shows the 7 days, Sunday to Saturday (matching the month grid and `weekHours`), as rows, each with a 0–24 h track:
  - ‹ › moves a week at a time;
  - the header names the range ("13 – 19 Dec");
  - today's row is bold.
- Shifts are bars placed by start and end time, in the shift colour. A bar that overlaps another uses the rust clash colour.
- An overnight shift draws up to 24 h on its start day, and a continuation bar labelled "→ 07:00" on the next day.
- Tasks and other dated items are a dot at the end of their day's track, with the title as the accessible name.
- Clicking a bar or dot opens it, as the list does.
- Each row has an accessible name listing that day's items and times. Keyboard: the bars are buttons in time order.
- The Coming up list and the filter chips still show under the week, as under the month.

**7 · Short rest (pick B).**
- When the gap between one current-role shift's end and the next one's start is below the occupant's minimum, the later shift shows an amber note: "⚠ 8 h rest after Night".
- Amber is `#b7791f`, so it stays separate from rust overlaps.
- Shifts that overlap are clashes, not rest gaps.
- Notes are rounded down to the half hour: "7 h 30 m rest after Night".
- Where it shows:
  - in the Coming up list under the shift;
  - in the week view, as an amber mark between the two bars' rows;
  - in the shift form as you add or change a shift, next to the overlap warning: "Only 8 h rest after Night on Tue, ends 07:00".
- **The minimum:**
  - It's set in a new **Home** section of Settings, under Career: "Warn when rest between shifts is under [10] hours". Whole hours, 0–24.
  - 10 is the default. 0 turns warnings off.
  - It's stored per occupant in a new `home_settings` table (`occupant_id` PK, `rest_minimum_hours INTEGER NOT NULL DEFAULT 10`, `updated_at`).
  - It's read and written through a small server route, and it goes into export and restore, so the backup coverage test passes.
- Logic in core: `restGaps(items, minimumHours)`, returning `Map<id, { after: ScheduleItem; minutes: number }>`, and `restGapFor(items, candidate, minimumHours, ignoreId?)` for the form.

## Batch 3: next steps

**8 · Do the step in a dialog (pick A).**
- For the step kinds below, the step's arrow opens a small dialog that walks through the roles the step lists, one at a time:

  | Step kind | What the dialog asks |
  |---|---|
  | `workplace` | Workplace, using the same field and place lookup as the role form |
  | `story` | "What you did", a text box |
  | `skills` | Skills, with the same picker as the role form |
  | `current` | "Still in this role?": **Yes, still here** keeps it current; **It ended** asks for the end month |

- Layout:
  - a progress bar;
  - "2 of 5 · Nursing Assistant", with organization and dates;
  - **Save and next**, **Skip** and **Done for now**.
- Saving goes through the same core save paths as editing the role, so the role form and the dialog save the same fields the same way.
- The dialog closes after the last role. Home's steps reload as it goes, so the count drops.
- Other kinds (`map`, `photo`, `milestones`) keep today's behaviour: the map places roles, and the others open the role.

**9 · Set a step aside (pick A).**
- Each step gets a "⋯" menu with two choices:
  - **Not now** ("Hidden for 30 days");
  - **Don't suggest this again**.
- The card's footer shows "N step(s) set aside · Show" when any are. Show lists them, each with **Bring back**.
- Stored per occupant in a new `home_step_set_asides` table: `occupant_id`, `step_kind`, `until` (an ISO date for Not now, NULL for never), `created_at`, with primary key (occupant_id, step_kind).
- It's set aside by kind, because a step's role list changes as you work.
- A Not now step comes back by itself after `until`. Bring back deletes the row.
- It goes into export and restore.
- `homeNextSteps` takes the set-asides and leaves those kinds out. The core function stays the one place that decides which steps show.

## Constraints

- The stack and logic placement rules in AGENTS.md apply. Logic goes in `core/`, with tests there. Time-of-day tests that depend on a zone use the `*.zoned.test.ts` project.
- Add, read, change and remove stay together. The rest minimum can be changed back. Set-aside steps can be listed and brought back.
- Both new tables need export and restore, so `server/portability-coverage.test.ts` passes.
- docs/audit.md rules apply to every changed screen: empty, full, and lots of data.
- Release review checks the tour and the welcome card (docs/release.md). The tour change is noted in the batch 1 PR.
- Web tests use the real app (`useRealApp`) and `fireEvent.click` on segmented controls.
- Commits are plain sentences, by path, with the Sory Kaba identity.

## Left to the builder

- Exact CSS, spacing and motion. Follow the mockups and the existing Schedule card styles, and respect reduced motion.
- How Home detects "came back into view": page change in `Home.tsx` versus a visibility hook. Either is fine if both cases reload.
- Component split. `ScheduleForms.tsx` is about 900 lines. Pulling `ShiftForm` into its own file while adding the rest warning is fine and encouraged.
- Server route names and shapes, following the existing settings routes (e.g. maps).

## Calls made after the builder check

These are the designer's calls, not the occupant's; the occupant can overrule any of them.

- **Steps carry all their roles.** `HomeNextStep` gains `roleIds: string[]`, the roles the step lists in order; `roleId` stays as the first for existing callers. The dialog walks the list as it was when it opened, and moves past a role once it's saved.
- **Set-aside is by kind, on purpose.** "Don't suggest this again" on "Write what you did" means never suggest writing it, even for a new role. "Not now" hides the kind until `until`, compared with the local date. Every kind can be set aside, `map` and `current` included.
- **The set-aside count shows only what would show.** "N steps set aside" counts kinds that have something to do right now; Show lists those. A kind with nothing to do isn't listed, and comes back as a step on its own once it has.
- **Nothing flashes in.** Set-asides load with the steps in one request, and the card shows nothing until both arrive. The rest minimum loads with the schedule feed. Until it does, no rest notes show, rather than notes at the default.
- **Shifts only, all current roles together.** The Next line, week-view overlaps and rest gaps count shifts only, never tasks. Shifts from every current role are one chain, since one person can't work two shifts at once.
- **Narrow screens are unchanged.** Below the split-screen breakpoint the activity panel behaves as it does today.
- **The tour keeps its fallbacks.** The short (first-run) tour keeps `overview` as a fallback anchor, now on the timeline. The `schedule` step is dropped when the Schedule card isn't on screen, e.g. on a phone. It stays for everyone with roles, since the card shows for them, and the tour closes the activity panel first so the card is never covered.
- **Refresh waits on a shared "busy" flag.** A small Home context: any open form or dialog marks Home busy, and the quiet reload waits until it clears.

## The occupant's answer after the builder check

**"Yes, still here" is remembered per role.**
- Answering it stores the date on the role, in a new nullable `work_history.current_confirmed_at` column (ISO date). Export and restore carry it with the role, and an older backup without it restores as not confirmed.
- `rolesToConfirmCurrent` leaves out a role whose `current_confirmed_at` is set. Confirming one role among several drops it from the step, so the count goes down.
- The role's settings show "Confirmed current on 14 Dec 2026" with an **Ask again** button that clears the date (read, change, remove together).
- Giving the role an end date clears the date, in the same core save path, so a later return to ongoing asks again.
- **It ended** saves the end month through the role's normal save path, so the role is no longer current.
