import { useEffect, useId, useRef, useState } from "react";
import { ChevronsUpDown, Settings, Upload, User } from "lucide-react";
import { openExportBackup } from "./backup-age";
import { FIRST_RUN_LATER } from "./HomeNav";

/**
 * Your photo, name and headline at the foot of the left menu. It opens the
 * account menu upward. With the menu down to icons it shows the photo alone.
 * Beside your name, an Upload icon brings things in and a gear opens Settings.
 * Requests are the "Rq" button in the top bar, not here.
 */
export function AccountMenu({
  name,
  headline,
  photoSrc,
  slim = false,
  onSettings,
  onTour,
  onRestore,
  onImport,
}: {
  name: string;
  headline: string;
  photoSrc: string | null;
  slim?: boolean;
  onSettings: (section?: "profile" | "publication") => void;
  onTour?: () => void;
  onRestore: () => void;
  /** Opens the resume import. With it, an Upload icon sits beside the gear. */
  onImport?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // The account menu and the Import menu share the row's space above it, so only one is open at a time.
  const [importOpen, setImportOpen] = useState(false);
  // The icons-only menu is too narrow to hold the list, so there it is pinned to the window beside the photo.
  const [pinned, setPinned] = useState<{ left: number; bottom: number } | null>(null);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    });
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(run: () => void) {
    setOpen(false);
    run();
  }

  const photo = (size: number) =>
    photoSrc ? (
      <img className="home-user-photo" src={photoSrc} alt="" width={size} height={size} />
    ) : (
      <span className="home-user-photo home-user-fallback" aria-hidden="true">
        {initials(name)}
      </span>
    );

  return (
    <div className={`home-account${slim ? " is-slim" : ""}`} ref={root}>
      {open ? (
        <div
          className="home-user-menu home-account-menu"
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={moveInMenu}
          style={pinned ? { position: "fixed", left: pinned.left, bottom: pinned.bottom } : undefined}
        >
          <div className="home-user-card">
            {photo(36)}
            <div>
              <p className="home-user-name">{name}</p>
              {headline ? <p className="home-user-role">{headline}</p> : null}
            </div>
          </div>
          <button type="button" className="home-user-item" role="menuitem" onClick={() => choose(() => onSettings("publication"))}>
            Publication
          </button>
          <button type="button" className="home-user-item" role="menuitem" onClick={() => choose(() => onSettings())}>
            Settings
          </button>
          {onTour ? (
            <button type="button" className="home-user-item" role="menuitem" onClick={() => choose(onTour)}>
              Take the tour
            </button>
          ) : null}
          <div className="home-user-separator" role="separator" />
          <button
            type="button"
            className="home-user-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              openExportBackup();
            }}
          >
            Export backup
          </button>
          <button type="button" className="home-user-item" role="menuitem" onClick={() => choose(onRestore)}>
            Restore backup
          </button>
        </div>
      ) : null}
      <button
        ref={trigger}
        type="button"
        className="home-account-chip"
        aria-label={headline ? `${name}, ${headline}` : name}
        title={slim ? name : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setPinned(slim ? { left: box.right + 8, bottom: window.innerHeight - box.bottom } : null);
          setImportOpen(false);
          setOpen((current) => !current);
        }}
      >
        <span className="home-account-photo">
          {photo(28)}
        </span>
        {slim ? null : (
          <>
            <span className="home-account-text">
              <span className="home-user-name">{name}</span>
              {headline ? <span className="home-user-role">{headline}</span> : null}
            </span>
            <ChevronsUpDown className="home-account-caret" size={14} strokeWidth={1.5} aria-hidden="true" />
          </>
        )}
      </button>
      {slim || !onImport ? null : <ImportMenu
          open={importOpen}
          onOpenChange={(next) => {
            setImportOpen(next);
            if (next) setOpen(false);
          }}
          onImport={onImport}
          onRestore={onRestore}
        />}
      {slim ? null : (
        <button
          type="button"
          className="home-account-requests home-account-settings"
          aria-label="Settings"
          title="Settings"
          onClick={() => {
            setOpen(false);
            onSettings();
          }}
        >
          <Settings size={17} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Arrow keys, Home and End move through a menu's items. */
function moveInMenu(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  if (items.length === 0) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : (Math.max(at, 0) + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
  items[next]?.focus();
}

/**
 * The Upload icon beside your name. Its menu brings things in: a resume, which
 * adds new roles and updates saved ones, or a backup.
 */
function ImportMenu({
  open,
  onOpenChange: setOpen,
  onImport,
  onRestore,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: () => void;
  onRestore: () => void;
}) {
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    });
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(run: () => void) {
    setOpen(false);
    run();
  }

  return (
    <div
      className="home-account-import"
      ref={root}
      onBlur={(event) => {
        // Focus moved to something outside the button and its menu, as Tab does: the menu closes.
        // Focus going nowhere (a click some browsers don't focus, leaving the window) is left to the pointer handler.
        const next = event.relatedTarget as Node | null;
        if (open && next && !root.current?.contains(next)) setOpen(false);
      }}
    >
      {open ? (
        <div className="home-user-menu home-account-menu home-import-menu" id={menuId} role="menu" aria-label="Import" onKeyDown={moveInMenu}>
          <p className="home-import-heading" aria-hidden="true">
            Import
          </p>
          <button
            type="button"
            className="home-user-item home-import-item"
            role="menuitem"
            aria-label="Read a resume…"
            aria-description="Adds new roles and updates saved ones"
            onClick={() => choose(onImport)}
          >
            <span>Read a resume…</span>
            <span className="home-import-hint">Adds new roles and updates saved ones</span>
          </button>
          <button type="button" className="home-user-item" role="menuitem" aria-label="Restore a backup…" onClick={() => choose(onRestore)}>
            Restore a backup…
          </button>
        </div>
      ) : null}
      <button
        ref={trigger}
        type="button"
        className="home-account-requests home-account-settings"
        aria-label="Import"
        title="Import"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
      >
        <Upload size={17} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}

/** What the account row shows during first run, from what's been typed so far. */
export type FirstRunAccountView = { name: string; headline: string; photoSrc: string | null };

/**
 * The account row at the foot of the side panel during first run. It fills in
 * as the profile step is typed, and its menu and settings open once first run is done.
 */
export function FirstRunAccount({ account, slim }: { account: FirstRunAccountView; slim: boolean }) {
  const name = account.name.trim();
  const shown = name || "Your name";
  const label = account.headline ? `${shown}, ${account.headline}` : shown;
  const photo = account.photoSrc ? (
    <img className="home-user-photo" src={account.photoSrc} alt="" width={28} height={28} />
  ) : (
    <span className="home-user-photo home-user-fallback" aria-hidden="true">
      {name ? initials(name) : <User size={15} strokeWidth={1.6} />}
    </span>
  );
  return (
    <div className={`home-account is-first-run${slim ? " is-slim" : ""}`}>
      <button
        type="button"
        className="home-account-chip"
        aria-label={`${label}, ${FIRST_RUN_LATER.toLowerCase()}`}
        title={slim ? shown : FIRST_RUN_LATER}
        aria-disabled="true"
      >
        <span className="home-account-photo">{photo}</span>
        {slim ? null : (
          <>
            <span className="home-account-text">
              <span className={name ? "home-user-name" : "home-user-name is-empty"}>{shown}</span>
              {account.headline ? <span className="home-user-role">{account.headline}</span> : null}
            </span>
            <ChevronsUpDown className="home-account-caret" size={14} strokeWidth={1.5} aria-hidden="true" />
          </>
        )}
      </button>
      {slim ? null : (
        <button
          type="button"
          className="home-account-requests home-account-settings"
          aria-label="Settings"
          title={FIRST_RUN_LATER}
          aria-disabled="true"
        >
          <Settings size={17} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

