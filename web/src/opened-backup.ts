import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isDesktopWindow } from "./WindowBar";

/** The event the desktop shell sends when Windows hands it a .docier file while Docier is open. */
export const OPENED_BACKUP_EVENT = "docier://opened-backup";

async function takeOpenedBackup(): Promise<File | null> {
  const name = await invoke<string | null>("opened_backup_name");
  if (!name) return null;
  const bytes = await invoke<ArrayBuffer>("take_opened_backup");
  return bytes.byteLength > 0 ? new File([bytes], name) : null;
}

/**
 * A backup file someone opened from File Explorer, for the restore window.
 * Checked once on load, for a file that started Docier, and again whenever the
 * desktop shell says another one arrived. Outside the desktop window it stays null.
 */
export function useOpenedBackup(): [File | null, () => void] {
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    if (!isDesktopWindow()) return;
    let alive = true;
    const check = () => {
      void takeOpenedBackup()
        .then((next) => {
          if (alive && next) setFile(next);
        })
        .catch(() => {});
    };
    check();
    const stop = listen(OPENED_BACKUP_EVENT, check);
    return () => {
      alive = false;
      void stop.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);
  return [file, () => setFile(null)];
}
