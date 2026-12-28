import { describe, expect, it } from "vitest";
import {
  clearSize,
  closePanel,
  closedPanels,
  fillGroup,
  fillShares,
  besideInColumn,
  groupOf,
  moveTargets,
  openPanels,
  place,
  readLayout,
  resizeBottom,
  resizeColumns,
  resizePanel,
  restoreGroup,
  revealPanels,
  sameLayout,
  selectTab,
  setFill,
  setFold,
  shareColumn,
  showPanel,
  toggleBottom,
  toggleFold,
  type PanelGroup,
  type WorkspaceLayout,
} from "./workspace-layout";

type P = "timeline" | "steps" | "schedule" | "activity";
const ALL: readonly P[] = ["timeline", "steps", "schedule", "activity"];
const NAMES: Record<P, string> = { timeline: "Timeline", steps: "Next steps", schedule: "Schedule", activity: "Activity" };

const g = (id: string, tabs: P[], extra: Partial<PanelGroup<P>> = {}): PanelGroup<P> => ({ id, tabs, active: tabs[0], folded: false, ...extra });
function defaults(): WorkspaceLayout<P> {
  return {
    columns: [
      { id: "main", groups: [g("g-timeline", ["timeline"]), g("g-steps", ["steps"])] },
      { id: "side", groups: [g("g-schedule", ["schedule"]), g("g-activity", ["activity"])] },
    ],
    bottom: null,
    filled: null,
  };
}
function ids() {
  let n = 0;
  return () => `new-${++n}`;
}
const shape = (layout: WorkspaceLayout<P>) => ({
  columns: layout.columns.map((col) => col.groups.map((grp) => grp.tabs.join("+"))),
  bottom: layout.bottom ? layout.bottom.tabs.join("+") : null,
});

describe("place", () => {
  it("stacks a panel onto another group as a tab, active and unfolded", () => {
    const start = defaults();
    start.columns[1].groups[1].folded = true;
    const next = place(start, "schedule", { type: "tab", group: "g-activity" }, ids());
    expect(shape(next).columns).toEqual([["timeline", "steps"], ["activity+schedule"]]);
    const stack = groupOf(next, "schedule")!;
    expect(stack.active).toBe("schedule");
    expect(stack.folded).toBe(false);
  });

  it("splits a panel above or below another", () => {
    const next = place(defaults(), "activity", { type: "split", group: "g-timeline", where: "after" }, ids());
    expect(shape(next).columns).toEqual([["timeline", "activity", "steps"], ["schedule"]]);
    const before = place(defaults(), "activity", { type: "split", group: "g-timeline", where: "before" }, ids());
    expect(shape(before).columns).toEqual([["activity", "timeline", "steps"], ["schedule"]]);
  });

  it("makes a new column on the left or the right", () => {
    expect(shape(place(defaults(), "schedule", { type: "column", index: 0 }, ids())).columns).toEqual([["schedule"], ["timeline", "steps"], ["activity"]]);
    expect(shape(place(defaults(), "steps", { type: "column", index: 2 }, ids())).columns).toEqual([["timeline"], ["schedule", "activity"], ["steps"]]);
  });

  it("keeps a panel on the bottom strip, stacking it when the strip has one", () => {
    const one = place(defaults(), "timeline", { type: "bottom" }, ids());
    expect(shape(one)).toEqual({ columns: [["steps"], ["schedule", "activity"]], bottom: "timeline" });
    const two = place(one, "steps", { type: "bottom" }, ids());
    expect(shape(two)).toEqual({ columns: [["schedule", "activity"]], bottom: "timeline+steps" });
    expect(two.bottom!.active).toBe("steps");
  });

  it("changes nothing when a panel is dropped where it already is", () => {
    const start = defaults();
    expect(place(start, "schedule", { type: "split", group: "g-schedule", where: "before" }, ids())).toBe(start);
    expect(place(start, "schedule", { type: "split", group: "g-schedule", where: "after" }, ids())).toBe(start);
    expect(place(start, "schedule", { type: "tab", group: "g-schedule" }, ids())).toBe(start);
    const bottom = place(start, "timeline", { type: "bottom" }, ids());
    expect(place(bottom, "timeline", { type: "bottom" }, ids())).toBe(bottom);
  });

  it("only makes a stacked panel active when it is dropped on its own stack", () => {
    const stack = place(defaults(), "schedule", { type: "tab", group: "g-activity" }, ids());
    const back = place(stack, "activity", { type: "tab", group: "g-activity" }, ids());
    expect(shape(back)).toEqual(shape(stack));
    expect(groupOf(back, "activity")!.active).toBe("activity");
  });

  it("drops an emptied column, but always keeps one", () => {
    const one = place(defaults(), "steps", { type: "tab", group: "g-schedule" }, ids());
    const moved = place(one, "timeline", { type: "tab", group: "g-schedule" }, ids());
    expect(moved.columns).toHaveLength(1);
    const alone = closePanel(closePanel(moved, "activity"), "timeline");
    const none = closePanel(closePanel(alone, "steps"), "schedule");
    expect(none.columns).toHaveLength(1);
    expect(openPanels(none)).toEqual([]);
  });

  it("never changes the layout it was given", () => {
    const start = defaults();
    const copy = JSON.stringify(start);
    place(start, "schedule", { type: "tab", group: "g-activity" }, ids());
    place(start, "timeline", { type: "bottom" }, ids());
    closePanel(start, "steps");
    expect(JSON.stringify(start)).toBe(copy);
  });
});

describe("closing, showing, folding and filling", () => {
  it("closes a panel and its emptied group; a stack keeps its other tabs", () => {
    expect(shape(closePanel(defaults(), "steps")).columns).toEqual([["timeline"], ["schedule", "activity"]]);
    const stack = place(defaults(), "schedule", { type: "tab", group: "g-activity" }, ids());
    const left = closePanel(stack, "schedule");
    expect(shape(left).columns).toEqual([["timeline", "steps"], ["activity"]]);
    expect(groupOf(left, "activity")!.active).toBe("activity");
  });

  it("ends the fill when the filled panel closes, and moves it with its stack", () => {
    const filled = fillGroup(defaults(), "g-schedule");
    expect(closePanel(filled, "schedule").filled).toBeNull();
    expect(place(filled, "schedule", { type: "tab", group: "g-activity" }, ids()).filled).toBe("g-activity");
    expect(fillGroup(filled, null).filled).toBeNull();
  });

  it("shows a closed panel at the end of its default column, or of the last column", () => {
    const closed = closePanel(defaults(), "schedule");
    expect(closedPanels(closed, ALL)).toEqual(["schedule"]);
    expect(shape(showPanel(closed, "schedule", defaults(), ids())).columns).toEqual([["timeline", "steps"], ["activity", "schedule"]]);
    const sideGone = closePanel(closed, "activity");
    expect(shape(showPanel(sideGone, "schedule", defaults(), ids())).columns).toEqual([["timeline", "steps", "schedule"]]);
    const open = defaults();
    expect(showPanel(open, "schedule", defaults(), ids())).toBe(open);
  });

  it("showing a closed panel while another fills the space brings the others back, so it is seen", () => {
    const state = fillGroup(closePanel(defaults(), "activity"), "g-schedule");
    const shown = showPanel(state, "activity", defaults(), ids());
    expect(shown.filled).toBeNull();
    expect(shape(shown).columns).toEqual([["timeline", "steps"], ["schedule", "activity"]]);
  });

  it("restoring a group that no longer fills the space leaves the newer choice", () => {
    const activity = fillGroup(defaults(), "g-activity");
    expect(restoreGroup(activity, "g-schedule")).toBe(activity);
    expect(restoreGroup(activity, "g-activity").filled).toBeNull();
  });

  it("folds or unfolds as asked, whatever was kept", () => {
    const folded = setFold(defaults(), "g-steps", true);
    expect(groupOf(folded, "steps")!.folded).toBe(true);
    expect(setFold(folded, "g-steps", true)).toBe(folded);
    expect(groupOf(setFold(folded, "g-steps", false), "steps")!.folded).toBe(false);
    const open = defaults();
    expect(setFold(open, "g-steps", false)).toBe(open);
    expect(setFold(open, "nowhere", true)).toBe(open);
  });

  it("reveals panels for showing: opened, unfolded, the tab on top, nothing filling; the same object when nothing hides them", () => {
    const stack = place(defaults(), "schedule", { type: "tab", group: "g-activity" }, ids());
    const kept = fillGroup(toggleFold(closePanel(selectTab(stack, "g-activity", "activity"), "timeline"), "g-activity"), "g-steps");
    const before = JSON.stringify(kept);
    const shown = revealPanels(kept, ["timeline", "schedule"], defaults());
    expect(shown.filled).toBeNull();
    expect(groupOf(shown, "timeline")).not.toBeNull();
    expect(groupOf(shown, "schedule")!.folded).toBe(false);
    expect(groupOf(shown, "schedule")!.active).toBe("schedule");
    expect(JSON.stringify(kept)).toBe(before);
    const open = toggleFold(defaults(), "g-activity");
    expect(revealPanels(open, ["timeline", "schedule"], defaults())).toBe(open);
  });

  it("reveals two panels stacked together side by side, so each is seen", () => {
    const stack = place(defaults(), "timeline", { type: "tab", group: "g-schedule" }, ids());
    const shown = revealPanels(stack, ["timeline", "schedule"], defaults());
    expect(groupOf(shown, "timeline")!.active).toBe("timeline");
    expect(groupOf(shown, "schedule")!.active).toBe("schedule");
    expect(groupOf(shown, "timeline")).not.toBe(groupOf(shown, "schedule"));
    const onBottom = place(place(defaults(), "timeline", { type: "bottom" }, ids()), "schedule", { type: "bottom" }, ids());
    const fromBottom = revealPanels(onBottom, ["timeline", "schedule"], defaults());
    expect(groupOf(fromBottom, "timeline")!.active).toBe("timeline");
    expect(groupOf(fromBottom, "schedule")!.active).toBe("schedule");
  });

  it("folds one group and picks a tab without touching the others", () => {
    const folded = toggleFold(defaults(), "g-schedule");
    expect(groupOf(folded, "schedule")!.folded).toBe(true);
    expect(groupOf(folded, "activity")!.folded).toBe(false);
    expect(groupOf(toggleFold(folded, "g-schedule"), "schedule")!.folded).toBe(false);
    const stack = place(defaults(), "schedule", { type: "tab", group: "g-activity" }, ids());
    expect(groupOf(selectTab(stack, "g-activity", "activity"), "schedule")!.active).toBe("activity");
  });
});

describe("moveTargets", () => {
  it("lists every place a panel can go, by name, leaving out where it is", () => {
    expect(moveTargets(defaults(), "schedule", NAMES).map((t) => t.label)).toEqual([
      "Stack with Timeline",
      "Above Timeline",
      "Below Timeline",
      "Stack with Next steps",
      "Above Next steps",
      "Below Next steps",
      "Stack with Activity",
      "Above Activity",
      "Below Activity",
      "New column on the left",
      "New column on the right",
      "Bottom strip",
    ]);
  });

  it("offers a stack by every tab's name and leaves out a bottom strip the panel is on", () => {
    const stack = place(defaults(), "steps", { type: "tab", group: "g-activity" }, ids());
    const bottom = place(stack, "timeline", { type: "bottom" }, ids());
    const labels = moveTargets(bottom, "timeline", NAMES).map((t) => t.label);
    expect(labels).toContain("Stack with Activity, Next steps");
    expect(labels).not.toContain("Bottom strip");
  });
  it("offers new columns to a bottom-strip panel when the one column holds one group", () => {
    const one = place(closePanel(closePanel(defaults(), "steps"), "activity"), "schedule", { type: "bottom" }, ids());
    expect(one.columns).toHaveLength(1);
    expect(one.columns[0].groups).toHaveLength(1);
    const labels = moveTargets(one, "schedule", NAMES).map((t) => t.label);
    expect(labels).toContain("New column on the left");
    expect(labels).toContain("New column on the right");
  });
});

describe("readLayout", () => {
  it("falls back to the defaults for anything that isn't a layout", () => {
    for (const raw of [null, "x", 3, [], {}, { columns: [] }]) expect(shape(readLayout(raw, ALL, defaults()))).toEqual(shape(defaults()));
  });

  it("drops unknown panels, keeps a repeated panel's first place, and mends active and filled", () => {
    const raw = {
      columns: [
        { id: "a", groups: [{ id: "x", tabs: ["timeline", "map", "steps"], active: "map", folded: true }] },
        { id: "b", groups: [{ id: "y", tabs: ["steps", "schedule"], active: "steps" }] },
      ],
      bottom: { id: "z", tabs: ["nothing"], active: "nothing" },
      filled: "gone",
    };
    const layout = readLayout(raw, ALL, defaults());
    expect(shape(layout)).toEqual({ columns: [["timeline+steps"], ["schedule"]], bottom: null });
    expect(groupOf(layout, "timeline")).toMatchObject({ id: "x", active: "timeline", folded: true });
    expect(groupOf(layout, "schedule")!.active).toBe("schedule");
    expect(layout.filled).toBeNull();
  });
});

describe("sameLayout", () => {
  it("tells layouts apart by what shows, not by how they were made", () => {
    expect(sameLayout(defaults(), defaults())).toBe(true);
    expect(sameLayout(defaults(), toggleFold(defaults(), "g-steps"))).toBe(false);
    expect(sameLayout(defaults(), fillGroup(defaults(), "g-steps"))).toBe(false);
    const back = showPanel(closePanel(defaults(), "activity"), "activity", defaults(), ids());
    expect(sameLayout(defaults(), back)).toBe(true);
  });
});

describe("a lone panel at its own column's edge", () => {
  it("changes nothing", () => {
    const start = closePanel(defaults(), "schedule");
    expect(place(start, "activity", { type: "column", index: 1 }, ids())).toBe(start);
    expect(place(start, "activity", { type: "column", index: 2 }, ids())).toBe(start);
    expect(shape(place(start, "activity", { type: "column", index: 0 }, ids())).columns).toEqual([["activity"], ["timeline", "steps"]]);
  });
});

describe("Sizes", () => {
  it("widens the side column as its gap moves left, and keeps both columns at least 240px", () => {
    const start = defaults();
    const wider = resizeColumns(start, "main", "side", "main", { left: 600, right: 360 }, -40);
    expect(wider.columns[1].width).toBe(400);
    expect(wider.columns[0].width).toBeUndefined();
    expect(start.columns[1].width).toBeUndefined();
    expect(resizeColumns(start, "main", "side", "main", { left: 600, right: 360 }, 500).columns[1].width).toBe(240);
    expect(resizeColumns(start, "main", "side", "main", { left: 600, right: 360 }, -900).columns[1].width).toBe(720);
  });

  it("gives the width to the left column when the right one is the wide one", () => {
    const start = defaults();
    const next = resizeColumns(start, "main", "side", "side", { left: 300, right: 600 }, 20);
    expect(next.columns[0].width).toBe(320);
    expect(next.columns[1].width).toBeUndefined();
  });

  it("sets a panel's height, never under 80px", () => {
    const start = defaults();
    expect(groupOf(resizePanel(start, "g-schedule", 312.4), "schedule")!.size).toBe(312);
    expect(groupOf(resizePanel(start, "g-schedule", 10), "schedule")!.size).toBe(80);
    expect(resizePanel(start, "nope", 300)).toBe(start);
  });

  it("moves share between two panels in Fill, each keeping 80px", () => {
    const start = setFill(defaults(), true);
    const next = shareColumn(start, "g-schedule", "g-activity", { a: 300, b: 300 }, 100);
    const a = groupOf(next, "schedule")!.grow!;
    const b = groupOf(next, "activity")!.grow!;
    expect(a / (a + b)).toBeCloseTo(400 / 600);
    const most = shareColumn(start, "g-schedule", "g-activity", { a: 300, b: 300 }, 1000);
    const ma = groupOf(most, "schedule")!.grow!;
    const mb = groupOf(most, "activity")!.grow!;
    expect(ma / (ma + mb)).toBeCloseTo(520 / 600);
  });

  it("keeps the bottom strip between 80 and 460px", () => {
    const start = place(defaults(), "activity", { type: "bottom" }, ids());
    expect(resizeBottom(start, 50).bottom!.size).toBe(80);
    expect(resizeBottom(start, 999).bottom!.size).toBe(460);
    expect(resizeBottom(defaults(), 200).bottom).toBeNull();
  });

  it("clears a width, or a panel's height and share", () => {
    const sized = resizePanel(resizeColumns(defaults(), "main", "side", "main", { left: 600, right: 360 }, -40), "g-schedule", 300);
    expect(clearSize(sized, { column: "side" }).columns[1].width).toBeUndefined();
    const cleared = clearSize(sized, { group: "g-schedule" });
    expect(groupOf(cleared, "schedule")!.size).toBeUndefined();
    expect(clearSize(defaults(), { group: "g-schedule" })).toEqual(defaults());
  });

  it("switches Fill on and off, and Fit is the default", () => {
    const start = defaults();
    expect(setFill(start, false)).toBe(start);
    expect(setFill(start, true).fill).toBe(true);
    expect(setFill(setFill(start, true), false).fill).toBeUndefined();
  });

  it("keeps sizes through other changes, and a moved panel starts with none", () => {
    const sized = resizePanel(resizeColumns(defaults(), "main", "side", "main", { left: 600, right: 360 }, -40), "g-schedule", 300);
    const folded = toggleFold(sized, "g-timeline");
    expect(folded.columns[1].width).toBe(400);
    expect(groupOf(folded, "schedule")!.size).toBe(300);
    const moved = place(sized, "schedule", { type: "split", group: "g-timeline", where: "after" }, ids());
    expect(groupOf(moved, "schedule")!.size).toBeUndefined();
    const stacked = place(sized, "activity", { type: "tab", group: "g-schedule" }, ids());
    expect(groupOf(stacked, "activity")!.size).toBe(300);
    expect(setFill(sized, true).columns[1].width).toBe(400);
  });

  it("reads sizes it can trust and drops the rest", () => {
    const raw = {
      columns: [
        { id: "main", width: 100, groups: [{ id: "a", tabs: ["timeline"], active: "timeline", size: "tall" }] },
        { id: "side", width: 380, groups: [{ id: "b", tabs: ["schedule"], active: "schedule", size: 250, grow: 0 }, { id: "c", tabs: ["activity"], active: "activity", grow: 2 }] },
      ],
      bottom: { id: "d", tabs: ["steps"], active: "steps", size: 9000 },
      filled: null,
      fill: "yes",
    };
    const read = readLayout(raw, ALL, defaults());
    expect(read.columns[0].width).toBeUndefined();
    expect(read.columns[1].width).toBe(380);
    expect(groupOf(read, "timeline")!.size).toBeUndefined();
    expect(groupOf(read, "schedule")!.size).toBe(250);
    expect(groupOf(read, "schedule")!.grow).toBeUndefined();
    expect(groupOf(read, "activity")!.grow).toBe(2);
    expect(read.bottom!.size).toBe(460);
    expect(read.fill).toBeUndefined();
    expect(readLayout({ ...raw, fill: true }, ALL, defaults()).fill).toBe(true);
  });

  it("tells layouts with different sizes apart", () => {
    const start = defaults();
    expect(sameLayout(start, resizePanel(start, "g-schedule", 300))).toBe(false);
    expect(sameLayout(start, resizeColumns(start, "main", "side", "main", { left: 600, right: 360 }, -40))).toBe(false);
    expect(sameLayout(start, setFill(start, true))).toBe(false);
    expect(sameLayout(start, clearSize(resizePanel(start, "g-schedule", 300), { group: "g-schedule" }))).toBe(true);
  });
});

describe("Review fixes for sizes", () => {
  it("clears only the size the page is using: the height in Fit, the share in Fill", () => {
    const both = shareColumn(setFill(resizePanel(defaults(), "g-schedule", 300), true), "g-schedule", "g-activity", { a: 300, b: 300 }, 50);
    const noShare = clearSize(both, { group: "g-schedule" }, "grow");
    expect(groupOf(noShare, "schedule")!.size).toBe(300);
    expect(groupOf(noShare, "schedule")!.grow).toBeUndefined();
    const noHeight = clearSize(both, { group: "g-schedule" }, "size");
    expect(groupOf(noHeight, "schedule")!.size).toBeUndefined();
    expect(groupOf(noHeight, "schedule")!.grow).toBeDefined();
  });
});

describe("Hiding the bottom strip", () => {
  const withBottom = () => place(defaults(), "activity", { type: "bottom" }, ids());

  it("hides and shows the strip, keeping its panels, and does nothing with no strip", () => {
    const start = withBottom();
    const hidden = toggleBottom(start);
    expect(hidden.bottomHidden).toBe(true);
    expect(hidden.bottom!.tabs).toEqual(["activity"]);
    expect(closedPanels(hidden, ALL)).toEqual([]);
    expect(toggleBottom(hidden).bottomHidden).toBeUndefined();
    expect(toggleBottom(defaults())).toEqual(defaults());
  });

  it("ends a fill on the strip when it hides", () => {
    const start = fillGroup(withBottom(), withBottom().bottom!.id);
    expect(toggleBottom(start).filled).toBeNull();
  });

  it("shows the strip when a panel is moved onto it", () => {
    const hidden = toggleBottom(withBottom());
    expect(place(hidden, "schedule", { type: "bottom" }, ids()).bottomHidden).toBeUndefined();
  });

  it("forgets the hidden strip once nothing is on it", () => {
    const hidden = toggleBottom(withBottom());
    expect(closePanel(hidden, "activity").bottomHidden).toBeUndefined();
  });

  it("reads it back, and tells hidden from shown", () => {
    const hidden = toggleBottom(withBottom());
    expect(readLayout(JSON.parse(JSON.stringify(hidden)), ALL, defaults()).bottomHidden).toBe(true);
    expect(readLayout({ ...defaults(), bottomHidden: true }, ALL, defaults()).bottomHidden).toBeUndefined();
    expect(sameLayout(hidden, withBottom())).toBe(false);
  });
});

describe("Review fixes for sizes, second round", () => {
  it("keeps a dragged column at 4000px at most, as it is read back", () => {
    const next = resizeColumns(defaults(), "main", "side", "main", { left: 2600, right: 2600 }, -3000);
    expect(next.columns[1].width).toBe(4000);
  });

  it("resizes the bottom strip only while it still holds the group the gap belongs to", () => {
    const start = place(defaults(), "activity", { type: "bottom" }, () => "g-bottom");
    expect(resizeBottom(start, 200, "g-bottom").bottom!.size).toBe(200);
    expect(resizeBottom(start, 200, "g-other")).toBe(start);
  });

  it("shares a column's room among its open panels in the same proportions, adding up to the whole", () => {
    const shares = fillShares([g("a", ["schedule"], { grow: 0.2667 }), g("b", ["activity"], { folded: true, grow: 1.7333 })]);
    expect(shares.get("a")).toBeCloseTo(1);
    expect(shares.has("b")).toBe(false);
    const two = fillShares([g("a", ["schedule"], { grow: 0.5 }), g("b", ["activity"], { grow: 0.25 }), g("c", ["steps"])]);
    expect(two.get("a")! / two.get("b")!).toBeCloseTo(2);
    expect(two.get("a")! + two.get("b")! + two.get("c")!).toBeCloseTo(3);
    expect(fillShares([g("a", ["schedule"]), g("b", ["activity"])]).size).toBe(0);
  });
});

describe("Shares between panels side by side", () => {
  const between = (): WorkspaceLayout<P> => ({
    columns: [
      { id: "main", groups: [g("g-timeline", ["timeline"])] },
      { id: "side", groups: [g("g-schedule", ["schedule"]), g("g-steps", ["steps"]), g("g-activity", ["activity"])] },
    ],
    bottom: null,
    filled: null,
  });

  it("tells panels next to each other in a column from ones with another between", () => {
    expect(besideInColumn(defaults(), "g-schedule", "g-activity")).toBe(true);
    expect(besideInColumn(between(), "g-schedule", "g-activity")).toBe(false);
    expect(besideInColumn(defaults(), "g-steps", "g-schedule")).toBe(false);
  });

  it("changes no share between panels that are no longer next to each other", () => {
    const start = between();
    expect(shareColumn(start, "g-schedule", "g-activity", { a: 300, b: 300 }, 40)).toBe(start);
  });
});

describe("The tour and a hidden bottom strip", () => {
  it("shows a hidden strip for a panel the tour points at, without changing what is kept", () => {
    const hidden = toggleBottom(place(defaults(), "schedule", { type: "bottom" }, ids()));
    const shown = revealPanels(hidden, ["timeline", "schedule"], defaults());
    expect(shown.bottomHidden).toBeUndefined();
    expect(hidden.bottomHidden).toBe(true);
    const other = toggleBottom(place(defaults(), "activity", { type: "bottom" }, ids()));
    expect(revealPanels(other, ["timeline", "schedule"], defaults())).toBe(other);
  });
});
