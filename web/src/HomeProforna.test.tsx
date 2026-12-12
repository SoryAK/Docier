import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkMapRole } from "@core/work-map";
import { StoryOffers, useFloatingBox } from "./HomeProforna";

const realSize = { width: window.innerWidth, height: window.innerHeight };
const setWindow = (width: number, height: number) => {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
};
afterEach(() => setWindow(realSize.width, realSize.height));

describe("the popped-out chat", () => {
  it("opens inside the window even if the window shrank while it was docked", () => {
    setWindow(1600, 900);
    const { result, rerender } = renderHook(({ active }) => useFloatingBox(active, null, null, () => {}, () => {}), {
      initialProps: { active: false },
    });
    // Resized while docked (no resize listener runs then), then popped out.
    setWindow(1000, 600);
    rerender({ active: true });
    const { left, top, width, height } = result.current.style;
    expect(left + width).toBeLessThanOrEqual(1000);
    expect(top + height).toBeLessThanOrEqual(600);
  });
});

describe("a story request in chat", () => {
  const roles = [
    {
      id: "r1",
      title: "Support lead",
      organization: "Acme",
      achievements: ["Fixed the cracking hinge on the lid"],
      achievementIds: ["a1"],
      achievementTitles: ["Fixed the cracking hinge"],
    },
  ] as unknown as WorkMapRole[];

  it("offers to open the story editor for a match", async () => {
    const onOpen = vi.fn();
    render(<StoryOffers text="help me turn the hinge fix into a story" roles={roles} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "Open story editor: Fixed the cracking hinge \u00b7 Support lead at Acme" }));
    expect(onOpen).toHaveBeenCalledWith({
      roleId: "r1",
      achievementId: "a1",
      label: "Fixed the cracking hinge \u00b7 Support lead at Acme",
    });
  });

  it("shows nothing when nothing matches", () => {
    const { container } = render(<StoryOffers text="a story about the weather" roles={roles} onOpen={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
});
