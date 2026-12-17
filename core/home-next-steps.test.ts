import { describe, expect, it } from "vitest";
import { homeNextSteps, unknownPlaceKey } from "./home-next-steps";
import type { WorkMapLocation, WorkMapRole } from "./work-map";

const placed = { address: "London", latitude: 51.5, longitude: -0.1 } as unknown as WorkMapLocation;

/** A role with nothing left to add, so each test lacks exactly one thing. */
function full(over: Partial<WorkMapRole> = {}): WorkMapRole {
  return {
    id: "r1",
    kind: "job",
    title: "Technician",
    organization: "Giants Direct",
    locationLabel: "London",
    careerGroup: "",
    startDate: "2024-06-01",
    endDate: "",
    isCurrent: false,
    description: "Fixed things.",
    achievements: [],
    factId: null,
    factVersion: null,
    evidenceIds: [],
    claims: [],
    locations: [placed],
    media: [{ kind: "photo", url: "/a.png" }],
    linkedEvidence: [],
    details: { summary: "", skills: ["Welding"], milestones: [{}], events: [], notes: [] },
    ...over,
  } as unknown as WorkMapRole;
}

function details(over: Record<string, unknown>) {
  return { summary: "", skills: ["Welding"], milestones: [{}], events: [], notes: [], ...over } as unknown as WorkMapRole["details"];
}

describe("homeNextSteps", () => {
  it("says nothing when there is nothing to add", () => {
    expect(homeNextSteps([full()])).toEqual([]);
  });

  it("asks to confirm a current role, with the month it was marked ongoing since", () => {
    const steps = homeNextSteps([
      full({ id: "early", organization: "Early Co", startDate: "2016-03-01", isCurrent: true }),
      full({ id: "middle", startDate: "2019-01-01", endDate: "2021-06-01" }),
      full({ id: "now", startDate: "2023-01-01", isCurrent: true }),
    ]);
    expect(steps).toEqual([
      { kind: "current", label: "Check Early Co is still current", reason: "Marked as ongoing since Mar 2016.", roleId: "early" },
    ]);
  });

  it("counts several roles to confirm and uses the first one's start", () => {
    const steps = homeNextSteps([
      full({ id: "a", startDate: "2016-03-01", isCurrent: true }),
      full({ id: "b", startDate: "2017-05-01", isCurrent: true }),
      full({ id: "c", startDate: "2019-01-01", endDate: "2021-06-01" }),
    ]);
    expect(steps[0]).toMatchObject({
      kind: "current",
      label: "Check 2 roles are still current",
      reason: "Marked as ongoing since Mar 2016.",
      roleId: "a",
    });
  });

  it("asks for the story, one role and several", () => {
    expect(homeNextSteps([full({ description: "" })])).toEqual([
      { kind: "story", label: "Write what you did for Giants Direct", reason: "Nothing written yet about what you did there.", roleId: "r1", place: undefined },
    ]);
    const many = homeNextSteps([full({ id: "a", description: "" }), full({ id: "b", description: "" })]);
    expect(many[0]).toMatchObject({
      kind: "story",
      label: "Write what you did for 2 roles",
      reason: "Nothing written yet about what you did in these roles.",
    });
  });

  it("offers a one-click map lookup for written places, one and several", () => {
    const one = homeNextSteps([full({ locations: [] })]);
    expect(one).toEqual([
      { kind: "map", label: "Put Giants Direct on the map", reason: "Its place is written down, so one click finds it.", roleId: "r1", place: true },
    ]);
    const many = homeNextSteps([full({ id: "a", locations: [] }), full({ id: "b", locations: [] })]);
    expect(many[0]).toMatchObject({
      kind: "map",
      label: "Put 2 roles on the map",
      reason: "Their places are written down, so one click finds them.",
      place: true,
    });
  });

  it("turns a place that was not found into a workplace step", () => {
    const role = full({ locations: [] });
    const steps = homeNextSteps([role], [unknownPlaceKey(role)]);
    expect(steps).toEqual([
      { kind: "workplace", label: "Add a workplace to Giants Direct", reason: "Without a workplace it isn't on your map.", roleId: "r1", place: undefined },
    ]);
    const a = full({ id: "a", locations: [] });
    const b = full({ id: "b", locations: [], locationLabel: "" });
    expect(homeNextSteps([a, b], [unknownPlaceKey(a)])[0]).toMatchObject({
      kind: "workplace",
      label: "Add a workplace to 2 roles",
      reason: "Without a workplace they aren't on your map.",
    });
  });

  it("asks for skills, a photo and milestones", () => {
    expect(homeNextSteps([full({ details: details({ skills: [] }) })])[0]).toMatchObject({
      kind: "skills",
      label: "Add skills to Giants Direct",
      reason: "No skills listed yet.",
    });
    expect(homeNextSteps([full({ media: [] })])[0]).toMatchObject({
      kind: "photo",
      label: "Add a photo to Giants Direct",
      reason: "No photo yet.",
    });
    expect(homeNextSteps([full({ details: details({ milestones: [] }) })])[0]).toMatchObject({
      kind: "milestones",
      label: "Add milestones to Giants Direct",
      reason: "No milestones yet, like a promotion or a first project.",
    });
  });

  it("keeps today's order", () => {
    const kinds = homeNextSteps([
      full({ description: "", locations: [], media: [], details: details({ skills: [], milestones: [] }) }),
    ]).map((step) => step.kind);
    expect(kinds).toEqual(["story", "map", "skills", "photo", "milestones"]);
  });
});
