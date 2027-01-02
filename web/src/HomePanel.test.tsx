import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePanel, fillGroup, groupOf, toggleFold } from "@core/workspace-layout";
import { HomePanel } from "./HomePanel";
import { useHomeLayout } from "./home-panels-store";

function Harness({ onClose }: { onClose?: () => void }) {
  const { layout, change } = useHomeLayout();
  const group = groupOf(layout, "schedule");
  return (
    <HomePanel
      title="Schedule"
      panel={{
        id: "schedule",
        folded: group?.folded ?? false,
        filled: layout.filled === "g-schedule",
        onFold: () => change((s) => toggleFold(s, "g-schedule")),
        onFill: () => change((s) => fillGroup(s, s.filled === "g-schedule" ? null : "g-schedule")),
        onClose: () => {
          onClose?.();
          change((s) => closePanel(s, "schedule"));
        },
      }}
    >
      <p>Body text</p>
      <input type="search" aria-label="Search inside" />
    </HomePanel>
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

describe("HomePanel", () => {
  it("folds, and stays folded the next time", async () => {
    render(<Harness />);
    const fold = screen.getByRole("button", { name: "Fold Schedule" });
    await userEvent.setup().click(fold);
    expect(screen.queryByText("Body text")).toBeNull();
    expect(screen.getByRole("button", { name: "Unfold Schedule" }).getAttribute("aria-expanded")).toBe("false");
    expect(window.localStorage.getItem("docier:workspace:home")).toContain("\"folded\":true");
    cleanup();
    render(<Harness />);
    expect(screen.queryByText("Body text")).toBeNull();
  });

  it("fills the space, and Escape restores it", async () => {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Fill the space with Schedule" }));
    expect(screen.getByRole("button", { name: "Restore Schedule" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Fill the space with Schedule" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("leaves Escape to a search box inside it", async () => {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Fill the space with Schedule" }));
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Search inside" }), { key: "Escape" });
    expect(screen.getByRole("button", { name: "Restore Schedule" })).toBeTruthy();
  });

  it("fills on a double-click of its title", () => {
    render(<Harness />);
    fireEvent.doubleClick(screen.getByRole("heading", { name: "Schedule" }));
    expect(screen.getByRole("button", { name: "Restore Schedule" })).toBeTruthy();
  });

  it("closes", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Close Schedule" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("starts unfolded when what was kept can't be read", () => {
    window.localStorage.setItem("docier:workspace:home", "{bad");
    render(<Harness />);
    expect(screen.getByText("Body text")).toBeTruthy();
  });

  it("shows only its title and tools outside Home", () => {
    render(
      <HomePanel title="Next steps" tools={<button type="button">Show all</button>}>
        <p>Rows</p>
      </HomePanel>,
    );
    expect(screen.getByRole("button", { name: "Show all" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Fold|Close|Fill/ })).toBeNull();
  });
});
