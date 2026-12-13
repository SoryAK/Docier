import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FirstRunShell } from "./FirstRunShell";

afterEach(cleanup);

describe("first run inside Home's frame", () => {
  it("keeps the top bar, the side panel and the status bar around the step", () => {
    render(
      <FirstRunShell step={1} total={4}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    expect(screen.getByRole("button", { name: "Career menu" })).toBeTruthy();
    expect(within(screen.getByRole("main")).getByText("The step card")).toBeTruthy();
    expect(screen.getByRole("contentinfo", { name: "Status" })).toBeTruthy();
  });

  it("marks where you are, and shows the career pages without opening them yet", () => {
    render(
      <FirstRunShell step={1} total={4}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    const panel = screen.getByRole("navigation", { name: "Main" });
    const current = within(panel).getByText("Get started · 2 of 4").closest(".home-nav-item");
    expect(current?.getAttribute("aria-current")).toBe("page");
    for (const name of ["Home", "Career History", "My Network", "My Docs", "My Tools", "Gallery", "Canvas"]) {
      const row = within(panel).getByText(name).closest(".home-nav-item");
      expect(row?.getAttribute("aria-disabled"), name).toBe("true");
      expect(row?.tagName, name).not.toBe("BUTTON");
      expect(row?.textContent, name).toBe(`${name}, available once first run is done`);
    }
  });

  it("shows the Relay without a menu to open, since there's nothing to publish yet", () => {
    render(
      <FirstRunShell step={0} total={4}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    const status = screen.getByRole("contentinfo", { name: "Status" });
    expect(within(status).queryByRole("button", { name: /^Relay/ })).toBeNull();
    expect(within(status).getByText("Saved on this computer")).toBeTruthy();
  });
});
