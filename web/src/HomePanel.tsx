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
          event.dataTransfer?.setData("text/plain", panel.id);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          panel.onDragStart?.(panel.id);
        },
        onDragEnd: () => panel.onDragEnd?.(),
      }
    : {};
  return (
    <section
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
              <button {...props} {...drag} type="button" className="home-panel-icon home-panel-grip" aria-label={`Move ${title}`} title="Drag to move, or pick where">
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
          <div className="home-panel-tabs" role="tablist" aria-label="Stacked panels" onDoubleClick={panel?.onFill}>
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                className="home-panel-tab"
                aria-selected={tab.selected}
                tabIndex={tab.selected ? 0 : -1}
                title="Drag to move · double-click to fill the space"
                onClick={tab.onSelect}
                draggable={Boolean(panel?.onDragStart)}
                onDragStart={(event) => {
                  event.dataTransfer?.setData("text/plain", tab.id);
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
