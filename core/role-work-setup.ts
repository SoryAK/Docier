import { clock, type TimeFormat } from "./clock";
/**
 * How a role's work was set up: its schedule, named shifts, team, and growth.
 * Kept in the role's details; private unless its share switch is on.
 */

export const SCHEDULE_TYPES = ["full-time", "part-time", "contract", "temporary", "seasonal", "freelance"] as const;
export type ScheduleType = (typeof SCHEDULE_TYPES)[number];

export const SCHEDULE_TYPE_LABEL: Record<ScheduleType, string> = {
  "full-time": "Full-time",
  "part-time": "Part-time",
  contract: "Contract",
  temporary: "Temporary",
  seasonal: "Seasonal",
  freelance: "Freelance",
};

export type WorkMode = "onsite" | "hybrid" | "remote";
export const WORK_MODE_LABEL: Record<WorkMode, string> = { onsite: "On site", hybrid: "Hybrid", remote: "Remote" };

export type RoleSchedule = {
  type: ScheduleType | "";
  workMode: WorkMode;
  /** Days a week on site; only for hybrid work. */
  daysOnSite: number | null;
  hoursPerWeek: number | null;
  /** Free notes about the schedule, e.g. "Overnight, every other weekend". */
  shift: string;
};

/** A named shift. Times are "HH:MM", 24-hour; an end before the start runs overnight. */
export type RoleShift = { id: string; name: string; start: string; end: string };
export type RoleTeam = { reportsTo: string; department: string; size: number | null };
/** A promotion within the role: the new title and the month (YYYY-MM). */
export type RolePromotion = { id: string; title: string; date: string };
export type WorkSetupShare = { schedule: boolean; team: boolean; growth: boolean };

export type WorkSetup = {
  schedule: RoleSchedule;
  shifts: RoleShift[];
  team: RoleTeam;
  skills: string[];
  skillsGained: string[];
  promotions: RolePromotion[];
  growth: string;
  share: WorkSetupShare;
};

export type WorkSetupError =
  | "schedule-type-invalid"
  | "days-on-site-invalid"
  | "hours-invalid"
  | "shift-name-required"
  | "shift-time-invalid"
  | "shift-name-taken"
  | "team-size-invalid"
  | "promotion-title-required"
  | "promotion-date-invalid";

export const EMPTY_SCHEDULE: RoleSchedule = { type: "", workMode: "onsite", daysOnSite: null, hoursPerWeek: null, shift: "" };
export const EMPTY_TEAM: RoleTeam = { reportsTo: "", department: "", size: null };

const TEXT_MAX = 200;
const NOTES_MAX = 2000;
const LIST_MAX = 50;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function line(value: unknown, max = TEXT_MAX): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function wholeNumber(value: unknown, min: number, max: number): number | null | false {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number) || number < min || number > max) return false;
  return number;
}

function skills(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const skill = line(item, 60);
    if (skill && !out.some((kept) => kept.toLowerCase() === skill.toLowerCase())) out.push(skill);
  }
  return out.slice(0, LIST_MAX);
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.slice(0, LIST_MAX).map(record) : [];
}

function idOr(value: unknown, makeId: () => string): string {
  const id = line(value, 80);
  return id || makeId();
}

/**
 * Checks a job's named shifts: each has a name and a start and an end. A new or changed one must
 * not repeat another's name (case ignored) or start when it ends; ones stored as they are pass,
 * so a job saved before these rules can still be saved. New ones get ids.
 */
export function prepareShiftTypes(
  input: unknown,
  makeId: () => string,
  stored: RoleShift[] = [],
): { ok: true; value: RoleShift[] } | { ok: false; error: "shift-name-required" | "shift-time-invalid" | "shift-name-taken" } {
  const shifts: RoleShift[] = [];
  const changed: boolean[] = [];
  for (const item of list(input)) {
    const name = line(item.name, 80);
    if (!name) return { ok: false, error: "shift-name-required" };
    const start = line(item.start);
    const end = line(item.end);
    if (!TIME.test(start) || !TIME.test(end)) return { ok: false, error: "shift-time-invalid" };
    const shift = { id: idOr(item.id, makeId), name, start, end };
    const before = stored.find((other) => other.id === shift.id);
    const isChanged = !before || before.name !== name || before.start !== start || before.end !== end;
    if (isChanged && start === end) return { ok: false, error: "shift-time-invalid" };
    shifts.push(shift);
    changed.push(isChanged);
  }
  for (const [index, shift] of shifts.entries()) {
    if (!changed[index]) continue;
    const wanted = shift.name.toLowerCase();
    if (shifts.some((other, at) => at !== index && other.name.toLowerCase() === wanted)) return { ok: false, error: "shift-name-taken" };
  }
  return { ok: true, value: shifts };
}

/** Checks a whole work setup, as the form sends it. New shifts and promotions get ids. */
export function prepareWorkSetup(
  input: Partial<Record<keyof WorkSetup, unknown>>,
  makeId: () => string,
  /** The shifts already stored, so ones left as they were still pass. */
  storedShifts: RoleShift[] = [],
): { ok: true; value: WorkSetup } | { ok: false; error: WorkSetupError } {
  const scheduleIn = record(input.schedule);
  const type = line(scheduleIn.type);
  if (type && !(SCHEDULE_TYPES as readonly string[]).includes(type)) return { ok: false, error: "schedule-type-invalid" };
  const workMode: WorkMode = scheduleIn.workMode === "hybrid" || scheduleIn.workMode === "remote" ? scheduleIn.workMode : "onsite";
  const daysOnSite = wholeNumber(scheduleIn.daysOnSite, 1, 7);
  if (daysOnSite === false) return { ok: false, error: "days-on-site-invalid" };
  const hoursRaw = scheduleIn.hoursPerWeek;
  let hoursPerWeek: number | null = null;
  if (hoursRaw !== undefined && hoursRaw !== null && hoursRaw !== "") {
    const hours = typeof hoursRaw === "string" ? Number(hoursRaw) : hoursRaw;
    if (typeof hours !== "number" || !Number.isFinite(hours) || hours <= 0 || hours > 168) return { ok: false, error: "hours-invalid" };
    hoursPerWeek = Math.round(hours * 10) / 10;
  }
  const schedule: RoleSchedule = {
    type: type as RoleSchedule["type"],
    workMode,
    daysOnSite: workMode === "hybrid" ? daysOnSite : null,
    hoursPerWeek,
    shift: line(scheduleIn.shift, NOTES_MAX),
  };

  const preparedShifts = prepareShiftTypes(input.shifts, makeId, storedShifts);
  if (!preparedShifts.ok) return preparedShifts;
  const shifts = preparedShifts.value;

  const teamIn = record(input.team);
  const size = wholeNumber(teamIn.size, 1, 100000);
  if (size === false) return { ok: false, error: "team-size-invalid" };
  const team: RoleTeam = { reportsTo: line(teamIn.reportsTo), department: line(teamIn.department), size };

  const promotions: RolePromotion[] = [];
  for (const item of list(input.promotions)) {
    const title = line(item.title, 120);
    if (!title) return { ok: false, error: "promotion-title-required" };
    const date = line(item.date);
    if (!MONTH.test(date)) return { ok: false, error: "promotion-date-invalid" };
    promotions.push({ id: idOr(item.id, makeId), title, date });
  }
  promotions.sort((a, b) => a.date.localeCompare(b.date));

  const shareIn = record(input.share);
  return {
    ok: true,
    value: {
      schedule,
      shifts,
      team,
      skills: skills(input.skills),
      skillsGained: skills(input.skillsGained),
      promotions,
      growth: typeof input.growth === "string" ? input.growth.trim().slice(0, NOTES_MAX) : "",
      share: { schedule: shareIn.schedule === true, team: shareIn.team === true, growth: shareIn.growth === true },
    },
  };
}

/** "11 PM – 7 AM (overnight)", or "23:00 – 07:00 (overnight)". */
export function shiftLabel(shift: { start: string; end: string }, format: TimeFormat): string {
  const overnight = shift.end <= shift.start;
  return `${clock(shift.start, format)} – ${clock(shift.end, format)}${overnight ? " (overnight)" : ""}`;
}

/** "On site", "Remote", or "Hybrid, 3 days on site". */
export function workModeText(schedule: Pick<RoleSchedule, "workMode" | "daysOnSite">): string {
  return schedule.workMode === "hybrid" && schedule.daysOnSite
    ? `Hybrid, ${schedule.daysOnSite} day${schedule.daysOnSite === 1 ? "" : "s"} on site`
    : WORK_MODE_LABEL[schedule.workMode];
}

/** One line for the closed section, or "" when nothing is set. */
export function workSetupSummary(setup: { schedule: RoleSchedule; team: RoleTeam }): string {
  const { schedule, team } = setup;
  const parts: string[] = [];
  if (schedule.type) parts.push(SCHEDULE_TYPE_LABEL[schedule.type]);
  const mode = workModeText(schedule);
  const rest: string[] = [];
  if (schedule.hoursPerWeek) rest.push(`${schedule.hoursPerWeek} h/week`);
  if (team.reportsTo) rest.push(`Reports to ${team.reportsTo}`);
  else if (team.department || team.size) {
    rest.push([team.department, team.size ? `team of ${team.size}` : ""].filter(Boolean).join(", "));
  }
  // On site is the default, so it only shows next to something else.
  if (schedule.workMode !== "onsite" || parts.length || rest.length) parts.push(mode);
  return [...parts, ...rest].join(" · ");
}

/** The Setup groups that belong to a job: a school has none of them unless it holds some. */
export const JOB_SETUP_GROUPS = ["schedule", "shifts", "team", "growth", "uniform"] as const;
export type JobSetupGroup = (typeof JOB_SETUP_GROUPS)[number];

type SetupHoldings = {
  schedule: RoleSchedule;
  shifts: readonly unknown[];
  team: RoleTeam;
  promotions: readonly unknown[];
  growth: string;
  uniformItems: readonly unknown[];
  uniform: string;
  share: { schedule: boolean; team: boolean; uniform: boolean };
};

/** Whether a role holds anything in a job-only Setup group, or would publish it. */
export function holdsSetupGroup(group: JobSetupGroup, details: SetupHoldings): boolean {
  const { schedule, team, share } = details;
  switch (group) {
    case "schedule":
      return Boolean(schedule.type || schedule.hoursPerWeek || schedule.workMode !== "onsite" || schedule.shift) || share.schedule;
    case "shifts":
      return details.shifts.length > 0;
    case "team":
      return Boolean(team.reportsTo || team.department || team.size) || share.team;
    // Growth's share flag also covers a school's skills gained, and its toggle sits with the skills, so the flag alone doesn't bring this group back.
    case "growth":
      return details.promotions.length > 0 || details.growth !== "";
    case "uniform":
      return details.uniformItems.length > 0 || details.uniform !== "" || share.uniform;
  }
}

/**
 * The job-only Setup groups a role shows. A job shows them all; a school shows
 * only those it holds or publishes, so nothing kept or shown on its page is out of reach.
 */
export function setupGroupsShown(kind: "job" | "school" | "internship", details: SetupHoldings): JobSetupGroup[] {
  if (kind !== "school") return [...JOB_SETUP_GROUPS];
  return JOB_SETUP_GROUPS.filter((group) => holdsSetupGroup(group, details));
}
