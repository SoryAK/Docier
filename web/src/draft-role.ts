/**
 * Saves a copy held in the duplicate review: onto the role it came from, or as a new role.
 * A new role is made in one request with everything the copy holds, so when the server refuses it,
 * no role was made and there is nothing to clean up, however often it's tried.
 */
export async function saveDraftRole(
  sourceRoleId: string | null,
  fields: Record<string, unknown> & { kind: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string | null }> {
  const response = await fetch(sourceRoleId ? `/api/work-map/roles/${sourceRoleId}` : "/api/work-map/roles", {
    method: sourceRoleId ? "PUT" : "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(fields),
  }).catch(() => null);
  if (!response) return { ok: false, error: null };
  const body = (await response.json().catch(() => null)) as { role?: { id: string }; error?: string } | null;
  if (response.ok) return { ok: true, id: sourceRoleId ?? body?.role?.id ?? "" };
  return { ok: false, error: body?.error ?? null };
}

/** What the review says when a held copy isn't saved: the reason when the server gives one it can name. */
export function draftRefusal(error: string | null, fallback: string): string {
  return error === "end-before-start" ? "The end can't be before the start. Change the dates, then save again." : fallback;
}
