import { useEffect, type RefObject } from "react";

const ITEM = '[role="menu"] [role="menuitem"]:not([disabled])';

/**
 * While a menu inside `container` is open, focus its first item. Items that load
 * after the menu opens are focused when they arrive, as long as focus hasn't
 * moved on: it is still on the button that opened the menu, or nowhere.
 */
export function useFocusFirstItem(container: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    const root = container.current;
    if (!open || !root) return;
    const opener = document.activeElement;
    const stillWaiting = () => {
      const active = document.activeElement;
      return !active || active === document.body || active === opener;
    };
    const tryFocus = () => {
      const first = root.querySelector<HTMLElement>(ITEM);
      if (!first) return false;
      if (stillWaiting()) first.focus();
      return true;
    };
    const frame = requestAnimationFrame(() => {
      if (tryFocus()) observer.disconnect();
    });
    const observer = new MutationObserver(() => {
      if (!stillWaiting() || tryFocus()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [container, open]);
}
