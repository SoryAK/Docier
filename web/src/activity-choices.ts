import { useCallback, useState, useSyncExternalStore } from "react";
import { DEFAULT_ACTIVITY_CHOICES, readActivityChoices, type ActivityChoices } from "@core/activity-choices";

/** What the occupant set on Activity, kept on this computer and shared by Home and Career History. */
const KEY = "docier:activity";
/** When Activity was last looked at, so what came after shows as new. */
const VISIT_KEY = "docier:activity-visit";
/** The visit this browser session counts from: set once, when Activity first shows. */
const SESSION_KEY = "docier:activity-seen-from";

const listeners = new Set<() => void>();
let cache: { raw: string | null; state: ActivityChoices } | null = null;
/** This session's visit, kept here only when session storage refuses it, so it still holds across pages. */
let sessionVisit: string | null = null;

function keepSessionVisit(value: string) {
  save("sessionStorage", SESSION_KEY, value);
  sessionVisit = stored("sessionStorage", SESSION_KEY) === value ? null : value;
}

type Place = "localStorage" | "sessionStorage";

/** Reading window.localStorage itself can throw when the browser blocks storage, so it is read inside the try. */
function stored(place: Place, key: string): string | null {
  try {
    return window[place]?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function save(place: Place, key: string, value: string) {
  try {
    window[place]?.setItem(key, value);
  } catch {
    // Storage can be unavailable; the choice then lasts while the page is open.
  }
}

function snapshot(): ActivityChoices {
  const raw = stored("localStorage", KEY);
  if (cache && cache.raw === raw) return cache.state;
  let parsed: unknown = null;
  try {
    parsed = raw === null ? null : JSON.parse(raw);
  } catch {
    parsed = null;
  }
  cache = { raw, state: readActivityChoices(parsed) };
  return cache.state;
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

/** Activity's choices, and a way to change them. */
export function useActivityChoices(): [ActivityChoices, (change: Partial<ActivityChoices>) => void] {
  const state = useSyncExternalStore(subscribe, snapshot, () => DEFAULT_ACTIVITY_CHOICES);
  const change = useCallback((patch: Partial<ActivityChoices>) => {
    const next = { ...snapshot(), ...patch };
    const raw = JSON.stringify(next);
    save("localStorage", KEY, raw);
    const kept = stored("localStorage", KEY);
    // When storage refuses, the choice still holds while the page is open.
    cache = kept === raw ? null : { raw: kept, state: next };
    for (const listener of listeners) listener();
  }, []);
  return [state, change];
}

/**
 * The last visit before this one, as an ISO time, or null on the first visit
 * ever. It holds for the browser session, so moving between pages keeps what's
 * new marked; the next session counts from now. Marking all as seen moves it to now.
 */
export function useLastVisit(now: Date): [string | null, () => void] {
  const [visit, setVisit] = useState<string | null>(() => {
    const session = sessionVisit ?? stored("sessionStorage", SESSION_KEY);
    if (session !== null) return session || null;
    const last = stored("localStorage", VISIT_KEY);
    keepSessionVisit(last ?? "");
    save("localStorage", VISIT_KEY, latest(now));
    return last;
  });
  const markSeen = useCallback(() => {
    const at = latest(now);
    keepSessionVisit(at);
    save("localStorage", VISIT_KEY, at);
    setVisit(at);
  }, [now]);
  return [visit, markSeen];
}

/** The later of the clock and the page's own now, so nothing shown stays new once seen. */
function latest(now: Date): string {
  return new Date(Math.max(Date.now(), now.getTime())).toISOString();
}
