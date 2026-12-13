import { useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowLeft, ArrowRight, ChevronDown, Menu as MenuIcon, MessageSquareText } from "lucide-react";
import { FIRST_RUN_LATER, HOME_NAV_ID, Icon } from "./HomeNav";
import mark from "./branding/docier-mark.svg";
import "./home.css";

/**
 * In the desktop app, Docier's top bar is also the window's title bar: the
 * window has no Windows title bar of its own, so the bar moves the window and
 * carries its minimise, maximise and close buttons. In a browser it is only
 * the top bar, and the browser keeps its own.
 */
export function isDesktopWindow(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const NOT_A_DRAG = "button, a, input, textarea, select, label, [role='menu'], [role='menuitem'], [contenteditable='true']";

/** Moves the window from the bar's empty parts; a double-click maximises it. */
export function startWindowDrag(event: ReactMouseEvent<HTMLElement>) {
  if (!isDesktopWindow() || event.button !== 0) return;
  const target = event.target as Element | null;
  if (target?.closest(NOT_A_DRAG)) return;
  const appWindow = getCurrentWindow();
  if (event.detail === 2) void appWindow.toggleMaximize();
  else void appWindow.startDragging();
}

/**
 * The title bar on the screens before Home or first run, such as "Checking…"
 * or a server that won't answer. It only moves the window and carries its
 * buttons, so the window can always be closed. Nothing in a browser.
 */
export function BootBar() {
  if (!isDesktopWindow()) return null;
  return (
    <header className="boot-bar" onMouseDown={startWindowDrag}>
      <WindowControls />
    </header>
  );
}

export function WindowControls() {
  const desktop = isDesktopWindow();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    const appWindow = getCurrentWindow();
    let stop: (() => void) | undefined;
    let gone = false;
    const check = () => void appWindow.isMaximized().then((value) => !gone && setMaximized(value));
    check();
    void appWindow.onResized(check).then((unlisten) => {
      if (gone) unlisten();
      else stop = unlisten;
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [desktop]);

  if (!desktop) return null;
  const appWindow = () => getCurrentWindow();
  return (
    <div className="window-controls">
      <button type="button" aria-label="Minimize" title="Minimize" onClick={() => void appWindow().minimize()}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5h10" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? "Restore" : "Maximize"}
        title={maximized ? "Restore" : "Maximize"}
        onClick={() => void appWindow().toggleMaximize()}
      >
        <svg viewBox="0 0 10 10" aria-hidden="true">
          {maximized ? <path d="M2 2.5V.5h7.5V8H7.5M.5 2.5h7v7h-7z" /> : <path d="M.5.5h9v9h-9z" />}
        </svg>
      </button>
      <button type="button" className="is-close" aria-label="Close" title="Close" onClick={() => void appWindow().close()}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M.5.5l9 9M9.5.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}

/**
 * The same bar as Home's while first run is open. The side panel button works;
 * everything else needs a career first, so it is shown but dimmed.
 */
export function FirstRunBar({ menuExpanded, onMenu }: { menuExpanded: boolean; onMenu: () => void }) {
  const later = FIRST_RUN_LATER;
  const menuLabel = menuExpanded ? "Collapse menu" : "Expand menu";
  // A button that waits on first run still answers a click, by saying when it will work.
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(""), 3000);
    return () => window.clearTimeout(timer);
  }, [note]);
  const sayLater = () => setNote(later);
  return (
    <header className="home-bar is-desktop is-first-run" onMouseDown={startWindowDrag}>
      <div className="home-bar-start">
        <img className="home-bar-mark" src={mark} alt="" />
        <button
          type="button"
          className="home-menu-btn"
          aria-label={menuLabel}
          title={menuLabel}
          aria-expanded={menuExpanded}
          aria-controls={HOME_NAV_ID}
          onClick={onMenu}
        >
          <Icon name={menuExpanded ? "rail" : "railOff"} />
        </button>
        <nav className="home-appmenu" aria-label="Application menu">
          <div className="home-appmenu-all">
            <button type="button" className="home-appmenu-top" aria-label="Application menu" title={later} aria-disabled="true" onClick={sayLater}>
              <MenuIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
          {["Career", "View", "Publish", "Help"].map((label) => (
            <div key={label} className="home-appmenu-one">
              <button type="button" className="home-appmenu-top" aria-label={`${label} menu`} title={later} aria-disabled="true" onClick={sayLater}>
                {label}
              </button>
            </div>
          ))}
        </nav>
      </div>
      <div className="home-bar-search">
        <button type="button" className="home-bar-nav" aria-label="Go back" title={later} aria-disabled="true" onClick={sayLater}>
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button type="button" className="home-bar-nav" aria-label="Go forward" title={later} aria-disabled="true" onClick={sayLater}>
          <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <div className="home-command has-chat">
          <button type="button" className="home-search-pill" aria-label="Search" title={later} aria-disabled="true" onClick={sayLater}>
            <Icon name="search" />
            <span>Search</span>
          </button>
          <div className="home-command-chat">
            <button type="button" className="home-command-btn" aria-label="Open chat" title={later} aria-disabled="true" onClick={sayLater}>
              <MessageSquareText size={15} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button type="button" className="home-command-btn is-caret" aria-label="Chat options" title={later} aria-disabled="true" onClick={sayLater}>
              <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
        </div>
        <button type="button" className="home-account-requests home-bar-requests" aria-label="Requests" title={later} aria-disabled="true" onClick={sayLater}>
          <span className="home-account-rq" aria-hidden="true">Rq</span>
        </button>
      </div>
      <div className="home-bar-end">
        {note ? (
          <p className="home-pub-status" role="status">
            {note}
          </p>
        ) : null}
        <button
          type="button"
          className="home-notice-btn home-proforna-toggle"
          aria-label="Open the assistant panel"
          title={later}
          aria-disabled="true"
          onClick={sayLater}
        >
          <Icon name="panelOff" />
        </button>
      </div>
      <WindowControls />
    </header>
  );
}
