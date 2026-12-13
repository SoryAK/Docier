import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const appWindow = vi.hoisted(() => ({
  minimize: vi.fn(async () => {}),
  toggleMaximize: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
  startDragging: vi.fn(async () => {}),
  isMaximized: vi.fn(async () => false),
  onResized: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => appWindow }));

import { FirstRunBar, WindowControls, startWindowDrag } from "./WindowBar";

function asDesktop(on: boolean) {
  const host = window as unknown as Record<string, unknown>;
  if (on) host.__TAURI_INTERNALS__ = {};
  else delete host.__TAURI_INTERNALS__;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  asDesktop(false);
});

describe("the window buttons in the top bar", () => {
  it("are left out in a browser, where the browser has its own", () => {
    render(<WindowControls />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("minimise, maximise and close the desktop window", async () => {
    asDesktop(true);
    const user = userEvent.setup();
    render(<WindowControls />);
    await user.click(screen.getByRole("button", { name: "Minimize" }));
    await user.click(screen.getByRole("button", { name: "Maximize" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(appWindow.minimize).toHaveBeenCalledOnce();
    expect(appWindow.toggleMaximize).toHaveBeenCalledOnce();
    expect(appWindow.close).toHaveBeenCalledOnce();
  });
});

describe("dragging the window by the top bar", () => {
  function bar() {
    render(
      <header data-testid="bar" onMouseDown={startWindowDrag}>
        <span data-testid="space">gap</span>
        <button type="button">Career</button>
        <input aria-label="Search" />
      </header>,
    );
  }

  it("moves the window from empty parts of the bar, and maximises on a double-click", () => {
    asDesktop(true);
    bar();
    fireEvent.mouseDown(screen.getByTestId("space"), { button: 0, detail: 1 });
    expect(appWindow.startDragging).toHaveBeenCalledOnce();
    fireEvent.mouseDown(screen.getByTestId("bar"), { button: 0, detail: 2 });
    expect(appWindow.toggleMaximize).toHaveBeenCalledOnce();
  });

  it("leaves buttons, fields and right-clicks alone", () => {
    asDesktop(true);
    bar();
    fireEvent.mouseDown(screen.getByRole("button", { name: "Career" }), { button: 0, detail: 1 });
    fireEvent.mouseDown(screen.getByRole("textbox", { name: "Search" }), { button: 0, detail: 1 });
    fireEvent.mouseDown(screen.getByTestId("space"), { button: 2, detail: 1 });
    expect(appWindow.startDragging).not.toHaveBeenCalled();
  });

  it("does nothing in a browser", () => {
    bar();
    fireEvent.mouseDown(screen.getByTestId("space"), { button: 0, detail: 1 });
    expect(appWindow.startDragging).not.toHaveBeenCalled();
  });
});

describe("the top bar during first run", () => {
  it("has every button Home's bar has, marked as not ready while there's no career for it yet", () => {
    render(<FirstRunBar menuExpanded onMenu={() => {}} />);
    for (const name of [
      "Application menu",
      "Career menu",
      "View menu",
      "Publish menu",
      "Help menu",
      "Go back",
      "Go forward",
      "Search",
      "Open chat",
      "Requests",
      "Open the assistant panel",
    ]) {
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("aria-disabled"), name).toBe("true");
      // Not disabled outright, so it can still be hovered, focused and clicked to say why.
      expect(button.hasAttribute("disabled"), name).toBe(false);
    }
  });

  it("says when a button will work when it's clicked during first run", async () => {
    const user = userEvent.setup();
    render(<FirstRunBar menuExpanded onMenu={() => {}} />);
    expect(screen.queryByRole("status")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open chat" }));
    expect(screen.getByRole("status").textContent).toBe("Available once first run is done");
  });

  it("puts the side panel button right after the logo, as on Home", () => {
    render(<FirstRunBar menuExpanded onMenu={() => {}} />);
    expect(document.querySelector(".home-bar-start > .home-bar-mark + .home-menu-btn")).toBeTruthy();
    expect(document.querySelector(".home-bar-end .home-menu-btn")).toBeNull();
  });

  it("folds and opens the side panel, as on Home", async () => {
    const user = userEvent.setup();
    const onMenu = vi.fn();
    const { rerender } = render(<FirstRunBar menuExpanded onMenu={onMenu} />);
    await user.click(screen.getByRole("button", { name: "Collapse menu" }));
    expect(onMenu).toHaveBeenCalledOnce();
    rerender(<FirstRunBar menuExpanded={false} onMenu={onMenu} />);
    expect(screen.getByRole("button", { name: "Expand menu" }).getAttribute("aria-expanded")).toBe("false");
  });
});
