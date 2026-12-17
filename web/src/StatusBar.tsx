import { hour12 } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { FIRST_RUN_LATER } from "./HomeNav";
import { Check, Radio } from "lucide-react";
import type { OccupantNoticeHref } from "@core/notices";
import type { RelayStatus } from "@core/projection";
import { HomeNotices } from "./HomeNotices";
import { useFocusFirstItem } from "./menu-focus";
import { useRelayStatus } from "./relay-status";
import { backupAge, openExportBackup, useBackupFailed, useLastBackup } from "./backup-age";

/**
 * The thin bar along the bottom of the window, as a desktop program has: the
 * Relay on the left, then that your work is saved here; the age of your last
 * backup and the notices bell on the right.
 */
export function StatusBar({
  revision = 0,
  hasCareer = true,
  firstRun = false,
  onRelay,
  onNotice,
}: {
  revision?: number;
  /** With no jobs or schools there's nothing to show, so the Relay doesn't call for publishing. */
  hasCareer?: boolean;
  /** During first run nothing is saved until the last step, and there's nothing to back up yet. */
  firstRun?: boolean;
  /** Opens the Relay menu. Left out during first run, when there's nothing to publish. */
  onRelay?: () => void;
  onNotice: (href: OccupantNoticeHref) => void;
}) {
  const timeFormat = useTimeFormat();
  const relay = useRelayStatus(revision);
  const publishLead =
    hasCareer &&
    (relay?.state === "unpublished" || (relay?.state === "changed" && relay.changes.length > 0));
  const lastBackup = useLastBackup();
  const backupFailed = useBackupFailed();
  const [noticesOpen, setNoticesOpen] = useState(false);
  const bell = useRef<HTMLDivElement>(null);
  const age = backupAge(lastBackup);
  // Opening the list moves focus to its first notice, as the top bar's menus do,
  // including notices that finish loading after it opens.
  useFocusFirstItem(bell, noticesOpen);

  function noticeItems() {
    return [...(bell.current?.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]:not([disabled])') ?? [])];
  }

  /** Arrow keys, Home and End move through the notices. */
  function moveInNotices(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = noticeItems();
    const at = items.indexOf(event.target as HTMLElement);
    if (items.length === 0 || at < 0) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }
  const stale = !lastBackup || Date.now() - lastBackup.getTime() > 14 * 86_400_000;

  useEffect(() => {
    if (!noticesOpen) return;
    function onPointer(event: MouseEvent) {
      if (!bell.current?.contains(event.target as Node)) setNoticesOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const inside = bell.current?.contains(document.activeElement);
      setNoticesOpen(false);
      // Escape gives focus back to the bell instead of losing it with the list.
      if (inside) bell.current?.querySelector<HTMLElement>("button[aria-expanded]")?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [noticesOpen]);

  return (
    <footer className="home-status" aria-label="Status">
      {onRelay ? (
        <button
          type="button"
          className={`home-status-item home-status-relay is-${relay?.state ?? "unknown"}${publishLead ? " is-lead" : ""}`}
          aria-label={`Relay, ${relayText(relay).replace(/^Relay: ?/, "") || "status unknown"}`}
          title="Relay: publish, preview and your public link"
          data-tour="share"
          data-relay-toggle=""
          onClick={onRelay}
        >
          <Radio size={14} strokeWidth={1.6} aria-hidden="true" />
          <span>{relayText(relay)}</span>
        </button>
      ) : (
        <button
          type="button"
          className={`home-status-item home-status-relay is-${relay?.state ?? "unknown"}`}
          aria-label={`Relay, ${relayText(relay).replace(/^Relay: ?/, "") || "status unknown"}`}
          title={FIRST_RUN_LATER}
          aria-disabled="true"
        >
          <Radio size={14} strokeWidth={1.6} aria-hidden="true" />
          <span>{relayText(relay)}</span>
        </button>
      )}
      {firstRun ? null : (
      <span className="home-status-item is-plain" title="Docier saves as you go, in a file on this computer.">
        <Check size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>Saved on this computer</span>
      </span>
      )}
      <span className="home-status-gap" />
      {firstRun ? null : (
      <button
        type="button"
        className={`home-status-item${stale || backupFailed ? " is-warn" : ""}`}
        title={
          backupFailed
            ? "The last backup couldn't be made. Click to try again."
            : lastBackup
              ? `Last backup ${lastBackup.toLocaleString(undefined, { hour12: hour12(timeFormat) })}. Click to export a new one.`
              : "Export a backup of your career"
        }
        onClick={openExportBackup}
      >
        <span>{backupFailed ? "Backup failed" : `Backup: ${age}`}</span>
      </button>
      )}
      <div className="home-status-bell" ref={bell} onKeyDown={moveInNotices}>
        <HomeNotices
          open={noticesOpen}
          onToggle={() => setNoticesOpen((current) => !current)}
          onSelect={(href) => {
            setNoticesOpen(false);
            onNotice(href);
          }}
        />
      </div>
    </footer>
  );
}

function relayText(relay: RelayStatus | null): string {
  if (!relay) return "Relay";
  if (relay.state === "private") return "Relay: private";
  if (relay.state === "unpublished") return "Relay: not published";
  if (relay.state === "current") return "Relay: published";
  const count = relay.changes.length;
  return count > 0 ? `Relay: ${count} ${count === 1 ? "change" : "changes"} to publish` : "Relay: changes to publish";
}
