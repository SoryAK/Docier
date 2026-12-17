import { describe, expect, it } from "vitest";
import { careerOverview, overviewGroups, overviewOrganizations } from "./career-overview";
import type { WorkMapRole } from "./work-map";

function role(over: Partial<WorkMapRole> = {}): WorkMapRole {
  return {
    id: "r1",
    kind: "job",
    title: "Technician",
    organization: "Giants Direct",
    locationLabel: "",
    careerGroup: "",
    startDate: "2020-01-01",
    endDate: "2021-01-01",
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

describe("career overview", () => {
  it("counts jobs, internships and schools", () => {
    const counts = careerOverview(
      [
        role({ id: "a" }),
        role({ id: "b", organization: "Penn" }),
        role({ id: "c", kind: "internship" }),
        role({ id: "d", kind: "school", organization: "Drexel" }),
      ],
      now,
    );
    expect(counts).toMatchObject({ jobs: 2, internships: 1, schools: 1 });
    expect(typeof counts.tenure).toBe("string");
    expect(counts.cities).toBe(0);
  });

  it("counts each organization once", () => {
    const counts = careerOverview(
      [role({ id: "a", organization: "Penn Medicine" }), role({ id: "b", organization: " penn medicine" }), role({ id: "c", organization: "" })],
      now,
    );
    expect(counts.organizations).toBe(1);
  });

  it("groups roles by group, then the ones with none", () => {
    const groups = overviewGroups([
      role({ id: "a", careerGroup: "Care", startDate: "2019-01-01" }),
      role({ id: "b", careerGroup: "care ", startDate: "2021-01-01" }),
      role({ id: "c", careerGroup: "" }),
    ]);
    expect(groups.map((group) => group.key)).toEqual(["care", ""]);
    expect(groups[0]!.roleIds).toEqual(["a", "b"]);
    expect(groups[1]!.label).toBe("No group");
  });

  it("puts groups in the order their first role started", () => {
    const groups = overviewGroups([
      role({ id: "a", careerGroup: "Later", startDate: "2022-01-01" }),
      role({ id: "b", careerGroup: "Earlier", startDate: "2015-01-01" }),
    ]);
    expect(groups.map((group) => group.label)).toEqual(["Earlier", "Later"]);
  });

  it("an organization with a current role has no end", () => {
    const orgs = overviewOrganizations([
      role({ id: "a", organization: "Penn", startDate: "2018-05-01", endDate: "2021-02-01" }),
      role({ id: "b", organization: "penn ", startDate: "2021-03-01", endDate: "", isCurrent: true }),
      role({ id: "c", organization: "Drexel", startDate: "2014-09-01", endDate: "2018-05-01" }),
    ]);
    const penn = orgs.find((org) => org.name === "Penn")!;
    expect(penn.roleIds).toEqual(["a", "b"]);
    expect(penn.start).toBe("2018-05-01");
    expect(penn.end).toBeNull();
    expect(orgs.find((org) => org.name === "Drexel")!.end).toBe("2018-05-01");
  });
});
