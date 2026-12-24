import { roleHistory, type RoleHistoryItem, type RoleHistoryKind } from "./role-history";
import type { TimeFormat } from "./clock";
import type { ScheduleFeed } from "./home-schedule";
import { roleNextShift } from "./shift-week";
import type { WorkMapRole } from "./work-map";

/**
 * Everything recorded across the jobs, newest first: what's live now, then each
 * change, note, milestone, event and achievement under the day it happened.
 * Shown as Activity on Career History and on Home.
 */

export type ActivityLens = "recent" | "change" | "note" | "milestone";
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

export function careerActivity(
  roles: WorkMapRole[],
  options: {
    lens?: ActivityLens;
    query?: string;
    roleId?: string | null;
    now?: Date;
    /** The shifts, as /api/shifts gives them; a current job's next one shows under Now. */
    shifts?: NonNullable<ScheduleFeed["shifts"]>;
    /** How the shift's times read. */
    timeFormat?: TimeFormat;
  } = {},
): ActivityDay[] {
  const lens = options.lens ?? "recent";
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
    if (lens === "recent" && role.isCurrent) {
      const summary = (role.details as Partial<WorkMapRole["details"]> | undefined)?.summary?.trim() ?? "";
      const text = summary || role.title.trim() || organization;
      if (matches(organization, text)) add("Now", { id: `${role.id}:now`, roleId: role.id, organization, kind: "now", label: "Now", text, stamp: "", key: role.startDate });
      const shift = roleNextShift(options.shifts ?? [], role.id, now, options.timeFormat);
      if (shift && matches(organization, shift.text)) {
        add("Now", { id: `${role.id}:shift`, roleId: role.id, organization, kind: "shift", label: shift.label, text: shift.text, stamp: "", key: role.startDate });
      }
    }
    // Changes asks for every edit; the others leave out edits to entries they already list.
    for (const year of roleHistory(role, { now, ...(lens === "change" ? { filter: "edit" as const } : {}) })) {
      for (const item of year.items) {
        if (LEFT_OUT.has(item.kind)) continue;
        if (lens === "change" ? item.kind !== "edit" : lens === "note" ? item.kind !== "note" : lens === "milestone" ? item.kind !== "milestone" : false) continue;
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
          key: time.key,
        });
      }
    }
  }

  return DAY_ORDER.filter((day) => groups.has(day)).map((day) => ({
    day,
    items: groups
      .get(day)!
      .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? 1 : -1))
      .map(({ key: _key, ...item }) => item),
  }));
}
