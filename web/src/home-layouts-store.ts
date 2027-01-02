import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_HOME_LAYOUT, HOME_PANELS } from "@core/home-panels";
import { addSaved, readSaved, removeSaved, renameSaved, replaceSaved, type SavedLayout, type SavedResult } from "@core/workspace-saved";
import type { HomeLayout } from "./home-panels-store";
import type { HomePanelId } from "@core/home-panels";

/** Home's saved layouts, kept in this browser beside Home's layout. */
const KEY = "docier:workspace:home:saved";

type HomeSaved = SavedLayout<HomePanelId>;
/** What an edit did. `stored: false` when this browser wouldn't keep it: it then lasts only while Home is open. */
export type SavedEdit = SavedResult<HomePanelId> & { stored?: boolean };
const listeners = new Set<() => void>();
// `unkept` marks a list storage refused: it stands in for what is stored until something else is stored.
let cache: { raw: string | null; list: HomeSaved[]; unkept?: true } | null = null;
/** The browser's lock that Home's windows share, so one window's edit can't overwrite another's made at the same time. */
const LOCK = "docier:workspace:home:saved";

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): HomeSaved[] {
  if (raw === null) return [];
  try {
    return readSaved(JSON.parse(raw), HOME_PANELS, DEFAULT_HOME_LAYOUT);
  } catch {
    return [];
  }
}

function snapshot(): HomeSaved[] {
  const raw = read();
  if (!cache || cache.raw !== raw) cache = { raw, list: parse(raw) };
  return cache.list;
}

/** Applies an edit to the list as stored now, so a save from another window isn't lost. */
function apply(fn: (list: HomeSaved[]) => SavedResult<HomePanelId>): SavedEdit {
  const raw = read();
  // A list storage refused stays the one to edit while what is stored hasn't changed since.
  const current = cache?.unkept && cache.raw === raw ? cache.list : parse(raw);
  const result = fn(current);
  if (!result.ok) return result;
  let stored = true;
  try {
    if (result.list.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(result.list));
    cache = null;
  } catch {
    // Storage can be unavailable; the list then lasts while Home is open.
    stored = false;
    cache = { raw: read(), list: result.list, unkept: true };
  }
  for (const listener of listeners) listener();
  return { ...result, stored };
}

/**
 * Edits in turn with Home's other windows: each reads the list and writes it back while holding the browser's lock,
 * so two windows saving at once both keep their layout. Without the lock (an older browser), it edits at once.
 */
function edit(fn: (list: HomeSaved[]) => SavedResult<HomePanelId>): Promise<SavedEdit> {
  const locks = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return Promise.resolve(apply(fn));
  return locks.request(LOCK, () => apply(fn));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const NONE: HomeSaved[] = [];
const empty = () => NONE;

let count = 0;
// Random, so two windows saving in the same moment don't make the same id.
const newId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? `layout-${crypto.randomUUID()}` : `layout-${Date.now().toString(36)}-${++count}-${Math.random().toString(36).slice(2, 8)}`;

/** Home's saved layouts, and the ways to add, rename, replace and remove them. */
export function useSavedLayouts(): {
  list: HomeSaved[];
  save: (name: string, layout: HomeLayout) => Promise<SavedEdit>;
  rename: (id: string, name: string) => Promise<SavedEdit>;
  replace: (id: string, layout: HomeLayout) => Promise<SavedEdit>;
  remove: (id: string) => Promise<SavedEdit>;
} {
  const list = useSyncExternalStore(subscribe, snapshot, empty);
  return {
    list,
    save: useCallback((name: string, layout: HomeLayout) => edit((current) => addSaved(current, name, layout, newId)), []),
    rename: useCallback((id: string, name: string) => edit((current) => renameSaved(current, id, name)), []),
    replace: useCallback((id: string, layout: HomeLayout) => edit((current) => replaceSaved(current, id, layout)), []),
    remove: useCallback((id: string) => edit((current) => ({ ok: true, list: removeSaved(current, id) })), []),
  };
}
