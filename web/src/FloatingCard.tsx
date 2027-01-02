import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A small card that floats beside what opened it: below it, or above when
 * there's no room. Escape or a click elsewhere closes it, and the keyboard goes
 * back to what opened it. Not modal: the page stays as it was behind it.
 */
export function FloatingCard({
  anchor,
  label,
  className,
  width,
  holdOpen = false,
  onClose,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  className?: string;
  width: number;
  /** While a question it asked is open (such as Remove?), Escape and outside clicks are left to that. */
  holdOpen?: boolean;
  /** `refocus` is false when the close moves on to something else that takes the keyboard. */
  onClose: (refocus: boolean) => void;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const hold = useRef(holdOpen);
  hold.current = holdOpen;
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const node = card.current;
    if (!node) return;
    const r = anchor.getBoundingClientRect();
    const height = node.offsetHeight;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = r.bottom + 6;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, r.top - height - 6);
    setPlace({ left, top });
  }, [anchor, width, children]);

  useEffect(() => {
    // The marked control takes the keyboard, else the first one, so Escape and Tab work from the start.
    const root = card.current;
    (root?.querySelector<HTMLElement>("[data-autofocus]") ?? root?.querySelector<HTMLElement>("button, input"))?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || hold.current || event.defaultPrevented) return;
      // Home's panels close on Escape too; this card is the nearer thing.
      event.preventDefault();
      close.current(true);
    }
    function onPointer(event: PointerEvent) {
      if (hold.current) return;
      const target = event.target as Node;
      if (card.current?.contains(target) || anchor.contains(target)) return;
      // A dialog that opened from the card (Remove?) sits outside it.
      if (target instanceof Element && target.closest("[role='dialog'], [role='alertdialog']")) return;
      close.current(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={card}
      role="dialog"
      aria-label={label}
      className={`sched-float${className ? ` ${className}` : ""}`}
      style={{ width, left: place?.left ?? -9999, top: place?.top ?? 0 }}
    >
      {children}
    </div>,
    document.body,
  );
}
