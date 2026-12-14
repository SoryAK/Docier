import { describe, expect, it } from "vitest";
import { careerGroupKey, careerGroupsInUse, mergedCareerGroup, prepareCareerGroup } from "./career-groups";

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
