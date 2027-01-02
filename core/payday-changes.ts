/**
 * Changing a payday: one payday, a run of them, or one and every one after,
 * without touching the schedule or the job's rate. Status, amount, rate and why
 * are for one job; a moved day is for the schedule, and for one payday only.
 */
import { jobPaidIn, type PayJob } from "./pay-jobs";
import { addDays, periodsBetween, type PaySchedule } from "./pay-schedule";
import { isDayDate } from "./role-pay";

export const PAYDAY_OUTCOMES = ["paid", "not-paid", "paid-late", "different-amount", "different-rate", "moved"] as const;
export type PaydayOutcome = (typeof PAYDAY_OUTCOMES)[number];

/** The answers to "What happened?", short for the chips and in full as their hint. */
export const PAYDAY_OUTCOME_LABEL: Record<PaydayOutcome, { short: string; full: string; hint: string }> = {
  paid: { short: "Paid as expected", full: "Paid as expected", hint: "It came on the day." },
  "not-paid": { short: "Not paid", full: "Not paid", hint: "Nothing came for this payday." },
  "paid-late": { short: "Paid late", full: "Paid late", hint: "It came, on a later day." },
  "different-amount": { short: "Different amount", full: "Paid a different amount", hint: "More or less than usual." },
  "different-rate": { short: "Different rate", full: "A different rate for these paydays", hint: "Not a raise. The usual rate comes back after." },
  moved: { short: "Moved", full: "Moved to another day", hint: "A holiday, say. Moves it for every job this schedule pays." },
};

export type PaydayChange = {
  id: string;
  scheduleId: string;
  /** null only for "moved", which is the schedule's. */
  jobId: string | null;
  /** Paydays as the schedule makes them. `through` null is every one after; equal to `from` is just this one. */
  from: string;
  through: string | null;
  outcome: PaydayOutcome;
  /** Paid late: the day it came. Moved: the new payday. */
  paidOn: string | null;
  /** Paid late (if known), or a different amount. */
  amount: number | null;
  /** A different rate, per hour. */
  rate: number | null;
  note: string;
  createdAt: string;
};

export type PaydayChangeError =
  | "schedule-required"
  | "job-required"
  | "outcome-invalid"
  | "from-invalid"
  | "through-invalid"
  | "paid-on-required"
  | "paid-on-invalid"
  | "paid-on-after-payday"
  | "amount-required"
  | "amount-invalid"
  | "rate-required"
  | "rate-invalid"
  | "moved-one-payday"
  | "moved-no-job"
  | "moved-same-day"
  | "note-too-long"
  | "payday-not-found";

export const PAYDAY_NOTE_MAX = 500;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A positive number to the cent, from a number or the text in a field; null when empty; NaN when it isn't one, or rounds to nothing. */
function money(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(String(value).replace(/[$,\s]/g, ""));
  const cents = Math.round(number * 100) / 100;
  return Number.isFinite(cents) && cents > 0 ? cents : Number.NaN;
}

/** Checks a change and keeps only the fields its answer uses. `saved` keeps an edited change's id and when it was made. */
export function preparePaydayChange(
  input: unknown,
  makeId: () => string,
  now: string,
  saved?: Pick<PaydayChange, "id" | "createdAt">,
): { ok: true; value: PaydayChange } | { ok: false; error: PaydayChangeError } {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const scheduleId = text(raw.scheduleId);
  if (!scheduleId) return { ok: false, error: "schedule-required" };
  const outcome = raw.outcome as PaydayOutcome;
  if (!PAYDAY_OUTCOMES.includes(outcome)) return { ok: false, error: "outcome-invalid" };
  const from = text(raw.from);
  if (!isDayDate(from)) return { ok: false, error: "from-invalid" };
  const through = raw.through === null ? null : text(raw.through) || from;
  if (through !== null && (!isDayDate(through) || through < from)) return { ok: false, error: "through-invalid" };
  const jobId = text(raw.jobId) || null;
  const note = text(raw.note);
  if (note.length > PAYDAY_NOTE_MAX) return { ok: false, error: "note-too-long" };

  let paidOn: string | null = null;
  let amount: number | null = null;
  let rate: number | null = null;
  if (outcome === "moved") {
    if (jobId) return { ok: false, error: "moved-no-job" };
    if (through !== from) return { ok: false, error: "moved-one-payday" };
  } else if (!jobId) return { ok: false, error: "job-required" };

  if (outcome === "paid-late" || outcome === "moved") {
    paidOn = text(raw.paidOn);
    if (!paidOn) return { ok: false, error: "paid-on-required" };
    if (!isDayDate(paidOn)) return { ok: false, error: "paid-on-invalid" };
    if (outcome === "paid-late" && paidOn <= from) return { ok: false, error: "paid-on-after-payday" };
    if (outcome === "moved" && paidOn === from) return { ok: false, error: "moved-same-day" };
  }
  if (outcome === "paid-late" || outcome === "different-amount") {
    amount = money(raw.amount);
    if (amount !== null && Number.isNaN(amount)) return { ok: false, error: "amount-invalid" };
    if (outcome === "different-amount" && amount === null) return { ok: false, error: "amount-required" };
  }
  if (outcome === "different-rate") {
    rate = money(raw.rate);
    if (rate === null) return { ok: false, error: "rate-required" };
    if (Number.isNaN(rate)) return { ok: false, error: "rate-invalid" };
  }

  return {
    ok: true,
    value: {
      id: saved?.id ?? makeId(),
      scheduleId,
      jobId: outcome === "moved" ? null : jobId,
      from,
      through,
      outcome,
      paidOn,
      amount,
      rate,
      note,
      createdAt: saved?.createdAt ?? now,
    },
  };
}

/**
 * Whether a change still covers a payday the schedule makes. `job` is the change's job when it is
 * on this schedule: then the payday must also pay it. A run counts while any payday inside it does.
 */
export function coversPayday(change: Pick<PaydayChange, "from" | "through">, schedule: PaySchedule, job: PayJob | null): boolean {
  const through = change.through ?? addDays(change.from, 400);
  return periodsBetween(schedule, change.from, through).some((period) => !job || jobPaidIn(job, period));
}

const covers = (change: PaydayChange, payday: string) => change.from <= payday && (change.through === null || payday <= change.through);

/** The latest made of a list, by when each was made, then by its place in the list. */
function latest(changes: PaydayChange[]): PaydayChange | null {
  let found: PaydayChange | null = null;
  for (const change of changes) if (!found || change.createdAt >= found.createdAt) found = change;
  return found;
}

const forJob = (changes: PaydayChange[], scheduleId: string, jobId: string, payday: string) =>
  changes.filter((change) => change.outcome !== "moved" && change.scheduleId === scheduleId && change.jobId === jobId && covers(change, payday));

/** The change, made last, that covers a job's payday on a schedule; a move never covers a job. */
export function changeFor(changes: PaydayChange[], scheduleId: string, jobId: string, payday: string): PaydayChange | null {
  return latest(forJob(changes, scheduleId, jobId, payday));
}

/** Every change covering a job's payday, the one in effect first, then older ones in the order made last. */
export function changesFor(changes: PaydayChange[], scheduleId: string, jobId: string, payday: string): PaydayChange[] {
  return forJob(changes, scheduleId, jobId, payday)
    .map((change, index) => ({ change, index }))
    .sort((a, b) => (a.change.createdAt === b.change.createdAt ? b.index - a.index : a.change.createdAt < b.change.createdAt ? 1 : -1))
    .map((entry) => entry.change);
}

/** The move, made last, of a schedule's payday. */
export function moveFor(changes: PaydayChange[], scheduleId: string, payday: string): PaydayChange | null {
  return latest(changes.filter((change) => change.outcome === "moved" && change.scheduleId === scheduleId && change.from === payday));
}

/** "$24.50", in the job's currency. */
export function moneyText(amount: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
/** "Dec 24". */
export function shortDay(day: string): string {
  const [, m, d] = parts(day);
  return `${MONTHS[m - 1]} ${d}`;
}
/** "Thu, Dec 24". */
export function weekdayDay(day: string): string {
  const [y, m, d] = parts(day);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${shortDay(day)}`;
}

/** A word or two for a changed payday: "Not paid", "Paid $812.50", "$26.00/hr", "Moved". */
export function paydayMark(change: PaydayChange, currency?: string): string {
  switch (change.outcome) {
    case "paid":
      return "Paid";
    case "not-paid":
      return "Not paid";
    case "paid-late":
      return "Paid late";
    case "different-amount":
      return `Paid ${moneyText(change.amount ?? 0, currency)}`;
    case "different-rate":
      return `${moneyText(change.rate ?? 0, currency)}/hr`;
    case "moved":
      return "Moved";
  }
}

/** "Just this payday", "Paydays Dec 24 through Jan 21", or "Dec 24 and every payday after". */
export function changeRangeText(change: Pick<PaydayChange, "from" | "through">): string {
  if (change.through === change.from) return "Just this payday";
  if (change.through === null) return `${shortDay(change.from)} and every payday after`;
  return `Paydays ${shortDay(change.from)} through ${shortDay(change.through)}`;
}

/** What a change says when opened: what happened, then which paydays when more than one. */
export function changeSummary(change: PaydayChange, scheduleName = "this schedule", currency?: string): string[] {
  const line = {
    paid: () => "Paid as expected.",
    "not-paid": () => "Not paid.",
    "paid-late": () => `Paid late, on ${weekdayDay(change.paidOn ?? change.from)}.${change.amount !== null ? ` ${moneyText(change.amount, currency)} came.` : ""}`,
    "different-amount": () => `Paid ${moneyText(change.amount ?? 0, currency)} instead of the usual.`,
    "different-rate": () => `${moneyText(change.rate ?? 0, currency)}/hr for these paydays. The usual rate comes back after.`,
    moved: () => `Moved from ${weekdayDay(change.from)} to ${weekdayDay(change.paidOn ?? change.from)}, for every job ${scheduleName} pays.`,
  }[change.outcome]();
  return change.outcome !== "moved" && change.through !== change.from ? [line, changeRangeText(change)] : [line];
}
