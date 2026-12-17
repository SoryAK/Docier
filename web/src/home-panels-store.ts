import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_HOME_PANELS, isChanged, readHomePanels, type HomePanelsState } from "@core/home-panels";

/** Which of Home's panels are folded, closed or filling the space, kept on this computer. */
const KEY = "docier:home-panels";

const listeners = new Set<() => void>();
let cache: { raw: string | null; state: HomePanelsState } | null = null;

function stored(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function snapshot(): HomePanelsState {
  const raw = stored();
  // The same text gives the same object, so React sees no change.
  if (cache && cache.raw === raw) return cache.state;
  let parsed: unknown = null;
  try {
    parsed = raw === null ? null : JSON.parse(raw);
  } catch {
    parsed = null;
  }
  cache = { raw, state: raw === null ? DEFAULT_HOME_PANELS : readHomePanels(parsed) };
  return cache.state;
}

function write(next: HomePanelsState) {
  const raw = isChanged(next) ? JSON.stringify(next) : null;
  try {
    if (raw === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, raw);
    cache = null;
  } catch {
    // Storage can be unavailable; the panels then keep their state while Home is open.
    cache = { raw: stored(), state: next };
  }
  for (const listener of listeners) listener();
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

/** Home's panel state, shared by Home and the top bar's View menu. */
export function useHomePanels(): [HomePanelsState, (change: (state: HomePanelsState) => HomePanelsState) => void] {
  const state = useSyncExternalStore(subscribe, snapshot, () => DEFAULT_HOME_PANELS);
  const change = useCallback((fn: (state: HomePanelsState) => HomePanelsState) => write(fn(snapshot())), []);
  return [state, change];
}
