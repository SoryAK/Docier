import { useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Menu as MenuIcon } from "lucide-react";
import { Icon } from "./HomeNav";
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
 * The same bar as Home's while first run is open. Nothing in its menus or
 * search works before there is a career, so they are shown but dimmed.
 */
export function FirstRunBar() {
  const later = "Available once first run is done";
  return (
    <header className="home-bar is-desktop is-first-run" onMouseDown={startWindowDrag}>
      <div className="home-bar-start">
        <img className="home-bar-mark" src={mark} alt="" />
        <nav className="home-appmenu" aria-label="Application menu">
          <div className="home-appmenu-all">
            <button type="button" className="home-appmenu-top" aria-label="Application menu" title={later} disabled>
              <MenuIcon size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
          {["Career", "View", "Publish", "Help"].map((label) => (
            <div key={label} className="home-appmenu-one">
              <button type="button" className="home-appmenu-top" aria-label={`${label} menu`} title={later} disabled>
                {label}
              </button>
            </div>
          ))}
        </nav>
      </div>
      <div className="home-bar-search">
        <div className="home-command">
          <button type="button" className="home-search-pill" aria-label="Search" title={later} disabled>
            <Icon name="search" />
            <span>Search</span>
          </button>
        </div>
      </div>
      <WindowControls />
    </header>
  );
}
