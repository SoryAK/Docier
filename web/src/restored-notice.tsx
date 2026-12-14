import { useToast } from "@astryxdesign/core";
import { useEffect } from "react";

/**
 * After a restore, Docier reloads to show the backup, so the window that did
 * the restore is gone by the time it's back. It leaves this mark instead, and
 * the next load says the backup is back in a notice that goes away on its own.
 */
const KEY = "docier.backupRestored";
export const RESTORED_MESSAGE = "Your backup is back, with your career, profile and files.";

export function markRestored() {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // Without storage the restore still worked; only the notice is skipped.
  }
}

/** Whether a restore asked for the notice; asking again says no, so it shows once. */
export function takeRestoredNotice(): boolean {
  try {
    const marked = sessionStorage.getItem(KEY) === "1";
    sessionStorage.removeItem(KEY);
    return marked;
  } catch {
    return false;
  }
}

export function RestoredNotice() {
  const toast = useToast();
  useEffect(() => {
    if (takeRestoredNotice()) toast({ body: RESTORED_MESSAGE, uniqueID: "backup-restored" });
  }, [toast]);
  return null;
}
