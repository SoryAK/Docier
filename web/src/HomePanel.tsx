import { useEffect, type DragEvent, type ReactNode, type Ref } from "react";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { ChevronDown, GripVertical, Maximize2, Minimize2, X } from "lucide-react";
import type { HomePanelId } from "@core/home-panels";

/** A tab of a stack of panels. */
export type PanelTab = { id: HomePanelId; title: string; selected: boolean; onSelect: () => void };

/** What Home lets the occupant do with a panel. */
export type PanelControls = {
  id: HomePanelId;
  folded: boolean;
  filled: boolean;
  /** Another panel fills Home, or another tab of the stack shows: this one waits, still mounted. */
  hidden?: boolean;
  onFold: () => void;
  onFill: () => void;
  onClose: () => void;
  /** The panels stacked with this one, this one among them; absent for a panel on its own. */
  tabs?: PanelTab[];
  /** Where the panel can be moved to, as its Move menu lists them. */
  moves?: Array<{ label: string; run: () => void }>;
  /** Dragging a panel by its title or grip; the page shows where it can land. */
  onDragStart?: (panel: HomePanelId) => void;
  onDragEnd?: () => void;
};

/** What a dragged panel carries: its id, as a kind of data no text field takes. */
const PANEL_DRAG = "application/x-docier-panel";

/** Moves the keyboard to the shown tab of a stack, once the newly shown panel is on the page. */
function focusTab(id: HomePanelId) {
  window.setTimeout(() => {
    document.querySelector<HTMLElement>(`section.home-panel[data-panel="${id}"]:not([hidden]) [role="tab"][data-tab="${id}"]`)?.focus();
  }, 0);
}

/** A field keeps Escape for itself: clearing a search must not also shrink the panel. */
function ownsEscape(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
}

/**
 * One of Home's panels: a header (fold, title or tabs, the panel's own tools, fill, close) and a body.
 * Without `panel` it is a plain card with a title and tools, for places outside Home.
 */
export function HomePanel({
  title,
  titleId,
  panel,
  tools,
  className = "",
  tour,
  ariaLabel,
  headingRef,
  sectionRef,
  children,
}: {
  title: string;
  titleId?: string;
  panel?: PanelControls;
  tools?: ReactNode;
  className?: string;
  tour?: string;
  ariaLabel?: string;
  /** For a card that moves focus to its heading (Next steps, after bringing a step back). */
  headingRef?: Ref<HTMLHeadingElement>;
  /** For a card that finds its own controls again after it redraws them (Schedule, after Week and Month switch). */
  sectionRef?: Ref<HTMLElement>;
  children: ReactNode;
}) {
  const filled = panel?.filled ?? false;
  const onFill = panel?.onFill;
  const hidden = panel?.hidden ?? false;

  useEffect(() => {
    if (!filled || !onFill || hidden) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || ownsEscape(event.target)) return;
      onFill();
    };
    // On window, so it hears Escape after the document's listeners: a menu or dialog that took it marks it handled.
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filled, onFill, hidden]);

  const folded = panel?.folded ?? false;
  const tabs = panel?.tabs && panel.tabs.length > 1 ? panel.tabs : null;
  const drag = panel?.onDragStart
    ? {
        draggable: true,
        onDragStart: (event: DragEvent) => {
          // Its own kind of data, so a search box it is dropped on takes nothing.
          event.dataTransfer?.setData(PANEL_DRAG, panel.id);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          panel.onDragStart?.(panel.id);
        },
        onDragEnd: () => panel.onDragEnd?.(),
      }
    : {};
  return (
    <section
      ref={sectionRef}
      className={`home-panel${folded ? " is-folded" : ""}${filled ? " is-filled" : ""}${tabs ? " has-tabs" : ""}${className ? ` ${className}` : ""}`}
      aria-label={titleId ? undefined : (ariaLabel ?? title)}
      aria-labelledby={titleId}
      data-tour={tour}
      data-panel={panel?.id}
      hidden={hidden}
    >
      <header className="home-panel-head">
        {panel ? (
          <button
            type="button"
            className="home-panel-icon home-panel-fold"
            aria-expanded={!folded}
            aria-label={`${folded ? "Unfold" : "Fold"} ${title}`}
            title={folded ? "Unfold" : "Fold"}
            onClick={panel.onFold}
          >
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        ) : null}
        {panel?.moves && panel.moves.length > 0 ? (
          <DropdownMenu
            renderTrigger={(props) => (
              <button {...props} type="button" className="home-panel-icon home-panel-grip" aria-label={`Move ${title}`} title="Move: pick where it goes">
                <GripVertical size={13} aria-hidden="true" />
              </button>
            )}
            alignment="start"
            presentation="popover"
          >
            {panel.moves.map((move) => (
              <DropdownMenuItem key={move.label} label={move.label} onClick={move.run} />
            ))}
          </DropdownMenu>
        ) : null}
        <h2
          id={titleId}
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className={`home-ws-title${tabs ? " sr-only" : ""}`}
          onDoubleClick={panel ? panel.onFill : undefined}
          {...(tabs ? {} : drag)}
        >
          {title}
        </h2>
        {tabs ? (
          <div
            className="home-panel-tabs"
            role="tablist"
            aria-label={`Stacked panels: ${tabs.map((tab) => tab.title).join(", ")}`}
            onDoubleClick={panel?.onFill}
            onKeyDown={(event) => {
              // Left and Right go round the tabs, Home and End to the ends, as tabs do.
              const at = tabs.findIndex((tab) => tab.selected);
              const to =
                event.key === "ArrowLeft"
                  ? (at - 1 + tabs.length) % tabs.length
                  : event.key === "ArrowRight"
                    ? (at + 1) % tabs.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tabs.length - 1
                        : -1;
              if (to === -1) return;
              event.preventDefault();
              tabs[to].onSelect();
              focusTab(tabs[to].id);
            }}
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                className="home-panel-tab"
                data-tab={tab.id}
                aria-selected={tab.selected}
                tabIndex={tab.selected ? 0 : -1}
                title="Drag to move · double-click to fill the space"
                onClick={() => {
                  tab.onSelect();
                  // The shown panel changes; the keyboard follows it to its tab.
                  focusTab(tab.id);
                }}
                draggable={Boolean(panel?.onDragStart)}
                onDragStart={(event) => {
                  event.dataTransfer?.setData(PANEL_DRAG, tab.id);
                  panel?.onDragStart?.(tab.id);
                }}
                onDragEnd={() => panel?.onDragEnd?.()}
              >
                {tab.title}
              </button>
            ))}
          </div>
        ) : null}
        {tools ? <div className="home-panel-tools">{tools}</div> : null}
        {panel ? (
          <div className="home-panel-acts">
            <button
              type="button"
              className="home-panel-icon"
              aria-label={filled ? `Restore ${title}` : `Fill the space with ${title}`}
              aria-pressed={filled}
              title={filled ? "Restore (Esc)" : "Fill the space"}
              onClick={panel.onFill}
            >
              {filled ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
            </button>
            <button type="button" className="home-panel-icon" aria-label={`Close ${title}`} title="Close" onClick={panel.onClose}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>
      {folded ? null : <div className="home-panel-body">{children}</div>}
    </section>
  );
}
