import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import "./bar-pill-menu.css";

export type BarPillItem = { label: string; hint?: string; run: () => void };

/** Focus that should widen the pill: from the keyboard, not from a mouse press. */
function byKeyboard(element: HTMLElement): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    // Without :focus-visible, any focus counts.
    return true;
  }
}

/** How long the pointer rests before the circle widens, and how long it stays wide after. */
const HOVER_DELAY_MS = 150;

/**
 * A circle in the top bar that opens into a labelled button on hover or keyboard
 * focus, and drops a menu on click. It widens to the right, in the row, so what
 * sits after it moves along rather than being covered.
 */
export function BarPillMenu({
  name,
  mark,
  label,
  tone,
  badge = 0,
  heading,
  items,
  openRequest = 0,
}: {
  /** The button's accessible name and tooltip. */
  name: string;
  /** What the circle shows at rest. */
  mark: ReactNode;
  /** The word the pill adds when it widens. */
  label: string;
  tone: "plain" | "navy";
  /** A count shown on the button when above 0. */
  badge?: number;
  /** A heading above the menu's items. */
  heading?: string;
  items: BarPillItem[];
  /** Each increase opens the menu with its first item focused. */
  openRequest?: number;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenRequest = useRef(openRequest);
  const menuId = useId();

  const wide = hovered || focused || open;

  function later(next: boolean) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHovered(next);
    }, HOVER_DELAY_MS);
  }

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Open with the first item focused, by click or from outside.
  useEffect(() => {
    if (open) menuItems()[0]?.focus();
  }, [open]);

  useEffect(() => {
    if (openRequest === seenRequest.current) return;
    seenRequest.current = openRequest;
    setOpen(true);
    // Already open: the effect above won't run again, so focus here.
    menuItems()[0]?.focus();
  }, [openRequest]);

  // A press anywhere outside closes the menu.
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function menuItems(): HTMLButtonElement[] {
    return Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []);
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const list = menuItems();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(list.length - 1);
    else if (event.key === "Tab") {
      // Back on the circle first, so Tab moves on from there rather than from an item that is going away.
      button.current?.focus();
      setOpen(false);
    }
  }

  const count = badge > 9 ? "9+" : String(badge);

  return (
    <span
      ref={wrap}
      className="bar-pill"
      data-tone={tone}
      data-wide={wide ? "true" : "false"}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") later(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "touch") later(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="bar-pill-button"
        aria-label={name}
        title={name}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onFocus={(event) => setFocused(byKeyboard(event.currentTarget))}
        onBlur={() => setFocused(false)}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="bar-pill-face">
        <span className="bar-pill-mark" aria-hidden="true">
          {mark}
        </span>
        <span className="bar-pill-label" aria-hidden="true">
          {label}
          {badge > 0 ? <span className="bar-pill-count">{count}</span> : null}
          <ChevronDown size={12} strokeWidth={2} />
        </span>
        </span>
        {badge > 0 ? (
          <span className="bar-pill-badge" aria-hidden="true">
            {count}
          </span>
        ) : null}
      </button>
      {open ? (
        <div ref={menu} id={menuId} className="bar-pill-menu" role="menu" aria-label={label} onKeyDown={onMenuKey}>
          {heading ? (
            <div className="bar-pill-heading" aria-hidden="true">
              {heading}
            </div>
          ) : null}
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="bar-pill-item"
              aria-label={item.label}
              aria-description={item.hint}
              onClick={() => {
                close(true);
                item.run();
              }}
            >
              <span>{item.label}</span>
              {item.hint ? <span className="bar-pill-hint">{item.hint}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
