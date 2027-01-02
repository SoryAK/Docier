import { describe, expect, it } from "vitest";
import { place, type PanelGroup, type WorkspaceLayout } from "./workspace-layout";
import { addSaved, checkName, layoutName, readSaved, removeSaved, renameSaved, replaceSaved, type SavedLayout } from "./workspace-saved";

type P = "timeline" | "steps" | "schedule" | "activity";
const ALL: readonly P[] = ["timeline", "steps", "schedule", "activity"];
const g = (id: string, tabs: P[]): PanelGroup<P> => ({ id, tabs, active: tabs[0], folded: false });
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
const moved = () => place(defaults(), "activity", { type: "bottom" }, () => "new-1");
const ids = () => {
  let n = 0;
  return () => `saved-${++n}`;
};

describe("Saved layouts", () => {
  it("checks a name: trimmed, required, at most 60 characters, and not taken", () => {
    const list: SavedLayout<P>[] = [{ id: "a", name: "Planning", layout: moved() }];
    expect(checkName(list, "  Week  ")).toEqual({ ok: true, name: "Week" });
    expect(checkName(list, "   ")).toEqual({ ok: false, error: "name-required" });
    expect(checkName(list, "x".repeat(61))).toEqual({ ok: false, error: "name-too-long" });
    expect(checkName(list, "planning")).toEqual({ ok: false, error: "name-taken" });
    expect(checkName(list, "DEFAULT")).toEqual({ ok: false, error: "name-default" });
    expect(checkName(list, "Planning", "a")).toEqual({ ok: true, name: "Planning" });
  });

  it("adds, renames, replaces and removes", () => {
    const added = addSaved([], "Planning", moved(), ids());
    if (!added.ok) throw new Error(added.error);
    expect(added.list).toEqual([{ id: "saved-1", name: "Planning", layout: moved() }]);
    expect(addSaved(added.list, "planning", defaults(), ids())).toEqual({ ok: false, error: "name-taken" });

    const renamed = renameSaved(added.list, "saved-1", "Week");
    if (!renamed.ok) throw new Error(renamed.error);
    expect(renamed.list[0].name).toBe("Week");
    expect(renameSaved(added.list, "nope", "Week")).toEqual({ ok: false, error: "not-found" });

    const replaced = replaceSaved(renamed.list, "saved-1", defaults());
    if (!replaced.ok) throw new Error(replaced.error);
    expect(replaced.list[0].layout).toEqual(defaults());

    expect(removeSaved(replaced.list, "saved-1")).toEqual([]);
  });

  it("keeps a copy, so changing the page later doesn't change what was saved", () => {
    const layout = moved();
    const added = addSaved([], "Planning", layout, ids());
    if (!added.ok) throw new Error(added.error);
    layout.columns[0].groups[0].folded = true;
    expect(added.list[0].layout.columns[0].groups[0].folded).toBe(false);
  });

  it("reads what was kept safely: broken entries go and the rest stay", () => {
    const raw = [
      { id: "a", name: "Planning", layout: { ...moved(), columns: [{ id: "main", groups: [{ id: "x", tabs: ["timeline", "map"], active: "map" }] }] } },
      { id: "b", name: "", layout: defaults() },
      "junk",
      { id: "c", name: "Week", layout: null },
      { id: "a", name: "Again", layout: defaults() },
      { id: "d", name: "planning", layout: defaults() },
    ];
    const read = readSaved(raw, ALL, defaults());
    expect(read.map((item) => [item.id, item.name])).toEqual([["a", "Planning"]]);
    expect(read[0].layout.columns[0].groups[0].tabs).toEqual(["timeline"]);
    expect(readSaved("nope", ALL, defaults())).toEqual([]);
  });

  it("names the layout on screen: Default, a saved one, or Custom", () => {
    const list: SavedLayout<P>[] = [{ id: "a", name: "Planning", layout: moved() }];
    expect(layoutName(list, defaults(), defaults())).toEqual({ kind: "default" });
    expect(layoutName(list, moved(), defaults())).toEqual({ kind: "saved", id: "a", name: "Planning" });
    expect(layoutName(list, place(defaults(), "schedule", { type: "bottom" }, () => "n"), defaults())).toEqual({ kind: "custom" });
  });
});

describe("A new saved layout's id", () => {
  it("is never one the list already has", () => {
    const list: SavedLayout<P>[] = [{ id: "a", name: "Planning", layout: moved() }];
    const made = ["a", "a", "b"];
    const added = addSaved(list, "Week", moved(), () => made.shift()!);
    expect(added.ok && added.list.map((item) => item.id)).toEqual(["a", "b"]);
  });
});
