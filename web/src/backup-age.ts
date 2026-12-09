import { useEffect, useState } from "react";

// When this computer last exported a backup. Kept in the browser for now,
// so it is per window profile and forgets on a cleared browser.
const KEY = "docier:last-backup";
const CHANGED = "docier:backup-changed";

/** Call when an export starts, so the status bar can say how old the last backup is. */
export function noteBackup(at = new Date()) {
  try {
    window.localStorage.setItem(KEY, at.toISOString());
  } catch {
    /* storage can be off; the status bar then keeps saying never */
  }
  window.dispatchEvent(new Event(CHANGED));
}

function readBackup(): Date | null {
  try {
    const value = window.localStorage.getItem(KEY);
    const at = value ? new Date(value) : null;
    return at && !Number.isNaN(at.getTime()) ? at : null;
  } catch {
    return null;
  }
}

export function useLastBackup(): Date | null {
  const [at, setAt] = useState<Date | null>(() => readBackup());
  useEffect(() => {
    const update = () => setAt(readBackup());
    window.addEventListener(CHANGED, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(CHANGED, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return at;
}

/** "never", "today", "yesterday", "5 days ago", "3 weeks ago", "4 months ago". */
export function backupAge(at: Date | null, now = new Date()): string {
  if (!at) return "never";
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.max(0, Math.round((startOf(now) - startOf(at)) / 86_400_000));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}
