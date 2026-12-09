import { useEffect, useRef, useState } from "react";
import { Check, Radio } from "lucide-react";
import type { OccupantNoticeHref } from "@core/notices";
import type { RelayStatus } from "@core/projection";
import { HomeNotices } from "./HomeNotices";
import { useRelayStatus } from "./relay-status";
import { backupAge, noteBackup, useLastBackup } from "./backup-age";

/**
 * The thin bar along the bottom of the window, as a desktop program has: the
 * Relay on the left, then that your work is saved here; the age of your last
 * backup and the notices bell on the right.
 */
export function StatusBar({
  revision = 0,
  hasCareer = true,
  onRelay,
  onNotice,
}: {
  revision?: number;
  /** With no jobs or schools there's nothing to show, so the Relay doesn't call for publishing. */
  hasCareer?: boolean;
  onRelay: () => void;
  onNotice: (href: OccupantNoticeHref) => void;
}) {
  const relay = useRelayStatus(revision);
  const publishLead =
    hasCareer &&
    (relay?.state === "unpublished" || (relay?.state === "changed" && relay.changes.length > 0));
  const lastBackup = useLastBackup();
  const [noticesOpen, setNoticesOpen] = useState(false);
  const bell = useRef<HTMLDivElement>(null);
  const age = backupAge(lastBackup);
  const stale = !lastBackup || Date.now() - lastBackup.getTime() > 14 * 86_400_000;

  useEffect(() => {
    if (!noticesOpen) return;
    function onPointer(event: MouseEvent) {
      if (!bell.current?.contains(event.target as Node)) setNoticesOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setNoticesOpen(false);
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
      <span className="home-status-item is-plain" title="Docier saves as you go, in a file on this computer.">
        <Check size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>Saved on this computer</span>
      </span>
      <span className="home-status-gap" />
      <a
        className={`home-status-item${stale ? " is-warn" : ""}`}
        href="/api/portability/export"
        download="docier-backup.zip"
        title={lastBackup ? `Last backup ${lastBackup.toLocaleString()}. Click to export a new one.` : "Export a backup of your career"}
        onClick={() => noteBackup()}
      >
        <span>Backup: {age}</span>
      </a>
      <div className="home-status-bell" ref={bell}>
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
