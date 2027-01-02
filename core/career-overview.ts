import { presentCareerHistoryStats } from "./career-history";
import { careerGroupKey } from "./career-groups";
import { laneLabelOf } from "./home-workspace";
import type { WorkMapRole } from "./work-map";

/** What Career History's overview line counts. Every number reads data a role already has. */
export function careerOverview(
  roles: WorkMapRole[],
  now = new Date(),
): { tenure: string; jobs: number; internships: number; schools: number; organizations: number; cities: number } {
  const stats = presentCareerHistoryStats(roles, now);
  return {
    tenure: stats.tenure,
    jobs: roles.filter((role) => role.kind === "job").length,
    internships: roles.filter((role) => role.kind === "internship").length,
    schools: roles.filter((role) => role.kind === "school").length,
    organizations: new Set(roles.map((role) => organizationKey(role.organization)).filter(Boolean)).size,
    cities: stats.cities,
  };
}

/** One entry per group, in the order its first role started, then the roles with no group. */
export function overviewGroups(roles: WorkMapRole[]): Array<{ key: string; label: string; roleIds: string[] }> {
  const groups = new Map<string, { key: string; label: string; roleIds: string[]; first: string }>();
  for (const role of [...roles].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const key = careerGroupKey(role.careerGroup);
    const entry = groups.get(key) ?? { key, label: key ? laneLabelOf(roles, role) : "No group", roleIds: [], first: role.startDate };
    entry.roleIds.push(role.id);
    groups.set(key, entry);
  }
  const named = [...groups.values()].filter((group) => group.key !== "");
  const none = groups.get("");
  return [...named, ...(none ? [none] : [])].map(({ key, label, roleIds }) => ({ key, label, roleIds }));
}

/** One entry per organization, spelled as first seen, with the span its roles cover. */
export function overviewOrganizations(
  roles: WorkMapRole[],
): Array<{ name: string; roleIds: string[]; start: string; end: string | null }> {
  const orgs = new Map<string, { name: string; roleIds: string[]; start: string; end: string | null; current: boolean }>();
  for (const role of roles) {
    const key = organizationKey(role.organization);
    if (!key) continue;
    const entry = orgs.get(key) ?? { name: tidy(role.organization), roleIds: [], start: role.startDate, end: "", current: false };
    entry.roleIds.push(role.id);
    if (role.startDate && (!entry.start || role.startDate < entry.start)) entry.start = role.startDate;
    if (role.isCurrent) entry.current = true;
    if (role.endDate && role.endDate > (entry.end ?? "")) entry.end = role.endDate;
    orgs.set(key, entry);
  }
  return [...orgs.values()].map(({ name, roleIds, start, end, current }) => ({ name, roleIds, start, end: current ? null : end }));
}

/** How two spellings of one organization are matched: trimmed, single-spaced, any case. */
export function organizationKey(value: string): string {
  return tidy(value).toLowerCase();
}

function tidy(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}
