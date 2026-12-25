import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOME_PANELS,
  closePanel,
  fillPanel,
  isChanged,
  readHomePanels,
  restorePanel,
  revealPanels,
  setFold,
  showPanel,
  toggleFold,
} from "./home-panels";

describe("Home's panels", () => {
  it("reads nothing usable as the default", () => {
    expect(readHomePanels("x")).toEqual(DEFAULT_HOME_PANELS);
    expect(readHomePanels(null)).toEqual(DEFAULT_HOME_PANELS);
    expect(readHomePanels({ folded: ["nope", 3] })).toEqual(DEFAULT_HOME_PANELS);
  });

  it("keeps known panels once each", () => {
    expect(readHomePanels({ folded: ["schedule", "schedule"], closed: ["activity"], filled: "timeline" })).toEqual({
      folded: ["schedule"],
      closed: ["activity"],
      filled: "timeline",
    });
    expect(readHomePanels({ filled: "nope" }).filled).toBeNull();
  });

  it("folds and unfolds", () => {
    const once = toggleFold(DEFAULT_HOME_PANELS, "steps");
    expect(once.folded).toEqual(["steps"]);
    expect(toggleFold(once, "steps").folded).toEqual([]);
    expect(DEFAULT_HOME_PANELS.folded).toEqual([]);
  });

  it("filling a folded panel unfolds it, and null restores", () => {
    const filled = fillPanel({ ...DEFAULT_HOME_PANELS, folded: ["activity"] }, "activity");
    expect(filled).toEqual({ folded: [], closed: [], filled: "activity" });
    expect(fillPanel(filled, null).filled).toBeNull();
  });

  it("restoring a panel that no longer fills the space leaves the newer choice", () => {
    const activity = fillPanel(DEFAULT_HOME_PANELS, "activity");
    expect(restorePanel(activity, "schedule")).toBe(activity);
    expect(restorePanel(activity, "activity").filled).toBeNull();
  });

  it("folds or unfolds as asked, whatever was kept", () => {
    const folded = setFold(DEFAULT_HOME_PANELS, "steps", true);
    expect(folded.folded).toEqual(["steps"]);
    expect(setFold(folded, "steps", true)).toBe(folded);
    expect(setFold(folded, "steps", false).folded).toEqual([]);
    expect(setFold(DEFAULT_HOME_PANELS, "steps", false)).toBe(DEFAULT_HOME_PANELS);
  });

  it("closing the filled panel restores the layout", () => {
    expect(closePanel({ ...DEFAULT_HOME_PANELS, filled: "schedule" }, "schedule")).toEqual({
      folded: [],
      closed: ["schedule"],
      filled: null,
    });
  });

  it("shows a closed panel again", () => {
    expect(showPanel(closePanel(DEFAULT_HOME_PANELS, "activity"), "activity").closed).toEqual([]);
  });

  it("showing a closed panel while another fills the space brings the others back", () => {
    const state = fillPanel(closePanel(DEFAULT_HOME_PANELS, "activity"), "schedule");
    expect(showPanel(state, "activity")).toEqual({ folded: [], closed: [], filled: null });
  });

  it("knows when anything differs from the default", () => {
    expect(isChanged(DEFAULT_HOME_PANELS)).toBe(false);
    expect(isChanged(toggleFold(DEFAULT_HOME_PANELS, "timeline"))).toBe(true);
  });

  it("reveals panels for showing: opened, unfolded, nothing filling; the same object when nothing hides them", () => {
    const kept = { folded: ["schedule" as const, "activity" as const], closed: ["timeline" as const], filled: "activity" as const };
    expect(revealPanels(kept, ["timeline", "schedule"])).toEqual({ folded: ["activity"], closed: [], filled: null });
    expect(kept).toEqual({ folded: ["schedule", "activity"], closed: ["timeline"], filled: "activity" });
    const open = { folded: ["activity" as const], closed: ["steps" as const], filled: null };
    expect(revealPanels(open, ["timeline", "schedule"])).toBe(open);
  });
});
