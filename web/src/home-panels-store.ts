import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_HOME_PANELS,
  isChanged,
  readHomePanels,
  revealPanels,
  type HomePanelId,
  type HomePanelsState,
} from "@core/home-panels";

/** Which of Home's panels are folded, closed or filling the space, kept on this computer. */
const KEY = "docier:home-panels";

const listeners = new Set<() => void>();
let cache: { raw: string | null; state: HomePanelsState } | null = null;
/** How many parts of this window hold the layout, and the layout they hold; null when nothing holds it. */
let holds = 0;
let holding: HomePanelsState | null = null;
/** Panels shown for now whatever the layout says, such as the ones the tour points at; never kept. */
let revealed: readonly HomePanelId[] | null = null;
let shownCache: { base: HomePanelsState; revealed: readonly HomePanelId[]; state: HomePanelsState } | null = null;

function stored(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** The layout as last kept, by this window or another. */
function latest(): HomePanelsState {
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

/** The layout this window shows: while held, other windows' changes wait. */
function snapshot(): HomePanelsState {
  const base = holding ?? latest();
  if (!revealed) return base;
  // The same layout gives the same object, so React sees no change.
  if (shownCache?.base !== base || shownCache.revealed !== revealed) shownCache = { base, revealed, state: revealPanels(base, revealed) };
  return shownCache.state;
}

function notify() {
  for (const listener of listeners) listener();
}

function write(change: (state: HomePanelsState) => HomePanelsState) {
  const next = change(latest());
  // This window's own change shows at once, even while the layout is held.
  if (holding) holding = change(holding);
  const raw = isChanged(next) ? JSON.stringify(next) : null;
  try {
    if (raw === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, raw);
    cache = null;
  } catch {
    // Storage can be unavailable; the panels then keep their state while Home is open.
    cache = { raw: stored(), state: next };
  }
  notify();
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
  const change = useCallback((fn: (state: HomePanelsState) => HomePanelsState) => write(fn), []);
  return [state, change];
}

/** Shows these panels over the kept layout until called with null, without changing what is kept. */
export function revealHomePanels(ids: readonly HomePanelId[] | null): void {
  if (revealed === ids) return;
  revealed = ids;
  notify();
}

/**
 * While `held`, layout changes from other windows wait, so a panel with unfinished work isn't folded or closed
 * under it; the latest one shows when the last hold lets go. Changes are still kept for the next visit.
 */
export function useLayoutHold(held: boolean): void {
  useEffect(() => {
    if (!held) return;
    if (holds === 0) holding = latest();
    holds += 1;
    return () => {
      holds -= 1;
      if (holds > 0) return;
      holding = null;
      notify();
    };
  }, [held]);
}
