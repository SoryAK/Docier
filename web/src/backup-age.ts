import { useEffect, useState } from "react";
import { PLAIN_BACKUP_NAME, PROTECTED_BACKUP_NAME } from "@core/backup-password";

// When this computer last exported a backup. Kept in the browser for now,
// so it is per window profile and forgets on a cleared browser.
const KEY = "docier:last-backup";
const CHANGED = "docier:backup-changed";
const FAILED = "docier:backup-failed";
const OPEN = "docier:open-export-backup";

/** Opens the Back up Docier window, wherever export was asked for. */
export function openExportBackup() {
  window.dispatchEvent(new Event(OPEN));
}

/** True while the Back up Docier window is asked to be open. */
export function useExportBackupOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, []);
  return [open, () => setOpen(false)];
}

/** Call once a backup has been made, so the status bar can say how old the last one is. */
export function noteBackup(at = new Date()) {
  try {
    window.localStorage.setItem(KEY, at.toISOString());
  } catch {
    /* storage can be off; the status bar then keeps saying never */
  }
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * Makes a backup and saves it as a download, locked with `password` when one is
 * given. The time is recorded only once the archive has arrived, so a refused
 * export (too large, say) doesn't count as a backup.
 */
export async function exportBackup(fetcher: typeof fetch = fetch, password?: string): Promise<boolean> {
  try {
    // The password goes in the body, never the address.
    const response = await fetcher("/api/portability/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(password ? { password } : {}),
    });
    if (!response.ok) throw new Error(`export ${response.status}`);
    const archive = await response.blob();
    const url = URL.createObjectURL(archive);
    const link = document.createElement("a");
    link.href = url;
    link.download = password ? PROTECTED_BACKUP_NAME : PLAIN_BACKUP_NAME;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    noteBackup();
    return true;
  } catch {
    window.dispatchEvent(new Event(FAILED));
    return false;
  }
}

/** True after an export fails, until the next one succeeds. */
export function useBackupFailed(): boolean {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const fail = () => setFailed(true);
    const clear = () => setFailed(false);
    window.addEventListener(FAILED, fail);
    window.addEventListener(CHANGED, clear);
    return () => {
      window.removeEventListener(FAILED, fail);
      window.removeEventListener(CHANGED, clear);
    };
  }, []);
  return failed;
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
