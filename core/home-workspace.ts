import { presentCareerHistoryStats } from "./career-history";
import { careerGroupKey, careerGroupsInUse } from "./career-groups";
import { careerMonth } from "./career-timeline";
import type { WorkMapRole } from "./work-map";

export type TimelineRange = "5y" | "10y" | "all";

export type TimelineBar = { roleId: string; start: number; end: number; current: boolean; school: boolean };

export type TimelineLane = {
  key: string;
  label: string;
  kind: "group" | "work" | "school";
  color: string;
  rows: TimelineBar[][];
};

const GROUP_COLORS = ["#0d345e", "#ead8b4", "#8fa98a", "#64748b", "#7c5a7a"];
const WORK_COLOR = "#2d5e91";
const SCHOOL_COLOR = "#a78b71";

/** The place test: a role has a location the map can draw. */
export function roleHasMapPlace(role: Pick<WorkMapRole, "locations">): boolean {
  return role.locations.some(
    (location) => Number.isFinite(location.latitude) && Number.isFinite(location.longitude),
  );
}

/** The header's facts: how many jobs and schools, the tenure, and how many roles are on the map. */
export function workspaceFacts(
  roles: WorkMapRole[],
  now = new Date(),
): { jobs: number; schools: number; tenure: string; places: number } {
  return {
    jobs: roles.filter((role) => role.kind === "job").length,
    schools: roles.filter((role) => role.kind === "school").length,
    tenure: presentCareerHistoryStats(roles, now).tenure,
    places: roles.filter(roleHasMapPlace).length,
  };
}

/** The role you are in now: the latest-started current one, or else the last one ended. */
export function nowLine(
  roles: WorkMapRole[],
): { role: WorkMapRole; current: boolean; moreCurrent: number } | null {
  const current = roles
    .filter((role) => role.isCurrent)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  if (current.length) return { role: current[0]!, current: true, moreCurrent: current.length - 1 };
  const ended = [...roles].sort((a, b) =>
    (b.endDate || b.startDate).localeCompare(a.endDate || a.startDate),
  );
  return ended[0] ? { role: ended[0], current: false, moreCurrent: 0 } : null;
}

/** The role the detail panel opens on. */
export function defaultInspectorRoleId(roles: WorkMapRole[]): string | null {
  return nowLine(roles)?.role.id ?? null;
}

function monthIndex(value: string): number | null {
  const month = careerMonth(value);
  if (!month) return null;
  const [year, month1] = month.split("-").map(Number);
  return year! * 12 + (month1! - 1);
}

/**
 * The timeline lane a role sits in: its group, else Work or School.
 * Groups have their own keys, so a group named "Work" or "School" is never the built-in lane.
 */
export function laneKeyOf(role: Pick<WorkMapRole, "careerGroup" | "kind">): string {
  const group = careerGroupKey(role.careerGroup);
  if (group) return `group:${group}`;
  return role.kind === "school" ? "school" : "work";
}

/** The name of a role's lane: its group as spelled on the group's latest role, else Work or School. Undated roles too. */
export function laneLabelOf(roles: WorkMapRole[], role: Pick<WorkMapRole, "careerGroup" | "kind">): string {
  const group = careerGroupKey(role.careerGroup);
  if (!group) return role.kind === "school" ? "School" : "Work";
  const dated = roles.filter((other) => monthIndex(other.startDate) !== null);
  const spelling =
    careerGroupsInUse(dated).find((item) => careerGroupKey(item) === group) ??
    careerGroupsInUse(roles).find((item) => careerGroupKey(item) === group);
  return spelling ?? role.careerGroup.trim().replace(/\s+/g, " ");
}

/** One lane per career group, then Work, then School, with each role as a bar packed into rows. */
export function workspaceTimeline(
  roles: WorkMapRole[],
  options: { now: Date; range: TimelineRange; hidden?: string[] },
): {
  lanes: TimelineLane[];
  allLanes: Array<{ key: string; label: string; color: string }>;
  first: number;
  last: number;
  undated: string[];
} {
  const nowMonth = options.now.getFullYear() * 12 + options.now.getMonth();
  const undated: string[] = [];
  const dated: Array<{ key: string; role: WorkMapRole; bar: TimelineBar }> = [];
  for (const role of roles) {
    const start = monthIndex(role.startDate);
    if (start === null) {
      undated.push(role.id);
      continue;
    }
    const end = role.isCurrent ? nowMonth : (monthIndex(role.endDate) ?? start);
    dated.push({
      key: laneKeyOf(role),
      role,
      bar: {
        roleId: role.id,
        start,
        end: Math.max(end, start),
        current: role.isCurrent,
        school: role.kind === "school",
      },
    });
  }

  const spellings = new Map(
    careerGroupsInUse(dated.map((item) => item.role)).map((spelling) => [laneKeyOf({ careerGroup: spelling, kind: "job" }), spelling]),
  );
  const groupKeys = [...new Set(dated.map((item) => item.key))].filter((key) => spellings.has(key));
  const lastEnd = (key: string) => Math.max(...dated.filter((item) => item.key === key).map((item) => item.bar.end));
  groupKeys.sort(
    (a, b) => lastEnd(b) - lastEnd(a) || spellings.get(a)!.localeCompare(spellings.get(b)!),
  );

  const meta: Array<{ key: string; label: string; kind: TimelineLane["kind"]; color: string }> = groupKeys.map(
    (key, index) => ({
      key,
      label: spellings.get(key)!,
      kind: "group",
      color: GROUP_COLORS[index % GROUP_COLORS.length]!,
    }),
  );
  if (dated.some((item) => item.key === "work")) meta.push({ key: "work", label: "Work", kind: "work", color: WORK_COLOR });
  if (dated.some((item) => item.key === "school")) meta.push({ key: "school", label: "School", kind: "school", color: SCHOOL_COLOR });

  const earliest = dated.length ? Math.min(...dated.map((item) => item.bar.start)) : nowMonth;
  const first =
    options.range === "5y"
      ? nowMonth - 59
      : options.range === "10y"
        ? nowMonth - 119
        : // Starts no later than this year, so the Now line stays on the chart.
          Math.floor(Math.min(earliest, nowMonth) / 12) * 12;
  const last = Math.max(nowMonth, ...dated.map((item) => item.bar.end)) + 1;

  const hidden = new Set(options.hidden ?? []);
  const lanes: TimelineLane[] = [];
  for (const lane of meta) {
    if (hidden.has(lane.key)) continue;
    const bars = dated
      .filter((item) => item.key === lane.key && item.bar.end >= first)
      .map((item) => ({ ...item.bar, start: Math.max(item.bar.start, first) }))
      .sort((a, b) => a.start - b.start);
    if (!bars.length) continue;
    const rows: TimelineBar[][] = [];
    for (const bar of bars) {
      const row = rows.find((candidate) => candidate[candidate.length - 1]!.end < bar.start);
      if (row) row.push(bar);
      else rows.push([bar]);
    }
    lanes.push({ ...lane, rows });
  }

  return {
    lanes,
    allLanes: meta.map(({ key, label, color }) => ({ key, label, color })),
    first,
    last,
    undated,
  };
}
