import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_HOME_LAYOUT, HOME_PANELS } from "@core/home-panels";
import { addSaved, readSaved, removeSaved, renameSaved, replaceSaved, type SavedLayout, type SavedResult } from "@core/workspace-saved";
import type { HomeLayout } from "./home-panels-store";
import type { HomePanelId } from "@core/home-panels";

/** Home's saved layouts, kept in this browser beside Home's layout. */
const KEY = "docier:workspace:home:saved";

type HomeSaved = SavedLayout<HomePanelId>;
const listeners = new Set<() => void>();
let cache: { raw: string | null; list: HomeSaved[] } | null = null;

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
function edit(fn: (list: HomeSaved[]) => SavedResult<HomePanelId>): SavedResult<HomePanelId> {
  cache = null;
  const result = fn(snapshot());
  if (!result.ok) return result;
  try {
    if (result.list.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(result.list));
  } catch {
    // Storage can be unavailable; the list then lasts while Home is open.
    cache = { raw: read(), list: result.list };
  }
  for (const listener of listeners) listener();
  return result;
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
const newId = () => `layout-${Date.now().toString(36)}-${++count}`;

/** Home's saved layouts, and the ways to add, rename, replace and remove them. */
export function useSavedLayouts(): {
  list: HomeSaved[];
  save: (name: string, layout: HomeLayout) => SavedResult<HomePanelId>;
  rename: (id: string, name: string) => SavedResult<HomePanelId>;
  replace: (id: string, layout: HomeLayout) => SavedResult<HomePanelId>;
  remove: (id: string) => void;
} {
  const list = useSyncExternalStore(subscribe, snapshot, empty);
  return {
    list,
    save: useCallback((name: string, layout: HomeLayout) => edit((current) => addSaved(current, name, layout, newId)), []),
    rename: useCallback((id: string, name: string) => edit((current) => renameSaved(current, id, name)), []),
    replace: useCallback((id: string, layout: HomeLayout) => edit((current) => replaceSaved(current, id, layout)), []),
    remove: useCallback((id: string) => {
      edit((current) => ({ ok: true, list: removeSaved(current, id) }));
    }, []),
  };
}
