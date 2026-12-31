const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A start or end date as someone types it ("March 2019", "3/19", "2019-03")
 * turned into the stored "YYYY-MM" (or "YYYY" for a year alone). Blank stays
 * blank; anything it can't read is null, so the form can say so.
 */
export function readMonthInput(text: string): string | null {
  const value = text.trim().toLowerCase();
  if (!value) return "";
  if (/^\d{4}$/.test(value)) return value;
  const iso = /^(\d{4})-(\d{1,2})$/.exec(value);
  if (iso) return month(Number(iso[1]), Number(iso[2]));
  const numeric = /^(\d{1,2})\s*[/\-.]\s*(\d{2}|\d{4})$/.exec(value);
  if (numeric) return month(fullYear(numeric[2]!), Number(numeric[1]));
  const named = /^([a-z]+)\.?,?\s+(\d{2}|\d{4})$/.exec(value);
  if (named) {
    const at = MONTHS.indexOf(named[1]!.slice(0, 3));
    if (at < 0 || !MONTHS.some((name) => named[1]!.startsWith(name))) return null;
    return month(fullYear(named[2]!), at + 1);
  }
  return null;
}

function fullYear(text: string): number {
  if (text.length === 4) return Number(text);
  // Two digits: a career date, so this century unless it would be in the future.
  const short = Number(text);
  const thisYear = new Date().getFullYear() % 100;
  return short <= thisYear ? 2000 + short : 1900 + short;
}

function month(year: number, monthNumber: number): string | null {
  if (monthNumber < 1 || monthNumber > 12) return null;
  return `${year}-${String(monthNumber).padStart(2, "0")}`;
}

/** True when the end comes before the start, compared as far as both dates go: year, month, then day. */
export function endBeforeStart(start: string, end: string): boolean {
  if (!start || !end) return false;
  // A year alone counts as the whole year, and a month as the whole month, so only the part both share is compared.
  const length = Math.min(start.length, end.length);
  return end.slice(0, length) < start.slice(0, length);
}

/** Whether a stored date is a year, a year and month, or a full ISO date, so its order can be compared as text. */
export function isOrderableDate(text: string): boolean {
  return /^\d{4}(-\d{2}(-\d{2})?)?$/.test(text);
}
