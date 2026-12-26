import { roleHistory, type RoleHistoryItem, type RoleHistoryKind } from "./role-history";
import type { EditFieldChange } from "./role-edits";
import type { TimeFormat } from "./clock";
import type { ScheduleFeed } from "./home-schedule";
import { roleNextShift } from "./shift-week";
import type { WorkMapRole } from "./work-map";

/**
 * Everything recorded across the jobs, newest first: what's live now, then each
 * change, note, milestone, event and achievement under the day it happened.
 * Shown as Activity on Career History and on Home.
 */

/** What the Filter's Show list picks. An event counts as a milestone. */
export type ActivityKindFilter = "shift" | "edit" | "note" | "milestone" | "achievement";
export type ActivityOrder = "newest" | "oldest";
export type ActivityDayName = "Now" | "Today" | "Yesterday" | "This week" | "Earlier";

export type ActivityItem = {
  id: string;
  roleId: string;
  organization: string;
  kind: RoleHistoryKind | "now" | "shift";
  /** The Now group's own words: "Now", or "Next shift" / "On shift". */
  label?: string;
  text: string;
  /** "Mar 2025" under Earlier; "" elsewhere, where the heading says the day. */
  stamp: string;
  /** When it happened, as saved: an ISO time, or a date (YYYY, YYYY-MM or YYYY-MM-DD); "" when unknown. */
  at: string;
  /** How long ago, as a row shows it: "now", "5 min", "3 h", "yesterday", "4 d", or "Mar 2025". */
  when: string;
  /** A change's fields, as they were and are now. */
  changes?: EditFieldChange[];
};

export type ActivityDay = { day: ActivityDayName; items: ActivityItem[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_ORDER: ActivityDayName[] = ["Now", "Today", "Yesterday", "This week", "Earlier"];
// The job's own page tells when it started and ended, and who you worked with.
const LEFT_OUT = new Set<RoleHistoryKind>(["start", "end", "person"]);

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** When a record happened, as a sortable key and its local day (or "" without a day). */
function when(item: RoleHistoryItem): { key: string; day: string } {
  if (item.edit) {
    const made = new Date(item.edit.at);
    return Number.isNaN(made.getTime()) ? { key: item.edit.at, day: "" } : { key: made.toISOString(), day: localDay(made) };
  }
  const day = /^\d{4}-\d{2}-\d{2}/.test(item.date) ? item.date.slice(0, 10) : "";
  return { key: item.date, day };
}

function dayName(day: string, now: Date): ActivityDayName {
  if (!day) return "Earlier";
  const today = localDay(now);
  if (day > today) return "Earlier";
  if (day === today) return "Today";
  const back = (n: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  if (day === back(1)) return "Yesterday";
  return day >= back(6) ? "This week" : "Earlier";
}

function stampOf(date: string): string {
  const match = /^(\d{4})(?:-(\d{2}))?/.exec(date);
  if (!match) return "";
  const month = match[2] ? MONTHS[Number(match[2]) - 1] : undefined;
  return month ? `${month} ${match[1]}` : match[1]!;
}

/** The Show list's kind for an entry; null for what's live now, which no kind picks. */
export function activityKindOf(item: Pick<ActivityItem, "kind">): ActivityKindFilter | null {
  switch (item.kind) {
    case "shift":
    case "edit":
    case "note":
    case "milestone":
    case "achievement":
      return item.kind;
    case "event":
      return "milestone";
    default:
      return null;
  }
}

/** A saved time or date as a moment; a date alone is its local midnight. */
function timeOf(at: string): number | null {
  if (/T/.test(at)) {
    const time = Date.parse(at);
    return Number.isNaN(time) ? null : time;
  }
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(at.trim());
  if (!match) return null;
  return new Date(Number(match[1]), match[2] ? Number(match[2]) - 1 : 0, match[3] ? Number(match[3]) : 1).getTime();
}

/** How long ago an entry happened, as a row shows it. */
export function activityWhen(at: string, now: Date): string {
  if (!at) return "";
  const time = timeOf(at);
  if (time === null) return "";
  const hasTime = /T/.test(at);
  const hasDay = hasTime || /^\d{4}-\d{2}-\d{2}/.test(at);
  if (!hasDay) return stampOf(at);
  const day = hasTime ? localDay(new Date(time)) : at.slice(0, 10);
  const today = localDay(now);
  if (day > today) return stampOf(day);
  if (day === today) {
    if (!hasTime) return "today";
    const minutes = Math.floor((now.getTime() - time) / 60000);
    if (minutes < 1) return "now";
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h`;
  }
  const back = (n: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  if (day === back(1)) return "yesterday";
  for (let n = 2; n <= 6; n++) if (day === back(n)) return `${n} d`;
  return stampOf(day);
}

/**
 * Whether an entry was saved after the last visit. Only a change knows when it
 * was saved; a note or milestone carries the date it is about, and saving one
 * records a change of its own. Nothing is new on a first visit.
 */
export function isNewActivity(item: Pick<ActivityItem, "kind" | "at">, lastVisit: string | null): boolean {
  if (lastVisit === null || item.kind !== "edit") return false;
  const time = timeOf(item.at);
  const seen = timeOf(lastVisit);
  return time !== null && seen !== null && time > seen;
}

export function careerActivity(
  roles: WorkMapRole[],
  options: {
    /** The kinds to show; none picks everything, with what's live now. */
    kinds?: ActivityKindFilter[];
    order?: ActivityOrder;
    query?: string;
    roleId?: string | null;
    now?: Date;
    /** The shifts, as /api/shifts gives them; a current job's next one shows under Now. */
    shifts?: NonNullable<ScheduleFeed["shifts"]>;
    /** How the shift's times read. */
    timeFormat?: TimeFormat;
  } = {},
): ActivityDay[] {
  const kinds = options.kinds ?? [];
  const picks = (kind: ActivityKindFilter | null) => kinds.length === 0 || (kind !== null && kinds.includes(kind));
  const now = options.now ?? new Date();
  const needle = (options.query ?? "").trim().toLowerCase();
  const shownRoles = options.roleId ? roles.filter((role) => role.id === options.roleId) : roles;
  const matches = (organization: string, text: string) => !needle || `${organization} ${text}`.toLowerCase().includes(needle);
  const name = (role: WorkMapRole) => role.organization.trim() || role.title.trim() || "Untitled";

  const groups = new Map<ActivityDayName, Array<ActivityItem & { key: string }>>();
  const add = (day: ActivityDayName, item: ActivityItem & { key: string }) => {
    const list = groups.get(day) ?? [];
    list.push(item);
    groups.set(day, list);
  };

  for (const role of shownRoles) {
    const organization = name(role);
    if (role.isCurrent) {
      const summary = (role.details as Partial<WorkMapRole["details"]> | undefined)?.summary?.trim() ?? "";
      const text = summary || role.title.trim() || organization;
      if (kinds.length === 0 && matches(organization, text)) {
        add("Now", { id: `${role.id}:now`, roleId: role.id, organization, kind: "now", label: "Now", text, stamp: "", at: "", when: "", key: role.startDate });
      }
      const shift = roleNextShift(options.shifts ?? [], role.id, now, options.timeFormat);
      if (shift && picks("shift") && matches(organization, shift.text)) {
        add("Now", { id: `${role.id}:shift`, roleId: role.id, organization, kind: "shift", label: shift.label, text: shift.text, stamp: "", at: "", when: "", key: role.startDate });
      }
    }
    // Picking Changes asks for every edit, even one that only touched a note or
    // milestone; otherwise edits to entries already listed are left out.
    const everyEdit = kinds.includes("edit");
    const items = [
      ...roleHistory(role, { now }).flatMap((year) => year.items).filter((item) => !(everyEdit && item.kind === "edit")),
      ...(everyEdit ? roleHistory(role, { now, filter: "edit" }).flatMap((year) => year.items) : []),
    ];
    for (const item of items) {
      if (LEFT_OUT.has(item.kind)) continue;
      if (!picks(activityKindOf(item))) continue;
      if (!matches(organization, item.text)) continue;
      const time = when(item);
      const day = dayName(time.day, now);
      add(day, {
        id: item.id,
        roleId: role.id,
        organization,
        kind: item.kind,
        text: item.text,
        stamp: day === "Earlier" ? stampOf(item.edit ? item.edit.at : item.date) : "",
        at: item.edit ? item.edit.at : item.date,
        when: activityWhen(item.edit ? item.edit.at : item.date, now),
        ...(item.edit?.changes?.length ? { changes: item.edit.changes } : {}),
        key: time.key,
      });
    }
  }

  const oldest = options.order === "oldest";
  const days = DAY_ORDER.filter((day) => groups.has(day)).map((day) => {
    const items = groups
      .get(day)!
      .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? 1 : -1))
      .map(({ key: _key, ...item }) => item);
    return { day, items: oldest ? items.reverse() : items };
  });
  return oldest ? days.reverse() : days;
}
