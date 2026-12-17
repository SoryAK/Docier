import { describe, expect, it } from "vitest";
import { laneKeyOf, laneLabelOf, nowLine, roleHasMapPlace, workspaceFacts, workspaceTimeline } from "./home-workspace";
import type { WorkMapLocation, WorkMapRole } from "./work-map";

function role(over: Partial<WorkMapRole> = {}): WorkMapRole {
  return {
    id: "r1",
    kind: "job",
    title: "Technician",
    organization: "Giants Direct",
    locationLabel: "",
    careerGroup: "",
    startDate: "2024-06-01",
    endDate: "",
    isCurrent: false,
    description: "",
    achievements: [],
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: [],
    media: [],
    linkedEvidence: [],
    details: { milestones: [], events: [], notes: [] } as unknown as WorkMapRole["details"],
    ...over,
  };
}

const now = new Date(2026, 11, 1);
const placed = { address: "London", latitude: 51.5, longitude: -0.1 } as unknown as WorkMapLocation;

describe("home workspace", () => {
  it("counts jobs, schools and places", () => {
    expect(workspaceFacts([role({ kind: "job" }), role({ kind: "school" }), role({ kind: "internship", locations: [placed] })]))
      .toMatchObject({ jobs: 1, schools: 1, places: 1 });
    expect(roleHasMapPlace(role({ locations: [placed] }))).toBe(true);
    expect(roleHasMapPlace(role())).toBe(false);
  });
  it("names the latest-started current role, and how many others are current", () => {
    const line = nowLine([role({ id: "a", isCurrent: true, startDate: "2021-05-01" }), role({ id: "b", isCurrent: true, startDate: "2016-01-01" })]);
    expect(line).toMatchObject({ role: { id: "a" }, current: true, moreCurrent: 1 });
  });
  it("falls back to the last role ended when none is current", () => {
    expect(nowLine([role({ id: "old", endDate: "2019-01-01" }), role({ id: "late", endDate: "2023-06-01" })])).toMatchObject({ role: { id: "late" }, current: false });
    expect(nowLine([])).toBeNull();
  });
  it("puts each group in its own lane, newest activity first, then Work, then School", () => {
    const t = workspaceTimeline([
      role({ id: "care", careerGroup: "Care", startDate: "2014-01-01", endDate: "2017-01-01" }),
      role({ id: "tech", careerGroup: "Technical", startDate: "2021-05-01", isCurrent: true }),
      role({ id: "tech2", careerGroup: "technical", startDate: "2019-01-01", endDate: "2021-01-01" }),
      role({ id: "free", startDate: "2012-01-01", endDate: "2013-01-01" }),
      role({ id: "uni", kind: "school", startDate: "2010-09-01", endDate: "2012-06-01" }),
    ], { now, range: "all" });
    expect(t.lanes.map((lane) => [lane.label, lane.kind])).toEqual([["Technical", "group"], ["Care", "group"], ["Work", "work"], ["School", "school"]]);
    expect(t.lanes[0].color).toBe("#0d345e");
    expect(t.lanes[3].color).toBe("#a78b71");
  });
  it("packs overlapping roles of one lane into rows", () => {
    const t = workspaceTimeline([
      role({ id: "a", startDate: "2020-01-01", endDate: "2022-01-01" }),
      role({ id: "b", startDate: "2021-01-01", endDate: "2021-06-01" }),
      role({ id: "c", startDate: "2022-06-01", endDate: "2023-01-01" }),
    ], { now, range: "all" });
    expect(t.lanes[0].rows.map((row) => row.map((bar) => bar.roleId))).toEqual([["a", "c"], ["b"]]);
  });
  it("keeps roles without a start date out of the lanes", () => {
    const t = workspaceTimeline([role({ id: "x", startDate: "" }), role({ id: "y", startDate: "2020-01-01" })], { now, range: "all" });
    expect(t.undated).toEqual(["x"]);
    expect(t.lanes.flatMap((lane) => lane.rows.flat()).map((bar) => bar.roleId)).toEqual(["y"]);
  });
  it("keeps today inside All when every role starts later", () => {
    // Now is December 2026; the only role runs January to June 2027.
    const t = workspaceTimeline([role({ id: "next", startDate: "2027-01-01", endDate: "2027-06-01" })], { now, range: "all" });
    expect(t.first).toBe(2026 * 12);
    expect(t.first).toBeLessThanOrEqual(2026 * 12 + 11);
  });
  it("shows the last five years, clipping roles that began earlier", () => {
    const t = workspaceTimeline([role({ id: "old", startDate: "2010-01-01", endDate: "2012-01-01" }), role({ id: "long", startDate: "2015-01-01", isCurrent: true })], { now, range: "5y" });
    expect(t.first).toBe(2026 * 12 + 11 - 59);
    expect(t.lanes.flatMap((lane) => lane.rows.flat()).map((bar) => [bar.roleId, bar.start])).toEqual([["long", t.first]]);
  });
  it("leaves hidden lanes out without changing the others' colours", () => {
    const roles = [role({ id: "a", careerGroup: "Care", startDate: "2020-01-01", isCurrent: true }), role({ id: "b", careerGroup: "Tech", startDate: "2019-01-01", endDate: "2020-01-01" })];
    const shown = workspaceTimeline(roles, { now, range: "all", hidden: [laneKeyOf(roles[0]!)] });
    expect(shown.lanes.map((lane) => [lane.label, lane.color])).toEqual([["Tech", "#ead8b4"]]);
    expect(shown.allLanes).toHaveLength(2);
  });
  it("keeps a group named Work or School apart from the Work and School lanes", () => {
    const t = workspaceTimeline([
      role({ id: "grouped", careerGroup: "Work", startDate: "2020-01-01", endDate: "2021-01-01" }),
      role({ id: "loose", startDate: "2022-01-01", endDate: "2023-01-01" }),
      role({ id: "class", careerGroup: "school", kind: "school", startDate: "2010-01-01", endDate: "2011-01-01" }),
      role({ id: "uni", kind: "school", startDate: "2012-01-01", endDate: "2013-01-01" }),
    ], { now, range: "all" });
    const keys = t.lanes.map((lane) => lane.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(t.lanes.map((lane) => [lane.label, lane.kind, lane.rows.flat().map((bar) => bar.roleId)])).toEqual([
      ["Work", "group", ["grouped"]],
      ["school", "group", ["class"]],
      ["Work", "work", ["loose"]],
      ["School", "school", ["uni"]],
    ]);
  });
  it("names a role's lane, dated or not", () => {
    const roles = [
      role({ id: "a", careerGroup: "care", startDate: "2019-01-01", endDate: "2020-01-01" }),
      role({ id: "b", careerGroup: "Care", startDate: "2021-01-01", endDate: "2022-01-01" }),
      role({ id: "c", careerGroup: "  Field   Ops ", startDate: "" }),
      role({ id: "d", startDate: "" }),
      role({ id: "e", kind: "school", startDate: "" }),
    ];
    expect(roles.map((item) => laneLabelOf(roles, item))).toEqual(["Care", "Care", "Field Ops", "Work", "School"]);
  });
});
