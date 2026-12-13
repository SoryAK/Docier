import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FirstRunShell } from "./FirstRunShell";
import { stubBrowser, useRealApp } from "./test/app-fetch";

// The status bar asks the server for the Relay and notices.
let server: ReturnType<typeof useRealApp>;
beforeEach(() => {
  stubBrowser();
  server = useRealApp();
});
afterEach(() => {
  cleanup();
  server.close();
});

const NOBODY = { name: "", headline: "", photoSrc: null };

describe("first run inside Home's frame", () => {
  it("keeps the top bar, the side panel and the status bar around the step", () => {
    render(
      <FirstRunShell step={1} total={4} stepLabel="Model" account={NOBODY}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    expect(screen.getByRole("button", { name: "Career menu" })).toBeTruthy();
    expect(within(screen.getByRole("main")).getByText("The step card")).toBeTruthy();
    expect(screen.getByRole("contentinfo", { name: "Status" })).toBeTruthy();
  });

  it("marks where you are, and shows the career pages without opening them yet", () => {
    render(
      <FirstRunShell step={1} total={4} stepLabel="Model" account={NOBODY}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    const panel = screen.getByRole("navigation", { name: "Main" });
    expect(within(panel).getByRole("heading", { name: "Get started" })).toBeTruthy();
    const current = within(panel).getByText("Model · 2 of 4").closest(".home-nav-item");
    expect(current?.getAttribute("aria-current")).toBe("page");
    expect(within(panel).getByText("Your pages open when you finish.")).toBeTruthy();
    for (const name of ["Home", "Career History", "My Network", "My Docs", "My Tools", "Gallery", "Canvas"]) {
      const row = within(panel).getByText(name).closest(".home-nav-item");
      expect(row?.getAttribute("aria-disabled"), name).toBe("true");
      expect(row?.tagName, name).not.toBe("BUTTON");
      expect(row?.textContent, name).toBe(`${name}, available once first run is done`);
    }
  });

  it("shows the Relay dimmed, since there's nothing to publish yet", () => {
    render(
      <FirstRunShell step={0} total={4} stepLabel="Profile" account={NOBODY}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    const status = screen.getByRole("contentinfo", { name: "Status" });
    const relay = within(status).getByRole("button", { name: /^Relay/ });
    expect(relay.getAttribute("aria-disabled")).toBe("true");
    expect(relay.getAttribute("title")).toBe("Available once first run is done");
    // Nothing is saved until first run is done, and there's nothing to back up yet.
    expect(within(status).queryByText("Saved on this computer")).toBeNull();
    expect(within(status).queryByText(/^Backup/)).toBeNull();
  });

  it("folds the side panel to icons and back", async () => {
    const user = userEvent.setup();
    render(
      <FirstRunShell step={0} total={4} stepLabel="Profile" account={NOBODY}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    await user.click(screen.getByRole("button", { name: "Collapse menu" }));
    expect(document.querySelector(".home-sheet")?.classList.contains("is-left-closed")).toBe(true);
    expect(screen.getByRole("navigation", { name: "Main" }).classList.contains("is-collapsed")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Expand menu" }));
    expect(document.querySelector(".home-sheet")?.classList.contains("is-left-closed")).toBe(false);
  });

  it("shows your photo and name at the foot of the side panel before anything is filled in", () => {
    render(
      <FirstRunShell step={0} total={4} stepLabel="Profile" account={NOBODY}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    const panel = screen.getByRole("navigation", { name: "Main" });
    const account = within(panel).getByRole("button", { name: /^Your name/ });
    expect(account.getAttribute("aria-disabled")).toBe("true");
    expect(account.querySelector(".home-user-photo")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Settings" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("shows the name, headline and initials as they're entered", () => {
    render(
      <FirstRunShell step={0} total={4} stepLabel="Profile" account={{ name: "Avery Lee", headline: "Electrician", photoSrc: null }}>
        <p>The step card</p>
      </FirstRunShell>,
    );
    const account = screen.getByRole("button", { name: /^Avery Lee, Electrician/ });
    expect(account.textContent).toContain("AL");
    expect(account.textContent).toContain("Electrician");
  });
});
