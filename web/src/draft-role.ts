/**
 * Saves a copy held in the duplicate review: onto the role it came from, or as a new role.
 * A new role is made first and then filled in, so when the server refuses what it holds,
 * the role just made is removed again: a refused save leaves nothing behind, however often it's tried.
 * When that removal fails too, `madeRoleId` says which role is left, and passing it back makes the
 * next try fill in that role (or remove it again) rather than make another.
 */
export async function saveDraftRole(
  sourceRoleId: string | null,
  fields: Record<string, unknown> & { kind: string },
  madeRoleId: string | null = null,
): Promise<{ ok: true; id: string } | { ok: false; error: string | null; madeRoleId: string | null }> {
  if (sourceRoleId) {
    const saved = await put(sourceRoleId, fields);
    return saved.ok ? { ok: true, id: sourceRoleId } : { ok: false, error: saved.error, madeRoleId: null };
  }
  let made = madeRoleId;
  let saved = made ? await put(made, fields) : null;
  // The role left from a failed cleanup may be gone since: make a new one then.
  if (!made || saved?.error === "role-missing") {
    const created = await fetch("/api/work-map/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: fields.kind }),
    }).catch(() => null);
    if (!created?.ok) return { ok: false, error: null, madeRoleId: null };
    made = ((await created.json()) as { role: { id: string } }).role.id;
    saved = await put(made, fields);
  }
  if (saved!.ok) return { ok: true, id: made };
  const removed = await fetch(`/api/work-map/roles/${made}`, { method: "DELETE" }).catch(() => null);
  return { ok: false, error: saved!.error, madeRoleId: removed?.ok ? null : made };
}

async function put(roleId: string, fields: Record<string, unknown>): Promise<{ ok: boolean; error: string | null }> {
  const response = await fetch(`/api/work-map/roles/${roleId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(fields),
  }).catch(() => null);
  if (response?.ok) return { ok: true, error: null };
  const body = response ? ((await response.json().catch(() => null)) as { error?: string } | null) : null;
  return { ok: false, error: body?.error ?? null };
}

/** What the review says when a held copy isn't saved: the reason when the server gives one it can name. */
export function draftRefusal(error: string | null, fallback: string): string {
  return error === "end-before-start" ? "The end can't be before the start. Change the dates, then save again." : fallback;
}
