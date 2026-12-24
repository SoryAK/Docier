import { describe, expect, it } from "vitest";
import { careerGroupKey, careerGroupsInUse, mergedCareerGroup, planGroupRename, prepareCareerGroup, renamedHiddenGroups, renameReliesOnHiddenGroup } from "./career-groups";

describe("prepareCareerGroup", () => {
  it("tidies spaces and keeps the spelling", () => {
    expect(prepareCareerGroup("  Care   and  other ")).toEqual({ ok: true, value: "Care and other" });
  });

  it("treats blank and non-text as no group", () => {
    expect(prepareCareerGroup("   ")).toEqual({ ok: true, value: "" });
    expect(prepareCareerGroup(undefined)).toEqual({ ok: true, value: "" });
    expect(prepareCareerGroup(7)).toEqual({ ok: true, value: "" });
  });

  it("allows 40 characters and refuses 41", () => {
    expect(prepareCareerGroup("a".repeat(40))).toEqual({ ok: true, value: "a".repeat(40) });
    expect(prepareCareerGroup("a".repeat(41))).toEqual({ ok: false, error: "group-too-long" });
  });
});

describe("careerGroupKey", () => {
  it("matches groups that differ only in case or spaces", () => {
    expect(careerGroupKey(" Technical ")).toBe(careerGroupKey("technical"));
    expect(careerGroupKey("Care  and other")).toBe(careerGroupKey("care and other"));
    expect(careerGroupKey("")).toBe("");
  });
});

describe("careerGroupsInUse", () => {
  it("lists each group once, spelled as on its most recently started role, A to Z", () => {
    expect(
      careerGroupsInUse([
        { careerGroup: "technical", startDate: "2016-03-01" },
        { careerGroup: "Technical ", startDate: "2021-05-01" },
        { careerGroup: "Care", startDate: "" },
        { careerGroup: "", startDate: "2020-01-01" },
      ]),
    ).toEqual(["Care", "Technical"]);
  });
});

describe("mergedCareerGroup", () => {
  it("keeps the kept role's group, and takes the copy's only when the kept role has none", () => {
    expect(mergedCareerGroup("Technical", "Care")).toBe("Technical");
    expect(mergedCareerGroup("", "Care")).toBe("Care");
    expect(mergedCareerGroup("  ", "")).toBe("");
  });

  it("takes the first dropped copy that has a group when several are merged into one", () => {
    expect(mergedCareerGroup("", "", " Care ", "Technical")).toBe("Care");
    expect(mergedCareerGroup("Technical", "Care", "Other")).toBe("Technical");
  });
});

describe("planGroupRename", () => {
  const roles = [
    { id: "a", careerGroup: "care" },
    { id: "b", careerGroup: "Care " },
    { id: "c", careerGroup: "Food" },
    { id: "d", careerGroup: "" },
  ];

  it("renames every role in the group, however each spelled it", () => {
    expect(planGroupRename(roles, "Care", "  Nursing ")).toEqual({
      ok: true,
      changes: [
        { id: "a", careerGroup: "Nursing" },
        { id: "b", careerGroup: "Nursing" },
      ],
    });
  });

  it("refuses a name another group already has", () => {
    expect(planGroupRename(roles, "Care", "food")).toEqual({ ok: false, error: "name-taken" });
  });

  it("allows changing only the case", () => {
    const plan = planGroupRename(roles, "care", "CARE");
    expect(plan.ok && plan.changes.map((change) => change.careerGroup)).toEqual(["CARE", "CARE"]);
  });

  it("refuses an empty name, the same name, and a group no role has", () => {
    expect(planGroupRename(roles, "Care", "   ")).toEqual({ ok: false, error: "name-required" });
    expect(planGroupRename([{ id: "c", careerGroup: "Food" }], "Food", " Food ")).toEqual({ ok: false, error: "same-name" });
    expect(planGroupRename(roles, "Retail", "Shops")).toEqual({ ok: false, error: "not-found" });
  });

  it("refuses a name longer than a group can be", () => {
    expect(planGroupRename(roles, "Care", "x".repeat(41))).toEqual({ ok: false, error: "group-too-long" });
  });
});

describe("renamedHiddenGroups", () => {
  it("hides a hidden group's new name and keeps its old one hidden", () => {
    expect(renamedHiddenGroups(["food", "care"], "Food ", "Kitchen")).toEqual(["food", "care", "kitchen"]);
  });

  it("says nothing changed when the group wasn't hidden or only its case changed", () => {
    expect(renamedHiddenGroups(["care"], "Food", "Kitchen")).toBeNull();
    expect(renamedHiddenGroups(["food"], "food", "FOOD")).toBeNull();
    expect(renamedHiddenGroups(["food", "kitchen"], "Kitchen", "Food")).toBeNull();
  });
});

describe("renameReliesOnHiddenGroup", () => {
  it("is true only when a hidden group moves into a name already hidden", () => {
    expect(renameReliesOnHiddenGroup(["food", "kitchen"], "Food", "Kitchen ")).toBe(true);
    expect(renameReliesOnHiddenGroup(["food"], "Food", "Kitchen")).toBe(false);
    expect(renameReliesOnHiddenGroup(["kitchen"], "Food", "Kitchen")).toBe(false);
    expect(renameReliesOnHiddenGroup(["food"], "Food", "FOOD")).toBe(false);
  });
});
