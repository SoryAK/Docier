/**
 * Layouts an occupant saves for a page and picks again from the Layout menu.
 * Each has a name of its own; the page's own default is always there and is
 * called Default, so no saved layout can take that name.
 */
import { readLayout, sameLayout, type WorkspaceLayout } from "./workspace-layout";

export type SavedLayout<P extends string> = { id: string; name: string; layout: WorkspaceLayout<P> };
export type SavedNameError = "name-required" | "name-too-long" | "name-taken" | "name-default";
export type SavedResult<P extends string> = { ok: true; list: SavedLayout<P>[] } | { ok: false; error: SavedNameError | "not-found" };

export const SAVED_NAME_MAX = 60;
const DEFAULT_NAME = "Default";

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
const clone = <P extends string>(layout: WorkspaceLayout<P>): WorkspaceLayout<P> => JSON.parse(JSON.stringify(layout));

/** A name as it will be kept, or why it can't be. `exceptId` is the layout being renamed, which may keep its own name. */
export function checkName<P extends string>(
  list: SavedLayout<P>[],
  name: string,
  exceptId?: string,
): { ok: true; name: string } | { ok: false; error: SavedNameError } {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "name-required" };
  if (trimmed.length > SAVED_NAME_MAX) return { ok: false, error: "name-too-long" };
  if (same(trimmed, DEFAULT_NAME)) return { ok: false, error: "name-default" };
  if (list.some((item) => item.id !== exceptId && same(item.name, trimmed))) return { ok: false, error: "name-taken" };
  return { ok: true, name: trimmed };
}

export function addSaved<P extends string>(list: SavedLayout<P>[], name: string, layout: WorkspaceLayout<P>, makeId: () => string): SavedResult<P> {
  const checked = checkName(list, name);
  if (!checked.ok) return checked;
  // Ids tell saved layouts apart, so a new one never repeats one the list has (another window may have made it).
  let id = makeId();
  for (let tries = 0; list.some((item) => item.id === id); tries += 1) id = tries < 20 ? makeId() : `${id}-${tries}`;
  return { ok: true, list: [...list, { id, name: checked.name, layout: clone(layout) }] };
}

export function renameSaved<P extends string>(list: SavedLayout<P>[], id: string, name: string): SavedResult<P> {
  if (!list.some((item) => item.id === id)) return { ok: false, error: "not-found" };
  const checked = checkName(list, name, id);
  if (!checked.ok) return checked;
  return { ok: true, list: list.map((item) => (item.id === id ? { ...item, name: checked.name } : item)) };
}

/** What a saved layout holds becomes the layout on screen; its name stays. */
export function replaceSaved<P extends string>(list: SavedLayout<P>[], id: string, layout: WorkspaceLayout<P>): SavedResult<P> {
  if (!list.some((item) => item.id === id)) return { ok: false, error: "not-found" };
  return { ok: true, list: list.map((item) => (item.id === id ? { ...item, layout: clone(layout) } : item)) };
}

export function removeSaved<P extends string>(list: SavedLayout<P>[], id: string): SavedLayout<P>[] {
  return list.filter((item) => item.id !== id);
}

/** What was kept, made safe: entries without an id, a name or a layout go, as do a repeated id or name; each layout is read as a page's layout is. */
export function readSaved<P extends string>(raw: unknown, all: readonly P[], defaults: WorkspaceLayout<P>): SavedLayout<P>[] {
  if (!Array.isArray(raw)) return [];
  const list: SavedLayout<P>[] = [];
  for (const value of raw) {
    if (!value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    if (typeof entry.id !== "string" || !entry.id || list.some((item) => item.id === entry.id)) continue;
    if (typeof entry.name !== "string" || !entry.layout || typeof entry.layout !== "object") continue;
    const checked = checkName(list, entry.name);
    if (!checked.ok) continue;
    list.push({ id: entry.id, name: checked.name, layout: readLayout(entry.layout, all, defaults) });
  }
  return list;
}

/** The layout on screen: the page's default, one of the saved ones exactly, or one of the occupant's own making. */
export function layoutName<P extends string>(
  list: SavedLayout<P>[],
  layout: WorkspaceLayout<P>,
  defaults: WorkspaceLayout<P>,
): { kind: "default" } | { kind: "saved"; id: string; name: string } | { kind: "custom" } {
  if (sameLayout(layout, defaults)) return { kind: "default" };
  const found = list.find((item) => sameLayout(item.layout, layout));
  return found ? { kind: "saved", id: found.id, name: found.name } : { kind: "custom" };
}
