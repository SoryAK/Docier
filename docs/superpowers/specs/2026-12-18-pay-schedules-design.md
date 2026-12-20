# Pay schedules

Status: design, for the occupant's approval. Nothing is built yet.

## Why

Schedule shows shifts, events and tasks, but not when pay periods run or
when pay lands. The occupant wants those on the calendar, tied to the job
they belong to. They also want a job to be the place where everything
linked to it can be found: its shifts, its events, its pay periods.

Several jobs often share pay periods: two roles at one employer, or two
placements through one agency. Typing the same pay periods into each job
would mean keeping copies in step by hand.

## Goals

- A **pay schedule** is a thing the occupant names and keeps. It says how
  often pay periods run, where they start, and when pay lands.
- A job picks a pay schedule. Several jobs can pick the same one.
- A job with its own odd timing gets its own schedule, so there is always
  room for a custom one.
- Paydays show on Schedule as their own kind, with **Pay** in Schedule's
  Filter, and follow the Filter's job choice.
- A job's page shows:
  - its pay schedule;
  - the current period and the next payday;
  - the hours its shifts add up to this period;
  - an estimate of that period's pay.
- A job's page lists what is linked to it: its shifts, its events and its
  paydays.

## Non-goals

- Taxes, deductions, net pay or payslips. The estimate is base pay before
  anything is taken out, and says so.
- Recording what was actually paid. That can come later as its own design.
- Holidays and one-off moved paydays, which are left for later (see "Later").
- Overtime rules. The estimate uses the job's base rate only.

## Anti-goals

- Two places to say how often a job pays, which could disagree.
- A pay period typed in by hand, one at a time.
- A pay schedule that can be added but not changed or removed.

## Approaches considered

1. **Pay periods on each job.**
   - Each job holds its own frequency and start date.
   - This is simple, but jobs that share pay periods hold copies, and
     changing one doesn't change the other.
2. **Fixed kinds a job is assigned to** (Weekly, Biweekly, Twice a month,
   Monthly), with jobs of the same kind grouped.
   - This is close, but a kind isn't enough to share periods: two biweekly
     employers usually start their periods on different weeks.
3. **Named pay schedules the occupant keeps, which jobs pick.**
   - The usual kinds are starting points that fill in the form.
   - The schedule also holds where its periods start and when pay lands.
   - Jobs that really share periods pick the same schedule.
   - **Picked**, because it groups what is truly shared and leaves room for
     custom timing. The occupant suggested shared kinds with room for
     custom ones; this is that idea, plus the start date.

## What a pay schedule holds

| Field | Meaning |
|---|---|
| Name | The occupant's words, e.g. "Penn Medicine biweekly". Required. |
| How often | Weekly, Every two weeks, Twice a month, Monthly, or Every N days. |
| A period start | One day a period started. Used by weekly, every two weeks and every N days. Every other period follows from it, forwards and backwards. |
| Days of the month | Twice a month: the two days periods start, by default the 1st and the 16th. Monthly: the one day, by default the 1st. A day past the month's end means its last day. |
| Every N days | Only for Every N days: 1 to 90. |
| Payday | How many days after a period ends pay lands, 0 to 31. Default 5, so a period ending Saturday pays the Thursday after. |
| If payday is a weekend | Pay the Friday before (default), the Monday after, or keep the day. |

Periods are never stored. They are worked out from the schedule for
whatever days are on screen.

## The job's existing "how often you're paid"

A job's pay settings already hold a frequency (weekly, every two weeks,
twice a month, monthly) as a label. That stays, for past jobs where only
the frequency is remembered.

When a job picks a pay schedule:

- the job's frequency follows the schedule and isn't asked for separately,
  so the two can't disagree;
- a job with a frequency but no schedule keeps showing it as before.

A job whose pay schedule is removed keeps the frequency it last had.

## Where the occupant meets it

**In a job's pay settings**, beside the rate:

```
Pay schedule   [ Penn Medicine biweekly  ▾ ]
               Every two weeks · next payday Fri, Jan 1
```

- The picker lists the occupant's schedules, then **New pay schedule…**.
- Beside the chosen one are **Edit** and **Remove**.
- This is the same pattern as shift types in the shift form: add, change
  and remove where the choice is made, using the same fields to add and to
  change.

**New pay schedule…** opens a small form:

- the name;
- how often;
- then only the fields that kind needs;
- a preview of the next three periods and paydays, so a wrong start date
  shows at once.

**Remove** asks first and names the jobs that use it ("Used by 2 jobs:
Nurse, Unit clerk. They'll keep paying every two weeks, with no dates.").

**In Schedule's settings**, a Pay schedules list shows every schedule with
the jobs using it, with Edit and Remove. This is where to find one that no
job uses any more.

**On Schedule:**

- A payday is a small marker on its day, labelled "Payday · Nurse", or
  "Payday · 2 jobs" when one schedule pays several jobs.
- Opening it shows the period it pays for, the jobs, and each job's
  estimated pay for that period.
- The Filter gains a **Pay** kind with its count. Its job choice shows only
  paydays of that job's schedule.
- Period boundaries are not drawn, to keep the calendar quiet. The opened
  payday says which days the period covered.

**On a job's page** (with Home part 5d, as a panel):

- the pay schedule's name and how often;
- this period's days and its payday;
- hours worked this period, from the job's shifts;
- estimated pay:
  - an hourly job shows those hours times its hourly rate, marked
    "estimate, before deductions";
  - a salaried job shows its annual pay divided by the number of periods
    in a year;
  - a job with no rate shows hours only.
- a list of the job's shifts, events and paydays: upcoming first, then
  past. These are the same items Schedule shows.

## Rules

- A shift counts toward the period its start day falls in, even when it
  runs past midnight.
- Hours are the shift's clock length, with nothing taken off, since no
  breaks are recorded today.
- A job with no pay schedule shows no paydays and no period on its page.
  Its page says where to pick one.
- A past job (not current) still shows its schedule, but no paydays after
  its end date.
- Paydays before a job's start date aren't shown for that job.

## Data and code

- `core/pay-schedule.ts`:
  - the schedule type, and reading and checking one;
  - `periodOn(schedule, day)`, `periodsBetween(schedule, from, to)` and
    `paydayOf(period, schedule)`;
  - all dates are the occupant's local days (`YYYY-MM-DD`), as shifts
    already are.
- `core/pay-estimate.ts`: hours in a period from shifts, and the estimate
  from the job's pay.
- Server:
  - a `pay_schedules` table holding the occupant, id, name, how often,
    period start, days of the month, every N days, payday days after,
    weekend rule, and when it was created;
  - the job's pay gains `pay_schedule_id`;
  - routes to list, add, change and remove schedules. Removing a schedule
    clears it from its jobs in the same step.
- Schedule's items gain a `payday` kind, and `ScheduleKindFilter` gains
  `"pay"`.
- Backup and export include pay schedules. Restoring keeps the links.

## Audit (docs/audit.md)

- **States:**
  - no schedules yet;
  - a schedule no job uses;
  - a job with no schedule;
  - a job with no rate;
  - a past job.
- **Privacy:** pay stays on this computer and is never sent anywhere.
- **Backup:** pay schedules are in backups and restored with their jobs.
- **Memory:** the Filter's Pay choice is remembered like its other kinds.

## Later

- Moving one payday, for a holiday, without changing the schedule.
- Recording what was actually paid, and comparing it with the estimate.
- Overtime and differentials in the estimate.

## Left to the builder

- The payday marker's exact look, within Schedule's existing styles.
- How the preview of the next three periods is laid out.
- How to split the work into stacked pull requests: core and storage
  first, then the job's pay settings, then Schedule, then the job's page.

## After a builder's read

A builder read this design cold and asked five questions. Three are
settled here as the builder's calls; two wait for the occupant.

**Settled (builder's calls):**

- **The job's frequency is worked out, not copied.**
  - While a job has a schedule, its frequency is read from the schedule.
    Editing a schedule changes every job using it, with nothing to keep
    in step.
  - Only when the schedule is removed is its frequency written into the
    job. An Every N days schedule writes no frequency.
  - Removing such a schedule says the jobs "keep their pay, with no dates".
- **The job's page panel doesn't wait for part 5d.** If 5d hasn't landed,
  the panel goes into today's job view, and 5d moves it like any other
  panel.
- **How far the job page's list reaches:**
  - the next 10 items coming up;
  - then the past, 10 at a time, with "Show more".

**For the occupant:**

1. **Do a past job's paydays show on Schedule, or only on its page?**
   Schedule shows only current jobs' shifts today.
2. **Which rate does an estimate use?**
   - Should a past period use the rate in force then, worked out from
     the raises and cuts the job records, or today's rate?
   - How is a contract job estimated: hourly when its rate is per hour,
     and from its total otherwise?

## The occupant's answers (2026-12-19)

**A past job's paydays show on Schedule too.** No payday is made after the
job's end date, so once a job ends, its paydays stop coming and fade out of
Schedule as time passes. They stay under the "Pay" kind in Schedule's
Filter, like every other payday.

**An estimate uses the rate in force on the period's payday.**
- The job's pay history already logs raises and cuts with a date. The rate
  for a period is the one set by the latest change on or before that
  period ends; before any change, the job's starting rate.
- Changing the rate in a job's pay settings is logged too, dated the day
  it's made, so the new rate applies from then on and earlier periods keep
  the old one.
- When the rate is changed, the same dialog asks whether earlier paydays
  should use it as well:
  - **From today on** (the default): earlier periods keep their rate.
  - **For earlier paydays too**: the change is dated back to the job's
    start, so every period's estimate uses the new rate.
  - The fields that set the rate are the same when adding and changing it,
    and the question shows every time the amount changes.

Left to the builder: whether a raise's `amount` in the pay history is the
new rate or the size of the raise (read the code and its tests), and
showing the period's rate beside each estimate so it's clear which one was
used.

**A contract job shows its pay periods and hours, with no dollar estimate for now.** Contract pay can change a lot between periods. How to estimate it is left for later, in issue #264: one idea is to ask for the rate each period, with a quick option to reuse the previous one.

## Changing a payday (the occupant's request, 2026-12-19)

A payday isn't fixed once its schedule is set. The occupant can change one
payday, a run of them, or a payday and every one after, without touching
the schedule or the job's rate.

- **Where:** opening a payday, on Schedule or on a job's page, offers
  **Change this payday…**.
- **How many:** just this payday (the default); these paydays, from this
  one through a later one; or this payday and every one after.
- **What can change:**
  - **What happened:** paid as expected, not paid, or paid late (with the
    day it came);
  - **amount actually paid**, shown beside the estimate;
  - **a rate for these paydays only**, which isn't a raise: the regular
    rate comes back after them;
  - **paid on a different day**, for one payday only (a holiday, say). It
    moves that payday for every job the schedule pays;
  - **why**, in the occupant's words ("Payroll error, paid with the next
    check").
- Status, amount, rate and why are for one job; a moved day is for the
  schedule.
- A changed payday is marked on Schedule and on the job's page, e.g. "Not
  paid". Opening it shows the change and its reason.
- A change can be opened, edited and removed; removing it puts the paydays
  back as the schedule makes them.
- Changes are kept on this computer and in backups.

**The occupant asked that this screen not be crammed.** It opens with one
question, what happened, and shows only the fields that answer needs:

- "Not paid" asks only why;
- "Paid late" asks the day it came and, if wanted, the amount;
- "Paid a different amount" asks the amount and why;
- "Different rate for these paydays" asks the rate and how many paydays;
- "Moved" asks the new day.

How many paydays it covers is asked only where it makes sense, and
optional fields stay folded until wanted. Mockups come first, kept in
`web/prototypes/payday-changes/`, and nothing is built until the occupant
picks one.

This replaces two items in "Later": moving one payday, and recording what
was actually paid (here, per payday, beside the estimate).

## Simpler for now: paydays without estimates (the occupant's decision, 2026-12-19)

An estimate is only as good as the hours behind it, and Docier has no way yet to know the hours actually worked: a shift that runs long or is cut short makes the figure wrong. So for now a payday says only that it is that job's payday.

- Schedule shows "Payday · Registered Nurse", and a job's page shows its pay periods and paydays.
- No hours, no estimated pay and no rate range anywhere. This replaces every mention of an estimate above, including the estimate line on a period and next to the amount when changing a payday.
- Raises and cuts stay dated by day in the job's pay history, and a changed rate is still logged there.
- Estimates come back once hours can be trusted. One way there is uploading pay stubs, so each payday records what was actually paid (issue #266).

## The payday change screen: round 2 (the occupant's pick, 2026-12-19)

Of the three mockups in `web/prototypes/payday-changes/`, the occupant picked round 2: the opened payday card grows in place beside its day, with no dialog. "What happened?" is a row of chips, and only that answer's fields show beneath. The approved mockup is that folder's `index.html`. Task 9 builds it, with no estimate shown.

"Not paid" can cover one payday or a run of them; the occupant chooses. As in the mockup, it starts with this payday only, and "Not paid for more than this payday" opens the choice of a run or this one and every one after.
