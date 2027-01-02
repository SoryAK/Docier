import { organizationKey } from "./career-overview";

/**
 * Renaming an organization: every role that names `from` (any case or spacing)
 * takes `to`. Renaming onto a name another organization already uses merges the
 * two, which is how a misspelling gets fixed.
 */
export function planOrganizationRename(
  roles: Array<{ id: string; organization: string }>,
  from: string,
  to: string,
):
  | { ok: true; changes: Array<{ id: string; organization: string }> }
  | { ok: false; error: "name-required" | "same-name" | "not-found" } {
  const next = to.trim().replace(/\s+/g, " ");
  if (!next) return { ok: false, error: "name-required" };
  const key = organizationKey(from);
  const members = key ? roles.filter((role) => organizationKey(role.organization) === key) : [];
  if (members.length === 0) return { ok: false, error: "not-found" };
  if (members.every((role) => role.organization === next)) return { ok: false, error: "same-name" };
  return { ok: true, changes: members.map((role) => ({ id: role.id, organization: next })) };
}
