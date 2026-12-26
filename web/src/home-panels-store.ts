import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { DEFAULT_HOME_LAYOUT, HOME_PANELS, fromPanelsState, type HomePanelId } from "@core/home-panels";
import { readLayout, revealPanels, sameLayout, type WorkspaceLayout } from "@core/workspace-layout";

/** Home's layout, kept on this computer: where each panel is, and which are folded, stacked or filling the space. */
const KEY = "docier:workspace:home";
/** Before layouts, Home kept only which panels were folded, closed or filling the space. */
const OLD_KEY = "docier:home-panels";

export type HomeLayout = WorkspaceLayout<HomePanelId>;
/** A note after a change, with Undo. `id` tells one note from the next with the same words. */
export type LayoutNote = { id: number; text: string; undo?: false };

const listeners = new Set<() => void>();
let cache: { raw: string | null; layout: HomeLayout } | null = null;
// Each change keeps the layout before it, and the text it wrote, so Undo can tell a stale entry
// (the layout changed somewhere else since) and drop the history instead of undoing into it.
// Steps that share a `merge` key (arrow presses on one gap) make one entry while nothing else comes between.
// While held, an entry also keeps what this window showed before, so Undo takes that back too.
let history: Array<{ before: HomeLayout; after: string | null; merge?: string; held?: HomeLayout }> = [];
let note: LayoutNote | null = null;
let noteCount = 0;
const HISTORY = 40;
/** How many parts of this window hold the layout, and the layout they hold; null when nothing holds it. */
let holds = 0;
let holding: HomeLayout | null = null;
/** Panels shown for now whatever the layout says, such as the ones the tour points at; never kept. */
let revealed: readonly HomePanelId[] | null = null;
let shownCache: { base: HomeLayout; revealed: readonly HomePanelId[]; layout: HomeLayout } | null = null;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parse(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function textOf(layout: HomeLayout): string | null {
  return sameLayout(layout, DEFAULT_HOME_LAYOUT) ? null : JSON.stringify(layout);
}

function store(raw: string | null): boolean {
  try {
    if (raw === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, raw);
    return true;
  } catch {
    return false;
  }
}

/** Home's panels kept before layouts become a layout, once. */
function migrate() {
  const old = read(OLD_KEY);
  if (old === null || read(KEY) !== null) return;
  const layout = fromPanelsState(parse(old));
  if (layout) store(textOf(layout));
  try {
    window.localStorage.removeItem(OLD_KEY);
  } catch {
    // Left for the next time storage can be written.
  }
}

/** The layout as last kept, by this window or another. */
function latest(): HomeLayout {
  migrate();
  const raw = read(KEY);
  // The same text gives the same object, so React sees no change.
  if (cache && cache.raw === raw) return cache.layout;
  cache = { raw, layout: raw === null ? DEFAULT_HOME_LAYOUT : readLayout(parse(raw), HOME_PANELS, DEFAULT_HOME_LAYOUT) };
  return cache.layout;
}

/** The layout this window shows: while held, other windows' changes wait; the tour's panels show over it. */
function snapshot(): HomeLayout {
  const base = holding ?? latest();
  if (!revealed) return base;
  // The same layout gives the same object, so React sees no change.
  if (shownCache?.base !== base || shownCache.revealed !== revealed) {
    shownCache = { base, revealed, layout: revealPanels(base, revealed, DEFAULT_HOME_LAYOUT) };
  }
  return shownCache.layout;
}

function notify() {
  for (const listener of listeners) listener();
}

function write(next: HomeLayout): string | null {
  const raw = textOf(next);
  if (store(raw)) cache = null;
  // Storage can be unavailable; the layout then lasts while Home is open.
  else cache = { raw: read(KEY), layout: next };
  return cache ? cache.raw : raw;
}

/** Changes the layout. A change that changes nothing is not kept, and shows no note. Changes with the same `merge` key in a row undo as one. */
function change(fn: (layout: HomeLayout) => HomeLayout, text?: string, merge?: string) {
  const current = latest();
  const next = fn(current);
  // While held, this window's own change shows at once; other windows' changes still wait.
  const held = holding ? fn(holding) : null;
  const keptSame = next === current || sameLayout(next, current);
  if (keptSame && (!holding || !held || sameLayout(held, holding))) {
    // Nothing to keep, but another window may have changed the layout since this one last drew it: catch up.
    notify();
    return;
  }
  const last = history[history.length - 1];
  const joins = merge !== undefined && last?.merge === merge && isLatest(last);
  const before = holding;
  if (holding && held) holding = held;
  const after = keptSame ? (read(KEY) ?? (cache ? cache.raw : null)) : write(next);
  if (joins) history = [...history.slice(0, -1), { ...last, after }];
  else history = [...history.slice(-(HISTORY - 1)), { before: current, after, merge, ...(before ? { held: before } : {}) }];
  note = text ? { id: ++noteCount, text } : null;
  notify();
}

/** Whether an entry's layout is still the one kept: nothing has changed it since. */
function isLatest(entry: { after: string | null }): boolean {
  return entry.after === read(KEY) || (cache !== null && cache.raw === entry.after);
}

function undo(): boolean {
  const last = history[history.length - 1];
  if (!last) return false;
  // The layout changed somewhere else (another window, or Reset): what was kept no longer leads here.
  if (!isLatest(last)) {
    history = [];
    return false;
  }
  history = history.slice(0, -1);
  write(last.before);
  if (holding) holding = last.held ?? last.before;
  note = null;
  notify();
  return true;
}

/** A note that changes nothing and so offers no Undo, such as saying why a key did nothing. */
function say(text: string) {
  note = { id: ++noteCount, text, undo: false };
  notify();
}

function dismiss() {
  if (!note) return;
  note = null;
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

const getNote = () => note;

/** Shows these panels over the kept layout until called with null, without changing what is kept. */
export function revealHomePanels(panels: readonly HomePanelId[] | null): void {
  if (revealed === panels) return;
  revealed = panels;
  notify();
}

/**
 * While `held`, layout changes from other windows wait, so a panel with unfinished work isn't folded, closed or
 * moved under it; the latest one shows when the last hold lets go. Changes are still kept for the next visit.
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

/** Home's layout, shared by Home and the top bar's View menu. */
export function useHomeLayout(): {
  layout: HomeLayout;
  change: (fn: (layout: HomeLayout) => HomeLayout, note?: string, merge?: string) => void;
  undo: () => boolean;
  note: LayoutNote | null;
  dismissNote: () => void;
  say: (text: string) => void;
} {
  const layout = useSyncExternalStore(subscribe, snapshot, () => DEFAULT_HOME_LAYOUT);
  const current = useSyncExternalStore(subscribe, getNote, () => null);
  const changeLayout = useCallback((fn: (layout: HomeLayout) => HomeLayout, text?: string, merge?: string) => change(fn, text, merge), []);
  return { layout, change: changeLayout, undo, note: current, dismissNote: dismiss, say };
}

let groupCount = 0;
/** A new group's or column's id, unique on this page. */
export function newGroupId(): string {
  groupCount += 1;
  return `g-${Date.now().toString(36)}-${groupCount}`;
}

/*
 * Whether Home's panels are on screen. Home's bar offers the layout controls only then: with a
 * role open, the map showing or no roles yet, they would change a layout nobody can see.
 */
let onScreen = 0;
const screenListeners = new Set<() => void>();
function announceScreen() {
  for (const listener of screenListeners) listener();
}

/** Marks Home's panels as on screen while the calling component is mounted. */
export function useHomePanelsOnScreen() {
  useLayoutEffect(() => {
    onScreen += 1;
    announceScreen();
    return () => {
      onScreen -= 1;
      announceScreen();
    };
  }, []);
}

/** True while Home's panels are on screen. */
export function useHomePanelsShown(): boolean {
  return useSyncExternalStore(
    (listener) => {
      screenListeners.add(listener);
      return () => screenListeners.delete(listener);
    },
    () => onScreen > 0,
    () => false,
  );
}
