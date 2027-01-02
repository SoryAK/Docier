/** Schedule items for Home: events, shifts, paydays, interviews, offer decisions and dated tasks. */
import { jobPaidIn, type PayJob, jobName } from "./pay-jobs";
import { periodsBetween, type PaySchedule } from "./pay-schedule";
import { changeFor, moveFor, paydayMark, type PaydayChange } from "./payday-changes";

export type ScheduleKind = "event" | "shift" | "pay" | "interview" | "offer" | "task";

export type ScheduleFeed = {
  opportunities: Array<{ id: string; title: string; organization: string }>;
  applications: Array<{ id: string; opportunity_id: string; stage: string }>;
  interviews: Array<{ id: string; application_id: string; kind: string; scheduled_at: string; notes: string }>;
  offers: Array<{ id: string; application_id: string; summary: string; decision_due_at: string | null }>;
  plans: Array<{
    id: string;
    title: string;
    status: string;
    tasks: Array<{ id: string; plan_id: string; title: string; due_on: string | null; status: string }>;
  }>;
  shifts?: Array<{
    id: string;
    role_id: string;
    day: string;
    start: string;
    end: string;
    name: string;
    note: string;
    series_id: string | null;
    role_title: string;
    organization: string;
    role_current: boolean;
    series_size: number;
    /** Part of a repeat with no end date. */
    repeat_open?: boolean;
  }>;
  /** Events: a day or a run of days, all day (no times) or timed, maybe on a job. */
  events?: Array<{
    id: string;
    title: string;
    first: string;
    last: string;
    start: string | null;
    end: string | null;
    note: string;
    role_id: string | null;
    role_title: string | null;
    organization: string | null;
  }>;
  /** Pay schedules and every job's pay, and the days to show paydays for. */
  pay?: { schedules: PaySchedule[]; jobs: PayJob[]; from: string; to: string; changes?: PaydayChange[] };
};

/** Where a day falls in an event that runs across days. */
export type ScheduleSpan = { first: string; last: string; index: number; count: number };

export type ScheduleItem = {
  kind: ScheduleKind;
  id: string;
  parentId: string;
  day: string;
  time: string | null;
  /** A shift's end time, or a timed event's on its last day; null otherwise. */
  until: string | null;
  title: string;
  detail: string;
  done: boolean;
  open: boolean;
  /** Events only: an event is an item on each of its days, and this says which. */
  span?: ScheduleSpan;
  /** Paydays only: the jobs it pays, and the days the period ran. */
  jobs?: string[];
  period?: { start: string; end: string };
  /** Paydays only: the day the schedule makes it, which a move puts on another `day`. */
  payday?: string;
};

export const INTERVIEW_KINDS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "phone-screen", label: "Phone screen" },
  { value: "interview", label: "Interview" },
  { value: "panel", label: "Panel" },
  { value: "final", label: "Final" },
];

const KIND_ORDER: ScheduleKind[] = ["event", "shift", "pay", "interview", "offer", "task"];
const DECIDED_STAGES = new Set(["accepted", "declined", "withdrawn", "rejected"]);

const pad = (n: number) => String(n).padStart(2, "0");
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(y, m, 0).getDate();
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function readScheduleDate(value: string | null | undefined): { day: string; time: string | null } | null {
  if (!value) return null;
  const m = DATE_RE.exec(value.trim());
  if (!m) return null;
  const [, ys, ms, ds, hs, mins, secs, zone] = m;
  const y = Number(ys);
  const mo = Number(ms);
  const d = Number(ds);
  if (!validDay(y, mo, d)) return null;
  if (hs === undefined) return { day: `${ys}-${ms}-${ds}`, time: null };
  const h = Number(hs);
  const mi = Number(mins);
  if (h > 23 || mi > 59 || (secs !== undefined && Number(secs) > 59)) return null;
  if (!zone) return { day: `${ys}-${ms}-${ds}`, time: `${hs}:${mins}` };
  let z = zone;
  if (z !== "Z" && !z.includes(":")) z = `${z.slice(0, 3)}:${z.slice(3)}`;
  const date = new Date(`${ys}-${ms}-${ds}T${hs}:${mins}:${secs ?? "00"}${z}`);
  if (Number.isNaN(date.getTime())) return null;
  return { day: localDay(date), time: `${pad(date.getHours())}:${pad(date.getMinutes())}` };
}

export function interviewKindLabel(kind: string): string {
  if (!kind.trim()) return "Interview";
  return INTERVIEW_KINDS.find((k) => k.value === kind)?.label ?? kind;
}

/** The day `by` days after `day`, by the calendar so a clock change never moves it. */
function addDays(day: string, by: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

function byOrder(a: ScheduleItem, b: ScheduleItem): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  // On a day, an event that runs across days comes first, as its bar does.
  const aRange = (a.span?.count ?? 1) > 1;
  if (aRange !== ((b.span?.count ?? 1) > 1)) return aRange ? -1 : 1;
  if ((a.time === null) !== (b.time === null)) return a.time === null ? -1 : 1;
  if (a.time !== b.time && a.time !== null && b.time !== null) return a.time < b.time ? -1 : 1;
  return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
}

/** `pastRoles` keeps the shifts of jobs no longer held, for a job's own page; Schedule leaves them out. */
export function scheduleItems(feed: ScheduleFeed, options: { pastRoles?: boolean } = {}): ScheduleItem[] {
  const opps = new Map(feed.opportunities.map((o) => [o.id, o]));
  const apps = new Map(feed.applications.map((a) => [a.id, a]));
  const oppOf = (applicationId: string) => {
    const app = apps.get(applicationId);
    return { app, opp: app ? opps.get(app.opportunity_id) : undefined };
  };
  const items: ScheduleItem[] = [];

  for (const iv of feed.interviews) {
    const when = readScheduleDate(iv.scheduled_at);
    if (!when) continue;
    const { opp } = oppOf(iv.application_id);
    const label = !iv.kind.trim() || iv.kind === "interview" ? "" : ` · ${interviewKindLabel(iv.kind)}`;
    items.push({
      kind: "interview",
      id: iv.id,
      parentId: iv.application_id,
      day: when.day,
      time: when.time,
      until: null,
      title: `Interview · ${opp?.organization ?? ""}`,
      detail: `${opp?.title ?? ""}${label}`,
      done: false,
      open: true,
    });
  }

  for (const offer of feed.offers) {
    const when = readScheduleDate(offer.decision_due_at);
    if (!when) continue;
    const { app, opp } = oppOf(offer.application_id);
    items.push({
      kind: "offer",
      id: offer.id,
      parentId: offer.application_id,
      day: when.day,
      time: null,
      until: null,
      title: `Offer decision · ${opp?.organization ?? ""}`,
      detail: offer.summary,
      done: false,
      open: !(app && DECIDED_STAGES.has(app.stage)),
    });
  }

  for (const plan of feed.plans) {
    if (plan.status === "completed") continue;
    for (const t of plan.tasks) {
      const when = readScheduleDate(t.due_on);
      if (!when) continue;
      items.push({
        kind: "task",
        id: t.id,
        parentId: plan.id,
        day: when.day,
        time: null,
        until: null,
        title: t.title,
        detail: `Task · ${plan.title}`,
        done: t.status === "done",
        open: true,
      });
    }
  }

  for (const sh of feed.shifts ?? []) {
    if (!sh.role_current && !options.pastRoles) continue;
    const when = readScheduleDate(sh.day);
    if (!when || when.time !== null) continue;
    items.push({
      kind: "shift",
      id: sh.id,
      parentId: sh.role_id,
      day: when.day,
      time: sh.start,
      until: sh.end,
      title: sh.name.trim() || "Shift",
      detail: sh.organization.trim() || sh.role_title,
      done: false,
      open: false,
    });
  }

  for (const ev of feed.events ?? []) {
    const first = readScheduleDate(ev.first);
    const last = readScheduleDate(ev.last);
    if (!first || !last || first.time !== null || last.time !== null || last.day < first.day) continue;
    const count = Math.round((Date.parse(`${last.day}T00:00:00Z`) - Date.parse(`${first.day}T00:00:00Z`)) / 86_400_000) + 1;
    const job = ev.role_id ? (ev.organization?.trim() || ev.role_title?.trim() || "") : "";
    for (let index = 0; index < count; index++) {
      items.push({
        kind: "event",
        id: ev.id,
        parentId: ev.role_id ?? "",
        day: addDays(first.day, index),
        time: index === 0 ? ev.start : null,
        until: index === count - 1 ? ev.end : null,
        title: ev.title,
        detail: job ? `Event · ${job}` : "Event",
        done: false,
        open: true,
        span: { first: first.day, last: last.day, index, count },
      });
    }
  }

  // One payday per schedule and day, naming the jobs it pays then; none without real days to show them for.
  const window = feed.pay && DAY.test(feed.pay.from) && DAY.test(feed.pay.to) ? feed.pay : null;
  for (const schedule of window?.schedules ?? []) {
    const jobs = window!.jobs.filter((job) => job.pay.payScheduleId === schedule.id);
    if (jobs.length === 0) continue;
    // Periods paid on the same day (a weekend payday moved to Monday, say) make one payday, covering them all.
    const byPayday = new Map<string, { start: string; end: string; paid: Set<PayJob> }>();
    // A payday moved into these days counts too, though the schedule made it before or after them; it keeps its own period.
    const movedIn = (window!.changes ?? []).filter(
      (change) =>
        change.outcome === "moved" &&
        change.scheduleId === schedule.id &&
        change.paidOn !== null &&
        change.paidOn >= window!.from &&
        change.paidOn <= window!.to &&
        (change.from < window!.from || change.from > window!.to),
    );
    const periods = [...periodsBetween(schedule, window!.from, window!.to), ...movedIn.flatMap((change) => periodsBetween(schedule, change.from, change.from))];
    for (const period of periods) {
      const paid = jobs.filter((job) => jobPaidIn(job, period));
      if (paid.length === 0) continue;
      const day = byPayday.get(period.payday);
      if (!day) byPayday.set(period.payday, { start: period.start, end: period.end, paid: new Set(paid) });
      else {
        if (period.start < day.start) day.start = period.start;
        if (period.end > day.end) day.end = period.end;
        for (const job of paid) day.paid.add(job);
      }
    }
    for (const [payday, day] of byPayday) {
      const paid = jobs.filter((job) => day.paid.has(job));
      const period = { payday, start: day.start, end: day.end };
      // A changed payday says so: one job's mark, or how many of its jobs were changed; a moved one shows on its new day.
      const changes = window!.changes ?? [];
      const moved = moveFor(changes, schedule.id, period.payday);
      const changed = paid.map((job) => ({ job, change: changeFor(changes, schedule.id, job.id, period.payday) })).filter((entry) => entry.change);
      const marks: string[] = [];
      if (paid.length === 1 && changed[0]) marks.push(paydayMark(changed[0].change!, changed[0].job.pay.currency));
      if (moved) marks.push("Moved");
      if (paid.length > 1 && changed.length > 0) marks.push(`${changed.length} changed`);
      const name = paid.length === 1 ? `Payday · ${jobName(paid[0]!)}` : `Payday · ${paid.length} jobs`;
      items.push({
        kind: "pay",
        id: `pay:${schedule.id}:${period.payday}`,
        parentId: "",
        day: moved?.paidOn ?? period.payday,
        payday: period.payday,
        time: null,
        until: null,
        title: [name, ...marks].join(" · "),
        detail: schedule.name,
        done: false,
        open: false,
        jobs: paid.map((job) => job.id),
        period: { start: period.start, end: period.end },
      });
    }
  }

  return items.sort(byOrder);
}

/**
 * A job's own items, as its page lists them: what's coming (today on, soonest
 * first) and what's past (latest first). An event over several days is listed
 * once, on its first day.
 */
export function itemsForJob(items: ScheduleItem[], jobId: string, today: string): { next: ScheduleItem[]; past: ScheduleItem[] } {
  const own = items.filter((item) => jobsOf(item).includes(jobId) && (!item.span || item.span.index === 0)).sort(byOrder);
  return { next: own.filter((item) => item.day >= today), past: own.filter((item) => item.day < today).reverse() };
}

/** Paydays on Schedule run two years back and two years ahead of today. */
export function paydayWindow(today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const shift = (years: number) => {
    const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
    return `${y + years}-${pad(m)}-${pad(Math.min(d, last))}`;
  };
  return { from: shift(-2), to: shift(2) };
}

/**
 * Tasks and open offer decisions with no date (or none that reads). The calendar
 * can't place them, so Coming up lists them under "No date", where they open,
 * change and remove like the rest. Their `day` is "".
 */
export function undatedItems(feed: ScheduleFeed): ScheduleItem[] {
  const opps = new Map(feed.opportunities.map((o) => [o.id, o]));
  const apps = new Map(feed.applications.map((a) => [a.id, a]));
  const items: ScheduleItem[] = [];
  for (const offer of feed.offers) {
    if (readScheduleDate(offer.decision_due_at)) continue;
    const app = apps.get(offer.application_id);
    if (app && DECIDED_STAGES.has(app.stage)) continue;
    const opp = app ? opps.get(app.opportunity_id) : undefined;
    items.push({ kind: "offer", id: offer.id, parentId: offer.application_id, day: "", time: null, until: null, title: `Offer decision · ${opp?.organization ?? ""}`, detail: offer.summary, done: false, open: true });
  }
  for (const plan of feed.plans) {
    if (plan.status === "completed") continue;
    for (const t of plan.tasks) {
      // A done one stays too, marked done, as a dated one stays on the calendar: it can be reopened or removed.
      if (readScheduleDate(t.due_on)) continue;
      items.push({ kind: "task", id: t.id, parentId: plan.id, day: "", time: null, until: null, title: t.title, detail: `Task · ${plan.title}`, done: t.status === "done", open: true });
    }
  }
  return items;
}

export function comingUp(
  items: ScheduleItem[],
  today: string,
): { overdue: ScheduleItem[]; days: Array<{ day: string; items: ScheduleItem[] }> } {
  const overdue = items
    .filter((i) => i.day < today && ((i.kind === "task" && !i.done) || (i.kind === "offer" && i.open)))
    .sort(byOrder);
  const days: Array<{ day: string; items: ScheduleItem[] }> = [];
  // Paydays run two years ahead; Coming up lists only each schedule's next one.
  const paySeen = new Set<string>();
  for (const item of [...items].sort(byOrder)) {
    if (item.day < today) continue;
    if (item.kind === "pay") {
      const schedule = item.id.slice(0, item.id.lastIndexOf(":"));
      if (paySeen.has(schedule)) continue;
      paySeen.add(schedule);
    }
    // A range is listed once: on its first day, or on today while it runs.
    if (item.span && item.span.index > 0 && item.day !== today) continue;
    if (item.kind === "task" && item.done) continue;
    if (item.kind === "offer" && !item.open) continue;
    const last = days[days.length - 1];
    if (last && last.day === item.day) last.items.push(item);
    else days.push({ day: item.day, items: [item] });
  }
  return { overdue, days };
}

export function itemsOn(items: ScheduleItem[], day: string): ScheduleItem[] {
  return items.filter((i) => i.day === day);
}

/** The kinds of item on a day, in the order the month's dots show them. */
export function kindsOn(items: ScheduleItem[], day: string): ScheduleKind[] {
  const present = new Set(itemsOn(items, day).map((i) => i.kind));
  return KIND_ORDER.filter((k) => present.has(k));
}

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Minutes of work in the week holding `today`, Sunday to Saturday as the month
 * grid runs. A shift counts in full in the week it starts, overnight ones too;
 * shifts of roles you're no longer in don't count.
 */
export function weekHours(feed: ScheduleFeed, today: string): number {
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const first = localDay(new Date(y, m - 1, d - date.getDay()));
  const last = localDay(new Date(y, m - 1, d - date.getDay() + 6));
  let total = 0;
  for (const sh of feed.shifts ?? []) {
    if (!sh.role_current || sh.day < first || sh.day > last) continue;
    const length = minutesOf(sh.end) - minutesOf(sh.start);
    total += length > 0 ? length : length + 24 * 60;
  }
  return total;
}

/** "36 h", or "37 h 30 m" when there are minutes over. */
export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${h} h` : `${h} h ${rest} m`;
}

/** A kind the Schedule card's Filter can tick: shifts, events, paydays, or the job search and tasks. */
export type ScheduleKindFilter = "shifts" | "events" | "pay" | "rest";

/** What the Filter narrows to: the ticked kinds (none ticked is every kind) and a job ("" is every job). */
export type ScheduleShow = { kinds: ScheduleKindFilter[]; job: string };

function bucketOf(kind: ScheduleKind): ScheduleKindFilter {
  return kind === "shift" ? "shifts" : kind === "event" ? "events" : kind === "pay" ? "pay" : "rest";
}

/** The jobs an item belongs to: a shift's or event's one job, or the jobs a payday pays. Nothing else has any. */
export function jobsOf(item: ScheduleItem): string[] {
  if (item.kind === "pay") return item.jobs ?? [];
  return (item.kind === "shift" || item.kind === "event") && item.parentId ? [item.parentId] : [];
}

export function filterSchedule(items: ScheduleItem[], show: ScheduleShow): ScheduleItem[] {
  return items.filter((item) => (show.kinds.length === 0 || show.kinds.includes(bucketOf(item.kind))) && (!show.job || jobsOf(item).includes(show.job)));
}

/**
 * The kinds the Filter offers: those on the calendar, in order. The job search
 * and tasks read "Tasks" while tasks are all you can schedule there, and
 * "Job search" once interviews and offers are back.
 */
export function scheduleKinds(items: ScheduleItem[], canAddApplicationItems: boolean): Array<{ value: ScheduleKindFilter; label: string }> {
  const present = new Set(items.map((item) => bucketOf(item.kind)));
  const choices: Array<{ value: ScheduleKindFilter; label: string }> = [];
  if (present.has("shifts")) choices.push({ value: "shifts", label: "Shifts" });
  if (present.has("events")) choices.push({ value: "events", label: "Events" });
  if (present.has("pay")) choices.push({ value: "pay", label: "Pay" });
  if (present.has("rest")) choices.push({ value: "rest", label: canAddApplicationItems ? "Job search" : "Tasks" });
  return choices;
}

/** The jobs with a shift, event or payday on the calendar, in the order they first come. */
export function scheduleJobIds(items: ScheduleItem[]): string[] {
  return [...new Set(items.flatMap(jobsOf))];
}

/** Another shift a shift overlaps, and the clock times they overlap. */
export type ShiftClash = { with: ScheduleItem; from: string; to: string };

function clockOf(minutes: number): string {
  const inDay = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(inDay / 60)).padStart(2, "0")}:${String(inDay % 60).padStart(2, "0")}`;
}

/**
 * A shift's start and end as wall-clock minutes since the epoch: its day as a UTC
 * date plus its clock time, so DST never moves it. An end at or before the start
 * runs into the next day. Null for anything but a shift with a start and an end.
 */
export function shiftSpan(item: ScheduleItem): { start: number; end: number } | null {
  if (item.kind !== "shift" || !item.time || !item.until) return null;
  const [y, m, d] = item.day.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d) / 60000 + minutesOf(item.time);
  const length = minutesOf(item.until) - minutesOf(item.time);
  return { start, end: start + (length > 0 ? length : length + 1440) };
}

/** The local clock reading of a date as wall-clock minutes since the epoch. */
export function wallMinutes(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()) / 60000;
}

/**
 * Shifts that overlap another, by id. Wall-clock times on calendar days, so an
 * overnight shift runs into the next morning; one shift may end as the next begins.
 */
export function shiftClashes(items: ScheduleItem[]): Map<string, ShiftClash[]> {
  const spans = items
    .flatMap((item) => {
      const span = shiftSpan(item);
      return span ? [{ item, ...span }] : [];
    })
    .sort((a, b) => a.start - b.start);
  const clashes = new Map<string, ShiftClash[]>();
  const add = (id: string, clash: ShiftClash) => clashes.set(id, [...(clashes.get(id) ?? []), clash]);
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length && spans[j].start < spans[i].end; j++) {
      const a = spans[i];
      const b = spans[j];
      const from = clockOf(b.start);
      const to = clockOf(Math.min(a.end, b.end));
      add(a.item.id, { with: b.item, from, to });
      add(b.item.id, { with: a.item, from, to });
    }
  }
  return clashes;
}

/**
 * What a shift being added or changed would overlap: one clash per shift it
 * meets, on any of its days, in the order they come. `ignoreId` is the shift
 * being changed, which can't clash with itself.
 */
export function clashesFor(
  items: ScheduleItem[],
  shift: { days: string[]; start: string; end: string },
  ignoreId?: string,
): ShiftClash[] {
  const PREFIX = "\u0000new-";
  const others = items.filter((item) => item.id !== ignoreId);
  const added: ScheduleItem[] = shift.days.map((day, n) => ({
    kind: "shift",
    id: `${PREFIX}${n}`,
    parentId: "",
    day,
    time: shift.start,
    until: shift.end,
    title: "",
    detail: "",
    done: false,
    open: false,
  }));
  const map = shiftClashes([...others, ...added]);
  return added.flatMap((item) => (map.get(item.id) ?? []).filter((clash) => !clash.with.id.startsWith(PREFIX)));
}

/**
 * Whether this is the only shift left of a weekly repeat with no end date. Removing it, or
 * moving it to another role, ends the repeat: no week is left for the repeat to go on from.
 */
export function endsOpenRepeat(shifts: NonNullable<ScheduleFeed["shifts"]>, id: string): boolean {
  const shift = shifts.find((item) => item.id === id);
  return Boolean(shift?.series_id && shift.repeat_open && shift.series_size <= 1);
}

/**
 * Whether any shift of the same weekly repeat comes after this one. A repeat with no end
 * date always has weeks to come, even when none is filled in yet, unless this is its only
 * shift left: removing that ends the repeat, so "just this one" and "the later ones" are the same.
 */
export function hasLaterInSeries(shifts: NonNullable<ScheduleFeed["shifts"]>, id: string): boolean {
  const shift = shifts.find((item) => item.id === id);
  if (!shift?.series_id) return false;
  if (shift.repeat_open) return !endsOpenRepeat(shifts, id);
  return shifts.some((item) => item.series_id === shift.series_id && item.day > shift.day);
}
