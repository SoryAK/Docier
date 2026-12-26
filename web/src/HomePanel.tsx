import { useEffect, type ReactNode, type Ref } from "react";
import { ChevronDown, Maximize2, Minimize2, X } from "lucide-react";
import type { HomePanelId } from "@core/home-panels";

/** What Home lets the occupant do with a panel. */
export type PanelControls = {
  id: HomePanelId;
  folded: boolean;
  filled: boolean;
  /** Another panel fills Home: this one waits, still mounted. */
  hidden?: boolean;
  onFold: () => void;
  onFill: () => void;
  onClose: () => void;
};

/** A field keeps Escape for itself: clearing a search must not also shrink the panel. */
function ownsEscape(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
}

/**
 * One of Home's panels: a header (fold, title, the panel's own tools, fill, close) and a body.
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

  useEffect(() => {
    if (!filled || !onFill) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || ownsEscape(event.target)) return;
      onFill();
    };
    // On window, so it hears Escape after the document's listeners: a menu or dialog that took it marks it handled.
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filled, onFill]);

  const folded = panel?.folded ?? false;
  return (
    <section
      ref={sectionRef}
      className={`home-panel${folded ? " is-folded" : ""}${filled ? " is-filled" : ""}${className ? ` ${className}` : ""}`}
      aria-label={titleId ? undefined : (ariaLabel ?? title)}
      aria-labelledby={titleId}
      data-tour={tour}
      hidden={panel?.hidden}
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
        <h2 id={titleId} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="home-ws-title" onDoubleClick={panel ? panel.onFill : undefined}>
          {title}
        </h2>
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
