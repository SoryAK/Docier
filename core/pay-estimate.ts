/**
 * A job's hours and estimated pay for one pay period. Hours come from the job's shifts; each shift
 * is paid at the rate in force on its day, from the raises, cuts and adjustments the job logs.
 * The estimate is base pay before anything is taken out, and says so.
 */
import { periodsPerYear, type PayPeriod, type PaySchedule } from "./pay-schedule";
import { RATE_KINDS, formatMoney, formatPay, type PayEvent, type RolePay } from "./role-pay";

/** What the estimate needs of a job. */
export type PayJob = {
  id: string;
  title: string;
  organization: string;
  current: boolean;
  /** `YYYY-MM-DD` or, for older records, `YYYY-MM`. */
  startDate: string;
  endDate: string;
  pay: RolePay;
  payHistory: PayEvent[];
};

export type PayShift = { role_id: string; day: string; start: string; end: string };

export type PayEstimate = {
  minutes: number;
  /** The rates used, lowest first. */
  rates: number[];
  amount: number | null;
  /** Minutes on days with no rate on record. */
  unknownMinutes: number;
  basis: "hourly" | "salary" | "contract" | "no-rate" | "rate-unknown";
};

function clockMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

/** A shift's clock length. One that ends at or before its start runs past midnight. */
export function shiftMinutes(start: string, end: string): number {
  const length = clockMinutes(end) - clockMinutes(start);
  return length > 0 ? length : length + 24 * 60;
}

function inPeriod(shift: PayShift, jobId: string, period: PayPeriod): boolean {
  return shift.role_id === jobId && shift.day >= period.start && shift.day <= period.end;
}

/** Minutes a job's shifts add up to in a period. A shift counts in the period its start day falls in. */
export function periodMinutes(shifts: PayShift[], jobId: string, period: PayPeriod): number {
  return shifts.filter((shift) => inPeriod(shift, jobId, period)).reduce((sum, shift) => sum + shiftMinutes(shift.start, shift.end), 0);
}

/** A month-only date counts from its first day. */
function fromDay(date: string): string {
  return date.length === 7 ? `${date}-01` : date;
}

/** The last day of a month-only date, or the day itself. */
function throughDay(date: string): string {
  if (date.length !== 7) return date;
  const [y, m] = date.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * The rate on a day: the latest raise, cut or adjustment on or before it, or the stored rate when
 * none is logged at all. "unknown" when changes are logged but none that early.
 */
export function rateOn(pay: RolePay, history: PayEvent[], day: string): number | null | "unknown" {
  const changes = history.filter((event) => RATE_KINDS.includes(event.kind) && event.amount != null);
  if (changes.length === 0) return pay.amount;
  let found: PayEvent | null = null;
  for (const event of changes) {
    if (fromDay(event.date) <= day && (!found || fromDay(event.date) >= fromDay(found.date))) found = event;
  }
  return found ? found.amount : "unknown";
}

const cents = (value: number) => Math.round(value * 100) / 100;

export function estimatePeriod(job: PayJob, schedule: PaySchedule, period: PayPeriod, shifts: PayShift[]): PayEstimate {
  const minutes = periodMinutes(shifts, job.id, period);
  const none = (basis: PayEstimate["basis"], unknownMinutes = 0): PayEstimate => ({ minutes, rates: [], amount: null, unknownMinutes, basis });
  if (job.pay.payType === "contract") return none("contract");

  if (job.pay.period === "annual") {
    const rate = rateOn(job.pay, job.payHistory, period.end);
    if (rate === "unknown") return none("rate-unknown");
    if (rate == null) return none("no-rate");
    return { minutes, rates: [rate], amount: cents(rate / periodsPerYear(schedule)), unknownMinutes: 0, basis: "salary" };
  }

  if (rateOn(job.pay, job.payHistory, period.end) == null) return none("no-rate");
  let amount = 0;
  let unknownMinutes = 0;
  const rates = new Set<number>();
  for (const shift of shifts) {
    if (!inPeriod(shift, job.id, period)) continue;
    const length = shiftMinutes(shift.start, shift.end);
    const rate = rateOn(job.pay, job.payHistory, shift.day);
    if (typeof rate !== "number") {
      unknownMinutes += length;
      continue;
    }
    rates.add(rate);
    amount += (length / 60) * rate;
  }
  if (minutes > 0 && unknownMinutes === minutes) return none("rate-unknown", unknownMinutes);
  if (minutes === 0) {
    const rate = rateOn(job.pay, job.payHistory, period.end);
    if (typeof rate === "number") rates.add(rate);
  }
  return { minutes, rates: [...rates].sort((a, b) => a - b), amount: cents(amount), unknownMinutes, basis: "hourly" };
}

/** Whether a job is paid for a period: the period overlaps the days it was held. */
export function jobPaidIn(job: PayJob, period: PayPeriod): boolean {
  if (job.startDate && period.end < fromDay(job.startDate)) return false;
  if (!job.current && job.endDate && period.start > throughDay(job.endDate)) return false;
  return true;
}

/** "36 h" or "7.5 h". */
export function hoursText(minutes: number): string {
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} h`;
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function rateText(rates: number[], currency: string, period: RolePay["period"]): string {
  if (rates.length === 1) return formatPay(rates[0]!, currency, period);
  const low = formatMoney(rates[0]!, currency);
  return `${low}–${formatPay(rates[rates.length - 1]!, currency, period)}`;
}

const BEFORE = "estimate, before deductions";

/** The estimate as a line: "36 h · about $882.00 at $24.50/hr, estimate, before deductions". */
export function estimateText(estimate: PayEstimate, currency: string): string {
  const hours = hoursText(estimate.minutes);
  switch (estimate.basis) {
    case "contract":
      return `${hours} · contract, no estimate`;
    case "no-rate":
      return `${hours} · no rate`;
    case "rate-unknown":
      return `${hours} · No rate on record for this period`;
    case "salary": {
      const line = `about ${money(estimate.amount ?? 0, currency)} of ${rateText(estimate.rates, currency, "annual")}, ${BEFORE}`;
      return estimate.minutes > 0 ? `${hours} · ${line}` : line;
    }
    case "hourly": {
      const known = estimate.minutes - estimate.unknownMinutes;
      const rates = estimate.rates.length ? ` at ${rateText(estimate.rates, currency, "hourly")}` : "";
      const part = estimate.unknownMinutes > 0 ? ` for ${hoursText(known)}` : "";
      const line = `${hours} · about ${money(estimate.amount ?? 0, currency)}${rates}${part}, ${BEFORE}`;
      return estimate.unknownMinutes > 0 ? `${line} · ${hoursText(estimate.unknownMinutes)} with no rate on record` : line;
    }
  }
}
