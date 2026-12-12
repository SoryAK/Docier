import { describe, expect, it } from "vitest";
import { previewChips, previewDates, previewHistory, previewRoles, type PreviewSnapshot } from "./career-preview";

const role = (fields: Partial<PreviewSnapshot["roles"][number]> = {}): PreviewSnapshot["roles"][number] => ({
  id: "r1",
  kind: "job",
  title: "Electrician",
  organization: "Giants Direct",
  span: "2020-01 — 2022-03",
  place: "Lancaster, PA",
  description: "Kept the lines running.",
  achievements: ["Cut downtime in half."],
  locations: [],
  media: [],
  linkedEvidence: [],
  stories: [],
  milestones: [],
  events: [],
  techStack: [],
  skills: [],
  ...fields,
});

const snapshot = (roles: PreviewSnapshot["roles"]): PreviewSnapshot =>
  ({ roles }) as unknown as PreviewSnapshot;

describe("reading the publish copy for the preview", () => {
  it("reads a school's one date as when it ended", () => {
    expect(previewDates({ span: "2017-01", kind: "school" })).toEqual({ startDate: "", endDate: "2017-01", isCurrent: false });
    expect(previewDates({ span: "2017-01", kind: "job" })).toEqual({ startDate: "2017-01", endDate: "", isCurrent: false });
  });

  it("reads the published dates when the page carries them", () => {
    expect(previewDates({ span: "2017-01", kind: "job", startDate: "", endDate: "2017-01", isCurrent: false })).toEqual({ startDate: "", endDate: "2017-01", isCurrent: false });
    expect(previewDates({ span: "2015-09", kind: "school", startDate: "2015-09", endDate: "", isCurrent: false })).toEqual({ startDate: "2015-09", endDate: "", isCurrent: false });
  });

  it("reads a range and a current role", () => {
    expect(previewDates({ span: "2021-03 — Present", kind: "job" })).toEqual({ startDate: "2021-03", endDate: "", isCurrent: true });
    expect(previewDates({ span: "2015-01 — 2017-01", kind: "job" })).toEqual({ startDate: "2015-01", endDate: "2017-01", isCurrent: false });
    // A current role with no start date publishes as "Present" alone.
    expect(previewDates({ span: "Present", kind: "job" })).toEqual({ startDate: "", endDate: "", isCurrent: true });
    expect(previewDates({ span: "", kind: "job" })).toEqual({ startDate: "", endDate: "", isCurrent: false });
  });

  it("keeps what highlights and the timeline need", () => {
    const [shown] = previewRoles(snapshot([role()]));
    expect(shown).toMatchObject({ id: "r1", description: "Kept the lines running.", achievements: ["Cut downtime in half."], startDate: "2020-01", endDate: "2022-03" });
  });

  it("names the place from the page, or the first site", () => {
    expect(previewHistory(snapshot([role()]))[0]?.locationLabel).toBe("Lancaster, PA");
    const site = { id: "l1", kind: "primary", label: "Plant", address: "York, PA", latitude: 1, longitude: 2, isPublic: true } as PreviewSnapshot["roles"][number]["locations"][number];
    expect(previewHistory(snapshot([role({ place: "", locations: [site] })]))[0]?.locationLabel).toBe("York, PA");
  });

  it("lists equipment and stack once each", () => {
    expect(previewChips(role({ techStack: ["PLC", "plc", " Robots "], equipment: ["Forklift"] }))).toEqual(["Forklift", "PLC", "Robots"]);
  });
});
