import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_LAYOUT, HOME_PANELS, fromPanelsState } from "./home-panels";
import { groupOf, openPanels } from "./workspace-layout";

describe("Home's layout", () => {
  it("starts as Home always has: Timeline and Next steps, then Schedule and Activity", () => {
    expect(DEFAULT_HOME_LAYOUT.columns.map((col) => col.groups.map((grp) => grp.tabs.join("+")))).toEqual([
      ["timeline", "steps"],
      ["schedule", "activity"],
    ]);
    expect(DEFAULT_HOME_LAYOUT.bottom).toBeNull();
    expect(DEFAULT_HOME_LAYOUT.filled).toBeNull();
    expect([...openPanels(DEFAULT_HOME_LAYOUT)].sort()).toEqual([...HOME_PANELS].sort());
  });

  it("turns the panels kept before layouts into a layout", () => {
    const layout = fromPanelsState({ folded: ["schedule"], closed: ["timeline"], filled: "activity" })!;
    expect(layout.columns.map((col) => col.groups.map((grp) => grp.tabs.join("+")))).toEqual([["steps"], ["schedule", "activity"]]);
    expect(groupOf(layout, "schedule")!.folded).toBe(true);
    expect(layout.filled).toBe("g-activity");
  });

  it("forgets a kept fill of a closed panel, and reads nothing usable as nothing", () => {
    expect(fromPanelsState({ closed: ["activity"], filled: "activity" })!.filled).toBeNull();
    expect(fromPanelsState("x")).toBeNull();
    expect(fromPanelsState(null)).toBeNull();
    expect(fromPanelsState([])).toBeNull();
  });
});
