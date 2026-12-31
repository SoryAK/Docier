/**
 * Saves a copy held in the duplicate review: onto the role it came from, or as a new role.
 * A new role is made first and then filled in, so when the server refuses what it holds,
 * the role just made is removed again: a refused save leaves nothing behind, however often it's tried.
 */
export async function saveDraftRole(
  sourceRoleId: string | null,
  fields: Record<string, unknown> & { kind: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string | null }> {
  let roleId = sourceRoleId;
  if (!roleId) {
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: fields.kind }),
    }).catch(() => null);
    if (!created?.ok) return { ok: false, error: null };
    roleId = ((await created.json()) as { role: { id: string } }).role.id;
  }
  const saved = await fetch(`/api/work-map/roles/${roleId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(fields),
  }).catch(() => null);
  if (saved?.ok) return { ok: true, id: roleId };
  const error = saved ? (((await saved.json().catch(() => null)) as { error?: string } | null)?.error ?? null) : null;
  if (!sourceRoleId) await fetch(`/api/work-map/roles/${roleId}`, { method: "DELETE" }).catch(() => null);
  return { ok: false, error };
}

/** What the review says when a held copy isn't saved: the reason when the server gives one it can name. */
export function draftRefusal(error: string | null, fallback: string): string {
  return error === "end-before-start" ? "The end can't be before the start. Change the dates, then save again." : fallback;
}
