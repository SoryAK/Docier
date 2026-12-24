/** The most characters a role's group can have, once tidied. */
export const CAREER_GROUP_MAX = 40;

function tidy(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** A role's group as it is stored: tidied, "" for none, refused when too long. */
export function prepareCareerGroup(
  value: unknown,
): { ok: true; value: string } | { ok: false; error: "group-too-long" } {
  const group = typeof value === "string" ? tidy(value) : "";
  if (group.length > CAREER_GROUP_MAX) return { ok: false, error: "group-too-long" };
  return { ok: true, value: group };
}

/** What makes two groups the same group: case and spacing don't count. */
export function careerGroupKey(value: string): string {
  return tidy(value).toLowerCase();
}

/** Each group in use once, spelled as on its most recently started role, A to Z. */
export function careerGroupsInUse(roles: Array<{ careerGroup: string; startDate: string }>): string[] {
  const latest = new Map<string, { spelling: string; start: string }>();
  for (const role of roles) {
    const key = careerGroupKey(role.careerGroup);
    if (!key) continue;
    const seen = latest.get(key);
    if (!seen || role.startDate > seen.start) latest.set(key, { spelling: tidy(role.careerGroup), start: role.startDate });
  }
  return [...latest.values()].map((item) => item.spelling).sort((a, b) => a.localeCompare(b));
}

/** The group a merged role keeps: the kept role's, or else the first merged-in copy's that has one. */
export function mergedCareerGroup(kept: string, ...copies: string[]): string {
  return tidy([kept, ...copies].find((group) => careerGroupKey(group)) ?? "");
}

/**
 * Renaming a group: every role whose group matches `from` (any case or spacing)
 * moves to `to`, tidied. A name another group already has is refused, so two
 * groups never merge by accident; changing only the case is allowed.
 */
export function planGroupRename(
  roles: Array<{ id: string; careerGroup: string }>,
  from: string,
  to: string,
):
  | { ok: true; changes: Array<{ id: string; careerGroup: string }> }
  | { ok: false; error: "name-required" | "same-name" | "name-taken" | "not-found" | "group-too-long" } {
  const prepared = prepareCareerGroup(to);
  if (!prepared.ok) return prepared;
  const next = prepared.value;
  if (!next) return { ok: false, error: "name-required" };
  const key = careerGroupKey(from);
  const members = key ? roles.filter((role) => careerGroupKey(role.careerGroup) === key) : [];
  if (members.length === 0) return { ok: false, error: "not-found" };
  if (careerGroupKey(next) !== key && roles.some((role) => careerGroupKey(role.careerGroup) === careerGroupKey(next))) {
    return { ok: false, error: "name-taken" };
  }
  if (members.every((role) => role.careerGroup === next)) return { ok: false, error: "same-name" };
  return { ok: true, changes: members.map((role) => ({ id: role.id, careerGroup: next })) };
}

/**
 * The published page's hidden groups after a group is renamed: the new key is hidden
 * too, and the old one stays hidden, so a role whose rename is undone goes back to a
 * group that is still kept off the page. Null when nothing changes (the group wasn't
 * hidden, or only its case changed).
 */
export function renamedHiddenGroups(hidden: string[], from: string, to: string): string[] | null {
  const was = careerGroupKey(from);
  const now = careerGroupKey(to);
  if (was === now || !hidden.includes(was) || hidden.includes(now)) return null;
  return [...hidden, now];
}

/**
 * True when a hidden group's rename moves its roles into a name that is already hidden,
 * so the roles stay off the published page only because that key is there.
 */
export function renameReliesOnHiddenGroup(hidden: string[], from: string, to: string): boolean {
  const was = careerGroupKey(from);
  const now = careerGroupKey(to);
  return was !== now && hidden.includes(was) && hidden.includes(now);
}
