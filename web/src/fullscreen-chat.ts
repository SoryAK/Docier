import { useEffect, type RefObject } from "react";

/** Docked chat fills the screen at this width (see assistant-panel.css). */
export const FULLSCREEN_CHAT = "(max-width: 800px)";

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * While docked chat covers the whole screen, the page behind it is made inert so
 * the keyboard stays in chat, and focus goes back where it was when chat closes.
 * Wider windows keep docked chat beside the page, where it isn't modal.
 */
export function useFullscreenChatFocus(panel: RefObject<HTMLElement | null>, docked: boolean) {
  useEffect(() => {
    const root = panel.current;
    if (!root || !docked || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(FULLSCREEN_CHAT);
    let release: ((giveBack: boolean) => void) | null = null;

    function cover() {
      const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const covered: HTMLElement[] = [];
      for (let node: HTMLElement | null = root; node && node !== document.body; node = node.parentElement) {
        for (const sibling of Array.from(node.parentElement?.children ?? [])) {
          if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert) {
            sibling.inert = true;
            covered.push(sibling);
          }
        }
      }
      if (!root!.contains(document.activeElement)) root!.querySelector<HTMLElement>(FOCUSABLE)?.focus();
      return (giveBack: boolean) => {
        for (const element of covered) element.inert = false;
        if (giveBack && returnTo?.isConnected && !root!.contains(returnTo)) returnTo.focus();
      };
    }

    function update() {
      // Growing the window only frees the page; focus stays where the person left it.
      release?.(false);
      release = query.matches ? cover() : null;
    }

    update();
    query.addEventListener("change", update);
    return () => {
      query.removeEventListener("change", update);
      release?.(true);
    };
  }, [panel, docked]);
}
