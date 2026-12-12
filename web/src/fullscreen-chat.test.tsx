import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFullscreenChatFocus } from "./fullscreen-chat";

function stubWidth(narrow: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: narrow,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function Page({ docked }: { docked: boolean }) {
  const chat = useRef<HTMLElement>(null);
  useFullscreenChatFocus(chat, docked);
  return (
    <div>
      <button type="button">Page button</button>
      <aside ref={chat}>
        <button type="button">Chat button</button>
      </aside>
    </div>
  );
}

describe("docked chat filling a narrow window", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps the keyboard in chat and gives focus back when chat closes", () => {
    stubWidth(true);
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const view = render(<Page docked />);
    const page = view.getByText("Page button");
    expect(page.inert).toBe(true);
    expect(opener.inert).toBe(true);
    expect(document.activeElement).toBe(view.getByText("Chat button"));

    view.rerender(<Page docked={false} />);
    expect(page.inert).toBe(false);
    expect(opener.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("leaves the page usable when chat sits beside it", () => {
    stubWidth(false);
    const view = render(<Page docked />);
    expect(view.getByText("Page button").inert).toBeFalsy();
  });
});
