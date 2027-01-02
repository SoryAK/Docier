# Pay Schedules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Named pay schedules that jobs pick, paydays on Schedule as a "Pay" kind, and a job's pay periods with hours and an estimate on its page.

**Architecture:** Schedules live in a new `pay_schedules` table; a job links to one through `payScheduleId` in its pay (the `details_json` blob). Periods and paydays are never stored: `core/pay-schedule.ts` works them out for any days asked, and `core/pay-estimate.ts` turns a job's shifts and logged rates into hours and an estimate. Schedule and the job page read one route, `GET /api/pay-schedules`, which returns the schedules and every job's pay.

**Tech Stack:** TypeScript, Hono + `node:sqlite` (server), React 19 + `@astryxdesign/core` (web), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-18-pay-schedules-design.md`, including "The occupant's answers (2026-12-19)". Contract estimates: issue #264.

**Branch:** `feat/pay-schedules`, from `feat/workspace-chrome` (Part 5c), with the design branch merged in. Pull requests stack in this order: core and storage (Tasks 1–4), the job's pay settings (Task 5), Schedule (Tasks 6–7), the job's page (Task 8).

## Global Constraints

- Dates are the occupant's local days, `YYYY-MM-DD`; day arithmetic uses `Date.UTC` on those strings, as `core/home-schedule.ts` does. No time zones.
- Logic lives in `core/`, not in routes or React screens.
- Create, read, update and delete stay together; the fields used to add a schedule are the fields used to change it.
- What the occupant chooses is remembered: the Filter's Pay choice is kept in `docier:schedule-filter` with its other kinds.
- Pay stays on this computer and is never sent anywhere.
- The estimate is base pay before deductions and says so: "estimate, before deductions".
- Names: trimmed, required, at most 60 characters, unique ignoring case.
- How often, as shown: Weekly, Every two weeks, Twice a month, Monthly, Every N days.
- Payday: 0 to 31 days after the period ends, default 5. Weekend rule default: the Friday before.
- Every N days: 1 to 90. Twice a month defaults to the 1st and the 16th; Monthly to the 1st; a day past the month's end means its last day.
- Commits are plain sentences, as Sory Kaba with the no-reply address, ending with the Co-Authored-By line. Name no other product in commits or docs.
- Web tests run with `--testTimeout=30000`. The full suite runs as four chained pieces (`--shard=i/4`).

## Rulings made in planning

1. **The rate shown in pay settings is today's rate.** `compensation.amount` is what `paySummary` shows as the rate. A raise, cut or adjustment in `payHistory` stores the new rate (`payEventText` reads "Raise to $26/hr"; the form labels it "New rate"). A bonus is a one-time amount and never sets a rate.
2. **Raises, cuts and adjustments are dated by day** (the occupant's ruling, 2026-12-19: a raise can start mid-month, two weeks after it's given). Pay history dates become `YYYY-MM-DD`; a change already saved with a month only (`YYYY-MM`) stays as it is and counts from the 1st of that month. The pay history's date field becomes a day picker, and its error reads "Give every change a date."
3. **Each shift is paid at the rate in force on its day.** The rate on a day is the latest raise, cut or adjustment dated on or before it; with no changes at all, `compensation.amount`. So a raise starting mid-period pays the shifts before it at the old rate and the shifts from it at the new one, and the estimate shows both rates ("at $24.50–$26/hr"). A salaried job uses the rate on its period's last day. With changes but none that early, the rate isn't on record: those hours show without dollars and the estimate says "No rate on record for this period".
4. **Changing the rate, "Starting on [day]"** (the default; the day defaults to today and can be moved, for a raise that starts later or started earlier):
   - logs a raise (higher) or cut (lower) dated that day, with the new rate; a raise, cut or adjustment already dated that day has its rate replaced instead of a second one being added;
   - if no raise, cut or adjustment is dated before that day, it first logs the old rate as an adjustment dated the job's start day with the note "Starting rate", so earlier shifts keep it (skipped when the job started that day or later).
4a. **Changing the rate, "Earlier paydays too"**: the new rate replaces the latest logged raise, cut or adjustment's rate, so every shift since that change uses it; with none logged, every shift uses it. The choice says how far back: "Earlier paydays too, since Mar 15, 2024" or "Earlier paydays too, since the job started". Changes logged before that one stay as recorded.
5. The rate question shows when the amount changes from one number to another. Setting a first rate, or clearing it, asks nothing.
6. **Paydays on Schedule cover two years back and two years ahead of today.** Periods are endless; Schedule asks for that window. A job's page asks for its own window (Task 8).
7. **One payday item per schedule and payday**, listing the jobs it pays that day: a job is paid on a payday when its period ends on or after the job's start and starts on or before its end (a current job has no end). Month-only dates count as the first (start) or last (end) day of their month. A payday that pays no job isn't shown.
8. **Paydays carry jobs, not a parent.** `ScheduleItem` gains `jobs?: string[]`; the Filter's job choice keeps a payday when its jobs include that job. Shifts and events keep `parentId`.
9. **No counts in the Filter menu.** The design asks for Pay "with its count", but Schedule's Filter shipped without counts for any kind; adding one for Pay alone would read as odd. Pay is listed like the others.
10. **Paydays show in Coming up**, like every other item, and as a marker in week and month views. Year view's dots stay for shifts and events.
11. **A past job's page shows its last period** (the one holding its end date) in place of "this period".
12. **"Show more" on a job's page starts fresh each visit.** It pages a list; it isn't a view the occupant picks.
13. **Schedule's settings list gets "New pay schedule…" too**, so a schedule can be added wherever it can be changed and removed.

## Review Focus

1. A twice-a-month schedule on the 15th and 31st, through February and 30-day months: periods must still tile the days with no gap or overlap.
2. An every-N-days or two-weekly schedule asked about days before its period start: periods run backwards from the start exactly as forwards.
3. A weekend rule that moves a payday into the next month or back into its own period: the payday moves, the period doesn't.
4. An overnight shift starting on a period's last day: it counts in that period, with its full length.
5. Roles stored with month-only dates ("2019-03") and day dates ("2019-03-01") side by side: start and end tests treat both the same.

---

### Task 1: Pay schedules in core

**Files:**
- Create: `core/pay-schedule.ts`
- Test: `core/pay-schedule.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const PAY_SCHEDULE_KINDS = ["weekly", "biweekly", "semimonthly", "monthly", "every-n-days"] as const;
  export type PayScheduleKind = (typeof PAY_SCHEDULE_KINDS)[number];
  export const PAY_SCHEDULE_KIND_LABEL: Record<PayScheduleKind, string>; // Weekly, Every two weeks, Twice a month, Monthly, Every N days
  export const WEEKEND_RULES = ["friday-before", "monday-after", "keep"] as const;
  export type WeekendRule = (typeof WEEKEND_RULES)[number];
  export type PaySchedule = {
    id: string; name: string; kind: PayScheduleKind;
    periodStart: string | null;   // weekly, biweekly, every-n-days
    monthDays: number[];          // semimonthly: two days; monthly: one; else []
    everyDays: number | null;     // every-n-days only
    paydayAfter: number;          // 0..31
    weekend: WeekendRule;
    createdAt: string;
  };
  export type PayPeriod = { start: string; end: string; payday: string };
  export type PayScheduleError = "name-required" | "name-too-long" | "name-taken" | "kind-invalid"
    | "period-start-invalid" | "month-days-invalid" | "every-days-invalid" | "payday-after-invalid" | "weekend-invalid";
  export function preparePaySchedule(input: unknown, others: PaySchedule[], makeId: () => string, now: string, saved?: PaySchedule):
    { ok: true; value: PaySchedule } | { ok: false; error: PayScheduleError };
  export function periodOn(schedule: PaySchedule, day: string): PayPeriod;
  export function periodsBetween(schedule: PaySchedule, from: string, to: string): PayPeriod[]; // paydays in [from, to], in order
  export function periodsPerYear(schedule: PaySchedule): number; // 52, 26, 24, 12, 365 / everyDays
  export function legacyFrequency(kind: PayScheduleKind): PayFrequency | ""; // every-n-days -> ""
  export function payScheduleSummary(schedule: PaySchedule): string; // "Every two weeks · paid 5 days after"
  ```

- [ ] **Step 1: Write the failing tests** in `core/pay-schedule.test.ts`, in a `describe("Pay schedules")`:
  - `preparePaySchedule` keeps a trimmed name, defaults Payday to 5 and the weekend rule to `"friday-before"`, defaults Twice a month to `[1, 16]` and Monthly to `[1]`; refuses `""` (`name-required`), 61 characters (`name-too-long`), `"penn biweekly"` beside `"Penn biweekly"` (`name-taken`, but not against `saved` itself), `everyDays: 0` and `91` (`every-days-invalid`), `paydayAfter: 32` (`payday-after-invalid`), a two-weekly schedule without a period start (`period-start-invalid`), Twice a month with one day or two equal days (`month-days-invalid`).
  - A two-weekly schedule starting `2026-12-06` (a Sunday) with Payday 5: `periodOn(s, "2026-12-19")` is `{ start: "2026-12-06", end: "2026-12-19", payday: "2026-12-24" }`; `periodOn(s, "2026-12-05")` is `{ start: "2026-11-22", end: "2026-12-05", payday: "2026-12-10" }` (backwards).
  - Every 10 days from `2026-01-01`: `periodOn(s, "2025-12-31").start` is `"2025-12-22"`.
  - Twice a month on `[15, 31]`: in February 2027 the periods are `2027-02-15..2027-02-27` and `2027-02-28..2027-03-14`; in April 2027, `2027-04-15..2027-04-29` and `2027-04-30..2027-05-14`. Across a whole year the periods tile every day once.
  - Monthly on `[31]`: `periodOn(s, "2027-02-10")` is `2027-01-31..2027-02-27`.
  - Weekend: a period ending Monday `2027-03-01` with Payday 5 lands Saturday `2027-03-06` and pays Friday `2027-03-05`; with `"monday-after"` it pays `2027-03-08`; with `"keep"`, `2027-03-06`. A payday moved across a month end keeps its period.
  - `periodsBetween(s, "2026-12-01", "2026-12-31")` returns the periods whose payday falls in December, oldest first.
  - `periodsPerYear` gives 52, 26, 24, 12 and, for every 14 days, `365 / 14`. `legacyFrequency("every-n-days")` is `""`.

- [ ] **Step 2: Run them to see them fail**
  Run: `pnpm exec vitest run core/pay-schedule.test.ts`
  Expected: FAIL, the module doesn't exist.

- [ ] **Step 3: Implement `core/pay-schedule.ts`.** Day arithmetic as in `core/home-schedule.ts` (`addDays` via `Date.UTC`). For weekly, two-weekly and every-N-days, a period is `floor(daysBetween(periodStart, day) / length)` lengths from the start, which also covers days before the start. For Twice a month and Monthly, the start days are clamped to each month's last day, and a period ends the day before the next start. Payday is `end + paydayAfter`, then the weekend rule. `payScheduleSummary` uses the kind label, plus "every N days" for that kind, then "paid same day" for 0 or "paid N days after".

- [ ] **Step 4: Run them to see them pass**
  Run: `pnpm exec vitest run core/pay-schedule.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit** — "Pay schedules in core: periods worked out for any day, forwards and backwards, with paydays and the weekend rule"

### Task 2: Hours, rates and the estimate in core

**Files:**
- Create: `core/pay-estimate.ts`
- Modify: `core/role-pay.ts` (add `payScheduleId` and `applyRateChange`)
- Modify: `core/work-map.ts` (default `payScheduleId: null` in the details normalizer)
- Test: `core/pay-estimate.test.ts`, `core/role-pay.test.ts`

**Interfaces:**
- Consumes: `PayPeriod`, `PaySchedule`, `periodsPerYear` (Task 1).
- Produces:
  ```ts
  // core/role-pay.ts
  RolePay gains `payScheduleId: string | null` (EMPTY_PAY: null). preparePayAndBenefits keeps a string or null; it doesn't check that the schedule exists (the server does).
  export type RateFrom = "now" | "earlier";
  export function applyRateChange(next: PayAndBenefits, saved: PayAndBenefits, rateFrom: RateFrom, day: string, startDay: string, makeId: () => string): PayAndBenefits; // day: when "now" starts
  export function rateSince(history: PayEvent[]): string | null; // the latest raise/cut/adjustment's date, or null
  // preparePayAndBenefits accepts event dates as YYYY-MM-DD, and keeps a stored YYYY-MM as it is.
  // core/pay-estimate.ts
  export type PayJob = { id: string; title: string; organization: string; current: boolean; startDate: string; endDate: string; pay: RolePay; payHistory: PayEvent[] };
  export type PayShift = { role_id: string; day: string; start: string; end: string };
  export type PayEstimate = { minutes: number; rates: number[]; amount: number | null; unknownMinutes: number; basis: "hourly" | "salary" | "contract" | "no-rate" | "rate-unknown" };
  // rates: the distinct rates used, lowest first; unknownMinutes: hours on days with no rate on record
  export function shiftMinutes(start: string, end: string): number; // end <= start runs past midnight
  export function periodMinutes(shifts: PayShift[], jobId: string, period: PayPeriod): number;
  export function rateOn(pay: RolePay, history: PayEvent[], day: string): number | null | "unknown"; // a YYYY-MM change counts from its 1st
  export function estimatePeriod(job: PayJob, schedule: PaySchedule, period: PayPeriod, shifts: PayShift[]): PayEstimate;
  export function jobPaidIn(job: PayJob, period: PayPeriod): boolean; // ruling 7
  export function estimateText(estimate: PayEstimate, currency: string): string;
  ```

- [ ] **Step 1: Write the failing tests.**
  - `pay-estimate.test.ts`:
    - `shiftMinutes("19:00", "07:00")` is 720; `shiftMinutes("09:00", "17:30")` is 510.
    - `periodMinutes` counts a shift starting `2026-12-19` 19:00–07:00 in the period ending `2026-12-19` (720 minutes) and none of it in the next; ignores other jobs' shifts.
    - `rateOn`: no history gives `compensation.amount`; history `[raise 2024-03-15 → 26]` gives 26 for `"2024-03-15"` and `"unknown"` for `"2024-03-14"`; with `[adjustment 2023-01-09 → 24.5 "Starting rate", raise 2024-03-15 → 26]`, `"2024-03-14"` gives 24.5; an old month-only `raise 2024-03` counts from `"2024-03-01"`; a bonus never sets the rate.
    - `estimatePeriod`: hourly 36 h at 24.5 gives amount 882, `rates: [24.5]`, basis `"hourly"`; a raise to 26 on the period's middle day pays 12 h before it at 24.5 and 24 h from it at 26 (amount 918, `rates: [24.5, 26]`); salary 62000 on a two-weekly schedule gives `62000 / 26` rounded to cents, basis `"salary"`; `payType: "contract"` gives amount null, basis `"contract"`; no amount gives `"no-rate"`; hours on days with no rate on record go to `unknownMinutes`, and when every hour is such, basis `"rate-unknown"`.
    - `jobPaidIn` with start `"2019-03"` and `"2019-03-01"` treats both as March 1; a past job ending `"2024-06"` is paid in a period starting `2024-06-30` but not one starting `2024-07-01`.
    - `estimateText`: `"36 h · about $882.00 at $24.50/hr, estimate, before deductions"`, `"36 h · about $918.00 at $24.50–$26/hr, estimate, before deductions"`, `"36 h · contract, no estimate"`, `"36 h · no rate"`, `"36 h · No rate on record for this period"`.
  - `role-pay.test.ts`, `describe("Changing the rate")`:
    - from 24.5 to 26, `"now"`, day `"2026-12-21"`, start `"2023-01-09"`, empty history: history becomes `[adjustment 2023-01-09 24.5 "Starting rate", raise 2026-12-21 26]`.
    - the same with a raise already dated 2026-12-21: its rate is replaced, nothing added.
    - a day later than today (`"2027-01-04"`) is kept as given.
    - pay history accepts `"2026-12-21"`, keeps a stored `"2024-03"`, and refuses `"2026-13-01"` (`pay-event-date-invalid`).
    - 26 to 25, `"now"`: logs a cut.
    - `"earlier"` with history `[raise 2024-03 → 26]`: that raise becomes 27; nothing added. With no history: history stays empty.
    - first rate (null → 24.5) or clearing: history unchanged.
    - `preparePayAndBenefits` keeps `payScheduleId: "s1"` and defaults it to null.

- [ ] **Step 2: Run them to see them fail**
  Run: `pnpm exec vitest run core/pay-estimate.test.ts core/role-pay.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement** per rulings 1–5 and 7. Hours use the shift's clock length with nothing taken off.

- [ ] **Step 4: Run them to see them pass**, then `pnpm exec tsc -p . --noEmit`.
  Expected: PASS, no type errors (every `RolePay` literal in the repo gains `payScheduleId`).

- [ ] **Step 5: Commit** — "A job's hours, rate and estimate for a pay period, and changing a rate from this month on or for earlier paydays too"

### Task 3: Storing pay schedules on the server

**Files:**
- Modify: `server/db.ts` (table)
- Create: `server/pay-schedules.ts`
- Modify: `server/app.ts` (routes; the pay route's body)
- Modify: `server/work-map.ts` (`savePayAndBenefits` takes `rateFrom`, checks `payScheduleId`)
- Modify: `server/portability.ts` (`directTables`, `restoreOrder`)
- Test: `server/pay-schedules.test.ts`

**Interfaces:**
- Consumes: `preparePaySchedule`, `legacyFrequency` (Task 1); `applyRateChange`, `PayJob` (Task 2).
- Produces routes:
  - `GET /api/pay-schedules` → `{ schedules: PaySchedule[], jobs: PayJob[] }` (jobs: every role of kind job, current or not).
  - `POST /api/pay-schedules` → 201 `{ schedule }`; 400 `{ error: PayScheduleError }`.
  - `PUT /api/pay-schedules/:id` → `{ schedule }`; 400; 404 `{ error: "not-found" }`.
  - `DELETE /api/pay-schedules/:id` → `{ cleared: string[] }` (job ids); 404.
  - `PUT /api/work-map/roles/:id/pay` accepts `payScheduleId` (unknown id → 400 `{ error: "pay-schedule-not-found" }`), `rateFrom: "now" | "earlier"` (default `"now"`) and `rateDay: "YYYY-MM-DD"` (default the server's today; anything else → 400 `pay-event-date-invalid`).
- Table `pay_schedules(occupant_id, id PRIMARY KEY, name, kind, period_start, month_days TEXT /* JSON */, every_days, payday_after, weekend, created_at)`, created with `CREATE TABLE IF NOT EXISTS` beside `role_shifts`.

- [ ] **Step 1: Write the failing tests** in `server/pay-schedules.test.ts` (pattern of `server/role-pay.test.ts`):
  - add, list, change and remove a schedule; a duplicate name is 400 `name-taken`.
  - a job picks a schedule through the pay route; an unknown id is 400 `pay-schedule-not-found`.
  - removing a two-weekly schedule used by two jobs returns both ids, clears their `payScheduleId` and writes `frequency: "biweekly"`; removing an every-N-days schedule writes no frequency.
  - changing the rate 24.5 → 26 through the pay route with no `rateFrom` logs the starting rate and a raise dated the server's today; with `rateDay: "2027-01-04"` the raise is dated that day; with `rateFrom: "earlier"` it logs nothing.
  - a backup made with `createPortableArchive` and restored into a fresh database keeps the schedule and the job's link.
  - another occupant's schedule is neither listed nor changeable (404).

- [ ] **Step 2: Run them to see them fail**
  Run: `pnpm exec vitest run server/pay-schedules.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement.** `server/pay-schedules.ts` holds `listPaySchedules`, `addPaySchedule`, `changePaySchedule`, `removePaySchedule` (one transaction: delete the row, then for each job whose details hold that id, clear it and write `legacyFrequency(kind)` when not empty) and `listPayJobs`. The job's start day for `applyRateChange` is its `start_date`, with a month-only date read as its 1st. Add `pay_schedules` to both portability lists, before `work_history_details`.

- [ ] **Step 4: Run them to see them pass**, plus `pnpm exec vitest run server/role-pay.test.ts server/current-confirmed.test.ts`.
  Expected: PASS.

- [ ] **Step 5: Commit** — "Pay schedules are kept on this computer: add, change and remove them, link a job to one, and keep them in backups"

### Task 4: The audit

**Files:**
- Modify: `docs/audit.md`

- [x] **Ruling (in building):** `docs/audit.md` holds rules, not a list per feature, so nothing is added there. Its backup rule is checked by `server/portability-coverage.test.ts`, which passes with `pay_schedules` in both lists; the states, privacy and memory lines are checked in the browser check and the review of each pull request.


Then: tsc, the chained suite, a fresh review of Tasks 1–4, push, and the first pull request.

### Task 5: Pay schedule and rate in a job's pay settings

**Files:**
- Create: `web/src/PayScheduleForm.tsx` (the add/change dialog, and the remove confirmation)
- Create: `web/src/pay-schedules-store.ts` (`usePaySchedules(refreshKey)`: `{ schedules, jobs, reload, add, change, remove }` over the routes)
- Modify: `web/src/RoleSettingsPay.tsx` (the schedule picker; the pay history's date field becomes `type="date"`, its error "Give every change a date."), `web/src/RoleSettings.tsx` (the rate question)
- Test: `web/src/PaySchedules.test.tsx`

**Interfaces:**
- Consumes: Task 1's types and `payScheduleSummary`, `periodsBetween`; Task 3's routes.
- Produces: `<PayScheduleForm schedule?={PaySchedule} others={PaySchedule[]} onSaved={(s) => void} onClose />`, `<RemovePaySchedule schedule jobs onRemoved onClose />` (used again in Task 7).

- [ ] **Step 1: Write the failing tests** (open a job's settings at its Pay panel, as `RoleSettings` tests do):
  - The Rate card shows a "Pay schedule" picker listing "None", the schedules, and "＋ New pay schedule…".
  - "＋ New pay schedule…" opens "New pay schedule" with Name and How often. Picking Every two weeks shows Period start, Payday and If payday is a weekend; Twice a month shows two Days of the month; Every N days shows Every and Period start. A preview lists the next three periods as "Dec 6 – Dec 19 · paid Thu, Dec 24".
  - Saving it picks it for the job. The frequency picker is replaced by "Every two weeks · from the pay schedule", and the job's Pay & benefits section shows "Every two weeks" from the schedule, not the job's stored frequency, so the two can't disagree. Editing the schedule to Monthly changes both.
  - "Edit" opens the same fields filled in; renaming saves.
  - "Remove" asks "Remove Penn biweekly?" with "Used by 2 jobs: Registered Nurse, Unit Clerk. They'll keep paying every two weeks, with no dates." (or "They'll keep their pay, with no dates." for Every N days, "No job uses it." for none). Confirming clears the picker to None.
  - A name already used shows "You already have a pay schedule called Penn biweekly." beside the field.
  - Changing the rate from 24.50 to 26 and saving asks "Use $26/hr for…" with "Starting on" and a day picker set to today (chosen), and "Earlier paydays too, since the job started"; moving the day to Jan 4, 2027 saves `rateDay: "2027-01-04"`; choosing the second saves `rateFrom: "earlier"`. The pay history's date field is a day picker. Setting a first rate asks nothing.

- [ ] **Step 2: Run them to see them fail**
  Run: `pnpm exec vitest run web/src/PaySchedules.test.tsx --testTimeout=30000`
  Expected: FAIL.

- [ ] **Step 3: Implement.** Follow the shift types pattern in `web/src/ShiftForm.tsx` (pick, add, change, remove where the choice is made). Use the kit's `Dialog`, `DialogHeader`, `Selector`, `NumberInput`, `TextInput`, `AlertDialog`. Name errors map from `PayScheduleError` to sentences in the form. The rate question is a small dialog shown by the pay save when ruling 5 applies; its second option's month comes from `rateSince`.

- [ ] **Step 4: Run them to see them pass**, plus `web/src/RoleSettings*.test.tsx`.
- [ ] **Step 5: Commit** — "A job picks, adds, changes or removes its pay schedule in its pay settings, and a new rate asks whether earlier paydays use it"

### Task 6: Paydays in Schedule's items

**Files:**
- Modify: `core/home-schedule.ts`
- Test: `core/home-schedule.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `ScheduleKind` gains `"pay"`; `ScheduleItem` gains `jobs?: string[]` and `period?: { start: string; end: string }`.
  - `ScheduleFeed` gains `pay?: { schedules: PaySchedule[]; jobs: PayJob[]; from: string; to: string }`.
  - `ScheduleKindFilter` gains `"pay"`; `scheduleKinds` labels it "Pay"; `jobsOf(item): string[]` replaces `jobOf` (shift and event: `[parentId]`; pay: `jobs`); `scheduleJobIds` and `filterSchedule` use it.
  - `export function paydayWindow(today: string): { from: string; to: string }` — two years each way (ruling 6).

- [ ] **Step 1: Write the failing tests:** one item per payday in the window, `kind: "pay"`, `id: "pay:<scheduleId>:<payday>"`, `title: "Payday · Registered Nurse"` or `"Payday · 2 jobs"`, `detail` the schedule's name, `jobs` and `period` set; none before a job's start or after a past job's end; none when the schedule pays no job; the Filter's job choice keeps a two-job payday for either job; `scheduleKinds` lists "Pay" only when a payday is on the calendar.
- [ ] **Step 2: Run them to see them fail** — `pnpm exec vitest run core/home-schedule.test.ts`.
- [ ] **Step 3: Implement** with `periodsBetween` and `jobPaidIn`.
- [ ] **Step 4: Run them to see them pass**, plus `core/schedule-*.test.ts`.
- [ ] **Step 5: Commit** — "Schedule's items include paydays, one per schedule and day, with the jobs they pay"

### Task 7: Paydays on Schedule

**Files:**
- Modify: `web/src/ScheduleCard.tsx` (load `/api/pay-schedules`; `KIND_FILTERS` gains `"pay"`)
- Modify: `web/src/ScheduleItemCard.tsx` (the opened payday)
- Modify: `web/src/ScheduleWeek.tsx` and the month view's styles, `web/src/schedule-card.css` (`is-pay` marker)
- Modify: `web/src/HomeScheduleSettings.tsx` (a "Pay schedules" card)
- Test: `web/src/SchedulePay.test.tsx`

- [ ] **Step 1: Write the failing tests:** with a job on a two-weekly schedule, Schedule's month shows "Payday · Registered Nurse" on its payday; the Filter lists Pay, and choosing only Pay hides shifts and keeps the payday, and is still chosen after a reload; opening the payday shows "Pays for Dec 6 – Dec 19" and, per job, `estimateText`'s line; Schedule's settings list the schedule with "Used by Registered Nurse", and Edit, Remove and "New pay schedule…" work there with Task 5's dialogs; a schedule no job uses says "No job uses it".
- [ ] **Step 2: Run them to see them fail** — `pnpm exec vitest run web/src/SchedulePay.test.tsx --testTimeout=30000`.
- [ ] **Step 3: Implement.** The feed's `pay` is `{ ...body, ...paydayWindow(today) }`. The payday marker is small and quiet, within Schedule's existing item styles.
- [ ] **Step 4: Run them to see them pass**, plus `web/src/Schedule*.test.tsx`.
- [ ] **Step 5: Commit** — "Paydays show on Schedule under Pay in its Filter, open to their period and each job's estimate, and Schedule's settings keep the pay schedules"

### Task 8: Pay periods on a job's page

**Files:**
- Create: `web/src/RolePayPeriods.tsx`
- Modify: `web/src/RoleView.tsx` (a "Pay periods" card beside "Pay & benefits", jobs only)
- Test: `web/src/RolePayPeriods.test.tsx`

- [ ] **Step 1: Write the failing tests:**
  - With no schedule: "No pay schedule yet." and "Pick one in this job's pay settings.", with a button that opens the settings at Pay.
  - With one: the schedule's name and `payScheduleSummary`; "This period: Dec 6 – Dec 19 · payday Thu, Dec 24"; the hours so far and `estimateText`'s line.
  - A past job shows "Last period" with the period holding its end date (ruling 11).
  - "Linked to this job" lists the next 10 shifts, events and paydays, then "Past" with 10 and "Show more" adding 10 at a time.
- [ ] **Step 2: Run them to see them fail** — `pnpm exec vitest run web/src/RolePayPeriods.test.tsx --testTimeout=30000`.
- [ ] **Step 3: Implement** with `usePaySchedules`, `useShifts`, the schedule events, and `scheduleItems` filtered by `jobsOf`; the payday window is from the job's start to two years ahead of today.
- [ ] **Step 4: Run them to see them pass**, plus `web/src/RoleView*.test.tsx`.
- [ ] **Step 5: Commit** — "A job's page shows its pay schedule, this period's hours and estimate, and the shifts, events and paydays linked to it"

### After each pull request's tasks

tsc; a browser check on the test copy (127.0.0.1:5174), never the occupant's own data; a fresh review on the most capable model; Important findings fixed test-first; the chained suite and the build; push; a stacked pull request with no "Generated with" line; `get_status`.

### Task 9: Changing a payday (its own pull request, after Task 8)

The design's "Changing a payday" section. **The occupant asked that the screen not be crammed; the screen is mocked up first and built only after they pick a round.**

**Files:**
- Create: `web/prototypes/payday-changes/` (rounds `1.html`, `2.html`, … then the picked one as `index.html`, and a README of what each tried and what was decided). Each opens on its own in a browser. Prototype commits stay local until approved and built.
- Create: `core/payday-changes.ts`, `server/payday-changes.ts`, `web/src/PaydayChange.tsx`
- Modify: `server/db.ts`, `server/app.ts`, `server/portability.ts`, `core/pay-estimate.ts`, `core/home-schedule.ts`, `web/src/ScheduleItemCard.tsx`, `web/src/RolePayPeriods.tsx`
- Test: `core/payday-changes.test.ts`, `server/payday-changes.test.ts`, `web/src/PaydayChange.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export const PAYDAY_OUTCOMES = ["paid", "not-paid", "paid-late", "different-amount", "different-rate", "moved"] as const;
  export type PaydayOutcome = (typeof PAYDAY_OUTCOMES)[number];
  export type PaydayChange = {
    id: string; scheduleId: string;
    jobId: string | null;          // null only for "moved", which is the schedule's
    from: string; through: string | null; // paydays as the schedule makes them; through null = every one after; through === from = just this one
    outcome: PaydayOutcome;
    paidOn: string | null;         // paid-late: the day it came; moved: the new payday
    amount: number | null;         // paid-late (optional), different-amount
    rate: number | null;           // different-rate
    note: string; createdAt: string;
  };
  export function preparePaydayChange(input: unknown, makeId: () => string, now: string): { ok: true; value: PaydayChange } | { ok: false; error: PaydayChangeError };
  export function changeFor(changes: PaydayChange[], scheduleId: string, jobId: string, payday: string): PaydayChange | null; // the latest made that covers it
  ```
  Routes: `GET/POST /api/payday-changes`, `PUT/DELETE /api/payday-changes/:id`; a `payday_changes` table, in both portability lists.
- Rulings: "moved" is offered for one payday only; a payday covered by two changes for one job uses the one made last; `estimatePeriod` uses a "different-rate" change's rate for that payday's period in place of the logged rate.

- [ ] **Step 1: Mock up two or three rounds** of the change screen in `web/prototypes/payday-changes/`, each opening with "What happened?" and showing only that answer's fields. Show them to the occupant and record the pick in the README. **Stop until they pick.**
- [ ] **Step 2: Write the failing core and server tests:** each outcome's required fields (`not-paid` needs nothing but allows why; `paid-late` needs `paidOn`; `different-amount` needs `amount`; `different-rate` needs `rate`; `moved` needs `paidOn`, refuses a range and refuses a `jobId`); `changeFor` over just-this, a range and every-one-after; a moved payday shows on its new day in `scheduleItems`; a not-paid payday's item reads "Payday · Registered Nurse · Not paid"; a different-rate change sets that period's estimate; add, change and remove through the routes; a backup keeps the changes.
- [ ] **Step 3: Run them to see them fail**, implement, and run them to see them pass.
- [ ] **Step 4: Write the failing web tests** from the picked mockup: "Change this payday…" on an opened payday; choosing "Not paid" shows only Why; saving marks the payday "Not paid" on Schedule and on the job's page; opening it again edits it; "Remove this change" asks first and puts the payday back.
- [ ] **Step 5: Run them to see them fail**, implement, run them to see them pass, and commit — "A payday can be changed on its own, for a run of paydays, or from then on: not paid, paid late, a different amount or rate, or moved, with why"

## After building Tasks 1–4: the review

A fresh review of the core and server found no Critical findings. Period and payday arithmetic matched a brute-force check for every kind, payday gap and weekend rule.

Fixed, each with a test that failed first:
- A job with no start date logged no changed rate at all. It now logs the change, without a "Starting rate".
- Adding a change in the history and changing the rate in the same save logged the raise twice. A rate the occupant logged themselves in that save is not logged again.
- A rate day like 2026-02-30 was accepted. It must now be a real day.
- A pay save that leaves out `payScheduleId` (today's pay settings form) cleared the job's schedule. It now keeps it.
- Undo could bring back a link to a removed schedule, and the next save then failed. A link to a removed schedule now reads as none and saves as none.

Deferred minors (for Task 5 or later):
- Pay settings still show history dates as a month input and say "Give every change a month". Task 5 changes both to a day.
- Twice a month on the 30th and 31st (or 29th and 30th) gives a month-long February period and a one-day March period. The schedule form in Task 5 should steer away from days that close together.
- "Earlier paydays too" keeps the old change's kind, so a raise rewritten lower still reads "Raise to $22/hr".
- Restoring a backup beside a schedule with the same name but a different id leaves two with that name, and saving either asks for a new name.

## Change of scope: no estimates for now (2026-12-19)

The occupant decided a payday shows only as that job's payday, with no hours or estimated pay, because Docier can't yet know the hours actually worked (see the design's "Simpler for now"). So:
- Task 2's estimate (`shiftMinutes`, `periodMinutes`, `rateOn`, `estimatePeriod`, `estimateText`) was removed. What later tasks need of it, the `PayJob` type and `jobPaidIn`, moved to `core/pay-jobs.ts`.
- Task 5 asks no rate question ("Earlier paydays too"); a changed rate is logged from today, or the day picked.
- Task 8 lists a job's periods and paydays with no hours or estimate line.
- Task 9's change form shows no estimate beside the amount.
- Ruling 3 (each shift at its day's rate) and Ruling 4a no longer reach a screen.

## After building Task 5: the browser check and the review

In building:
- Task 5 asks no rate question, by the change of scope. A changed rate shows "Starting on", today unless moved, and saves `rateDay`.
- The schedule box opens in place in the Rate card, as shift types do in the shift form, rather than a dialog over the settings dialog. "How often" and the weekend rule take the full width so they read in full (found in the browser check).
- How often a job is paid follows its schedule on the server, when the job picks it and when the schedule changes, so the job page and settings agree.

Fixed from the review, each with a test that failed first:
- Removing a schedule left the job's old "how often", against what the question said. It now keeps the schedule's.
- A job on an every-N-days schedule kept an old frequency on the job page. It now shows none.
- Removing or changing a schedule and then closing settings left the job page stale, and a later save could fail. The job now reloads when a schedule is saved or removed.
- A failed request left the remove buttons disabled for good. It now says it failed and can be tried again.
- Removing a schedule the job had only just picked said "No job uses it" (found in the browser check).

Deferred minors:
- A cleared "Starting on" day opens Pay history with "Give every change a date", not the Pay panel.
- "Starting on" takes a day before the job started, and is ignored when the same rate is added in Pay history.
- The picker shows "None" for a moment each time Pay opens, while the schedules load; going to another panel and back reopens an open schedule box empty.
- A schedule change records a pay edit on each job that follows it.
- Saving pay rewrites an older month-only change to the 1st of its month.
- Focus drops to the page when the schedule box closes, Edit and Remove don't name the schedule, and field errors aren't tied to their field.
- An every-90-days schedule previews fewer than three paydays.
- The job page could say "Every 10 days" for an every-N-days schedule instead of nothing.

## After building Tasks 6–7: the browser check and the review

In building:
- An opened payday shows its day, "Pays for Dec 6 – Dec 19", each job it pays and its schedule, with no estimate (the change of scope). It has no Edit or Delete: it says to change it in the job's pay settings or in Schedule's settings.
- Ruling 9 is out of date: Schedule's Filter now counts every kind, so Pay is counted like the others.
- Schedule's settings keep the pay schedules after the Save button, since each change to one is kept at once (found in the browser check). Settings search finds them.

Fixed from the review, each with a test that failed first:
- The shift form failed once any job used a pay schedule: it worked out paydays with no days to show them for. Every part of Schedule now reads the one feed with the window, and paydays without a window are skipped.
- Coming up listed two years of paydays. It now lists each schedule's next payday only; the calendar still shows them all.
- A job with only paydays, such as a past one, read "A job" in the Filter. Its pay now names it.
- A past job with no end date got paydays two years ahead. It now gets none, since when it ended isn't known.

Deferred minors:
- A payday row says "Payday" twice: in the time column and in its title.
- A job with only an organization reads "Payday · " and "used by , …".
- A year-only end date ("2024") stops paydays at the start of that year.
- If loading pay schedules fails on a later reload, paydays leave Schedule without a word.
- Focus drops to the page when the Pay schedules settings box closes.
- The opened payday's hint isn't a link to the pay settings.
- The Filter's Pay count is every payday in the four-year window (104 for one two-weekly schedule).

## After building Task 8: the browser check and the review

In building:
- A job's page has a third folding card, "Pay periods", after Setup and Pay & benefits, marked as yours alone. It shows the schedule's name and summary with Change, and this period with its payday; then "Coming up" and "Past" lists of the job's shifts, events and paydays, ten at a time with Show more (ruling 12). No hours or estimate (the change of scope).
- The browser check found the card's heading reading the role as first loaded while its list read the fresh pay schedules, so it could say "No pay schedule yet." over a list of paydays. Both now come from one load, and the card loads again when the job is saved.

Fixed from the review, each with a test that failed first:
- A job not yet started showed a "This period" its list didn't have. It now shows its "First period".
- A past job with no start date could name a last period its list didn't reach. The list now reaches back to it.
- Internships could pick a schedule but got no paydays, and weren't followed or cleared with it. They're now paid on schedules like jobs.
- A past job's page listed none of its shifts. Its own page now keeps them; Schedule still leaves them out.
- The job page's folding cards reset every time (a project rule). Which are open is now kept, for every job.

Deferred minors:
- Dates have no year, so rows from different years look alike.
- The card's region repeats its section's name for screen readers.
- Show more counts carry over when another job opens in the same page.
- An event under way since yesterday shows only in Past.
- A schedule changed in Schedule's settings, or a shift added from Home, shows on an open job page only once it loads again.
- A stored start date that isn't a date hides every payday.

## After building Task 9: the browser check and the review

Built as planned, with the approved round 2 mockup (`web/prototypes/payday-changes/`): the opened payday on Schedule grows in place, and a payday on a job's page opens in place with the same panel.

Rulings made while building:

- A payday's change card names the job only when the payday pays more than one; then "For" picks the job.
- The old hint ("Change it in the job's pay settings…") gives way to "Change this payday…", as the mockup shows.
- Moved stays the schedule's: an edit can't turn a job's change into a move, or a move into a job's change.

The browser check (test copy) found one thing, fixed test-first: a payday whose only job was changed still offered "Change this payday…", which could only offer Moved. Now a job takes a new change only when none starts on that payday; one that starts there is changed with its own Edit.

The review found five Important things, all fixed test-first:

1. A change a newer run covered could no longer be seen, changed or removed. Every change covering a payday now shows, the one in effect first; older ones say "A newer change covers this payday." and keep Edit and Remove.
2. A payday inside a run couldn't take a change of its own. Now it can, and the newer one wins.
3. Changes outlived what they belong to. A removed job's changes go with it. When a schedule changes, a change that no longer covers any of its paydays (a one-payday change or a move on a day it no longer pays) goes too. Runs that still cover a payday stay.
4. Saving or removing a move closed Schedule's card. The card now follows the payday to its new day.
5. The keyboard was lost when the form opened or closed. It now goes to the answers, and back to the payday after Save, Cancel or Escape.

Minor ones fixed along the way:

- The card holds open while it asks whether to remove a change.
- Editing a run from a later payday shows its own last payday.
- On a job's page, Moved names every job the move moves.
- Restored rows with an unknown answer are left out.
- The usual rate shows in the job's currency.
- Changes made in the same moment list in the order made.

Left for later:

- An edit keeps when a change was first made, so where two changes overlap, the one first made last still wins after either is edited.
- The change block repeats its answer ("Changed · Not paid" over "Not paid.").
- Dates still have no year.
