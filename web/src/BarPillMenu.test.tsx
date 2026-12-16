import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BarPillMenu, type BarPillItem } from "./BarPillMenu";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function addItems(run = vi.fn()): BarPillItem[] {
  return [
    { label: "Job", run: () => run("job") },
    { label: "Internship", run: () => run("internship") },
    { label: "School", run: () => run("school") },
  ];
}

function renderAdd(props: Partial<Parameters<typeof BarPillMenu>[0]> = {}) {
  return render(<BarPillMenu name="Add" mark="+" label="Add" tone="plain" items={addItems()} {...props} />);
}

const pill = () => screen.getByRole("button", { name: "Add" }).closest(".bar-pill") as HTMLElement;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("a circle in the bar that opens into a menu button", () => {
  it("is a circle at rest and widens 150ms after the pointer arrives", () => {
    vi.useFakeTimers();
    renderAdd();
    expect(pill().dataset.wide).toBe("false");
    fireEvent.pointerEnter(pill(), { pointerType: "mouse" });
    advance(149);
    expect(pill().dataset.wide).toBe("false");
    advance(1);
    expect(pill().dataset.wide).toBe("true");
  });

  it("does not widen when the pointer only passes over", () => {
    vi.useFakeTimers();
    renderAdd();
    fireEvent.pointerEnter(pill(), { pointerType: "mouse" });
    advance(100);
    fireEvent.pointerLeave(pill(), { pointerType: "mouse" });
    expect(pill().dataset.wide).toBe("false");
    advance(500);
    expect(pill().dataset.wide).toBe("false");
  });

  it("holds wide for 150ms after the pointer leaves", () => {
    vi.useFakeTimers();
    renderAdd();
    fireEvent.pointerEnter(pill(), { pointerType: "mouse" });
    advance(150);
    fireEvent.pointerLeave(pill(), { pointerType: "mouse" });
    advance(149);
    expect(pill().dataset.wide).toBe("true");
    advance(1);
    expect(pill().dataset.wide).toBe("false");
  });

  it("does not widen for a touch", () => {
    vi.useFakeTimers();
    renderAdd();
    fireEvent.pointerEnter(pill(), { pointerType: "touch" });
    advance(500);
    expect(pill().dataset.wide).toBe("false");
  });

  it("widens at once on keyboard focus", () => {
    renderAdd();
    act(() => screen.getByRole("button", { name: "Add" }).focus());
    expect(pill().dataset.wide).toBe("true");
  });

  it("opens its menu on click and runs an item", () => {
    const run = vi.fn();
    renderAdd({ items: addItems(run) });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const menu = screen.getByRole("menu", { name: "Add" });
    const items = Array.from(menu.querySelectorAll("[role='menuitem']")).map((item) => item.textContent);
    expect(items).toEqual(["Job", "Internship", "School"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "School" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("school");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("stays wide while its menu is open", () => {
    vi.useFakeTimers();
    renderAdd();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.pointerLeave(pill(), { pointerType: "mouse" });
    advance(500);
    expect(pill().dataset.wide).toBe("true");
  });

  it("closes on Escape and returns focus to the circle", () => {
    renderAdd();
    const button = screen.getByRole("button", { name: "Add" });
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Job" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes on a click outside", () => {
    renderAdd();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("moves through items with the arrow keys", () => {
    renderAdd();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const job = screen.getByRole("menuitem", { name: "Job" });
    expect(document.activeElement).toBe(job);
    fireEvent.keyDown(job, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Internship" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "School" }));
  });

  it("shows a badge", () => {
    const { rerender } = renderAdd({ badge: 0 });
    expect(pill().querySelector(".bar-pill-badge")).toBeNull();
    rerender(<BarPillMenu name="Add" mark="+" label="Add" tone="plain" items={addItems()} badge={3} />);
    expect(pill().querySelector(".bar-pill-badge")?.textContent).toBe("3");
    rerender(<BarPillMenu name="Add" mark="+" label="Add" tone="plain" items={addItems()} badge={12} />);
    expect(pill().querySelector(".bar-pill-badge")?.textContent).toBe("9+");
  });

  it("opens when openRequest goes up", () => {
    const { rerender } = renderAdd({ openRequest: 0 });
    expect(screen.queryByRole("menu")).toBeNull();
    rerender(<BarPillMenu name="Add" mark="+" label="Add" tone="plain" items={addItems()} openRequest={1} />);
    expect(screen.getByRole("menu", { name: "Add" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Job" }));
  });

  it("names the button and gives it a tooltip", () => {
    render(<BarPillMenu name="Requests, 2 waiting on you" mark="Rq" label="Requests" tone="navy" badge={2} items={addItems()} />);
    const button = screen.getByRole("button", { name: "Requests, 2 waiting on you" });
    expect(button.getAttribute("title")).toBe("Requests, 2 waiting on you");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
  });

  it("hands focus back to the circle when Tab leaves the menu", () => {
    renderAdd();
    const button = screen.getByRole("button", { name: "Add" });
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Job" }), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
